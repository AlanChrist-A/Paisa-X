"""
WHAT: tests the Control Room server against a real API and a real simulator.
WHY: a demo screen that shows a wrong number is worse than no screen.
SAFE TO CHANGE: add a test for each new button.
"""

import socket  # A pretend server.
import threading  # Answers in the background.
import time  # Waits for results.
from datetime import timedelta  # Moves the worker's clock.

import httpx  # Real HTTP calls.
import pytest  # Test framework.
from fastapi.testclient import TestClient  # Calls the Control Room in-process.
from psycopg.rows import dict_row  # Rows as dictionaries.
from psycopg_pool import ConnectionPool  # The worker's connections.

from paisa.api import control  # What we are testing.
from paisa.services.settlement import apply_result, utc_now  # Applies a gateway message.
from paisa.workers import recovery  # Finds problems and refunds them.
from tests.test_payment_integration import simulator, start_api  # noqa: F401  Real server processes.

PAY = {"amount_paise": 50_000, "method": "UPI", "bank": "BANK_A", "network": None}  # A valid payment: static routing sends it to alpha.


@pytest.fixture
def room(database_url, db, simulator):  # noqa: F811  A Control Room connected to a running system.
    process, base = start_api(database_url, simulator)  # Start the real API.
    try:
        # Open the Control Room, with one connection to the API and one to the simulator.
        with TestClient(control.create_app(database_url, httpx.Client(base_url=base, timeout=30), httpx.Client(base_url=simulator, timeout=10))) as client:
            yield client  # The test runs now.
    finally:  # Always, even after a failed test.
        process.kill(), process.wait()  # Stop the API.


def good_payment(room, **extra):  # Some payments fail by simulated bad luck, so try until one waits for the customer.
    for _ in range(20):  # Up to 20 tries.
        answer = room.post("/api/pay", json={**PAY, **extra}).json()  # Pay.
        story = room.get(f"/api/payments/{answer['payment_id']}").json()  # Read everything about it.
        if story["attempts"][-1]["really"] == "AWAITING_CUSTOMER":  # It waits for the customer.
            return answer, story  # Take this one.
    raise AssertionError("No payment reached the customer")  # Very unlikely.


def act(room, story, action):  # Play the customer.
    a = story["attempts"][-1]  # The newest try.
    return room.post(f"/api/customer/{a['gateway']}/{a['id']}/{action}").json()["result"]  # Press the customer's button.


def test_person_plays_the_customer(room):  # Approval moves the money, a decline does not, and nobody else answers.
    _, story = good_payment(room)
    assert story["ledger"] == []  # No money has moved yet.
    assert act(room, story, "approve") == "SUCCEEDED"  # The customer says yes.
    after = room.get(f"/api/payments/{story['payment']['id']}").json()  # Read it again.
    assert [r["amount_paise"] for r in after["ledger"]] == [50_000]  # Exactly one charge.
    assert act(room, story, "approve") == "SUCCEEDED" and len(room.get(f"/api/payments/{story['payment']['id']}").json()["ledger"]) == 1  # A second click charges nothing.
    _, story = good_payment(room)  # Another payment.
    assert act(room, story, "decline") == "DECLINED"  # The customer says no.
    assert room.get(f"/api/payments/{story['payment']['id']}").json()["ledger"] == []  # No money moved.


def test_charge_after_the_end_is_refunded(room, database_url, simulator, db):  # noqa: F811  The worst gateway bug: money taken after a refusal.
    _, story = good_payment(room)  # A payment that waits.
    act(room, story, "decline")  # The customer says no.
    # The worker's own connections.
    with ConnectionPool(database_url, min_size=1, max_size=2, kwargs={"row_factory": dict_row}) as pool, httpx.Client(base_url=simulator, timeout=10) as http:
        later = lambda: utc_now() + timedelta(seconds=30)  # A clock that makes every check due.
        recovery.run_once(pool, http, later)  # The worker learns about the refusal.
        assert db.execute("SELECT state FROM payments WHERE id = %s", (story["payment"]["id"],)).fetchone()["state"] == "FAILED"
        assert act(room, story, "charge_anyway") == "SUCCEEDED"  # The broken gateway takes the money anyway.
        a = story["attempts"][-1]  # The try it belongs to.
        with pool.connection() as conn:  # One database connection.
            apply_result(conn, a["id"], "SUCCEEDED", utc_now())  # What the webhook would report.
        assert room.post("/api/money-check").json()["refunding"] == 1  # Known, queued, and not called an error.
        recovery.run_once(pool, http, later)  # The worker sends the refund.
    after = room.get(f"/api/payments/{story['payment']['id']}").json()  # Read it again.
    assert [r["amount_paise"] for r in after["ledger"]] == [50_000, -50_000] and after["attempts"][-1]["refunded_at"]  # Taken once and paid back once.
    assert act(room, story, "charge_anyway") == "REVERSED"  # It cannot be repeated.


def test_same_request_three_times_makes_one_payment(room, db):
    answers = room.post("/api/pay", json={**PAY, "test": "double"}).json()["answers"]  # Three equal requests.
    assert len(answers) == 3 and answers[-1]["replayed"]  # The last one gets the saved answer.
    assert db.execute("SELECT count(*) AS n FROM payments").fetchone()["n"] == 1  # Only one payment exists.


def test_same_key_with_another_amount_is_refused(room, db):
    answers = room.post("/api/pay", json={**PAY, "test": "changed"}).json()["answers"]  # The same key, but another amount.
    assert answers[1]["code"] == 422 and db.execute("SELECT count(*) AS n FROM payments").fetchone()["n"] == 1  # 422 = refused. Still only one payment.


def test_breaking_a_gateway_moves_traffic_and_shows_it(room):
    assert room.post("/api/faults", json={"kind": "outage", "gateway": "alpha", "seconds": 60, "value": 1}).status_code == 200  # Alpha goes down for a minute.
    for _ in range(12):  # Enough failures to open the circuit breaker.
        room.post("/api/pay", json=PAY)  # Pay.
    live = room.get("/api/live").json()  # Read the live screen.
    assert live["faults"][0]["gateway"] == "alpha" and live["gateways"]["alpha"]["paused"] == ["UPI"]  # The failure is shown, and the router avoids alpha.
    assert live["gateways"]["alpha"]["bad"] == 7  # The breaker stopped traffic after 7 failures.
    assert sum(b["paid"] + b["failed"] + b["open"] for b in live["bars"]) == 12  # All 12 payments are in the chart.
    room.delete("/api/faults")  # Repair everything.
    assert room.get("/api/live").json()["faults"] == []  # Nothing is broken any more.


def test_money_check_is_clean_and_catches_a_real_mismatch(room, db, monkeypatch):
    monkeypatch.setattr(control.time, "sleep", lambda _: None)  # No waiting in this test.
    _, story = good_payment(room)  # A payment.
    act(room, story, "approve")  # It is paid.
    report = room.post("/api/money-check").json()  # Our records still say "waiting", which is not an error.
    # No error, and the ₹500 are listed as "not confirmed yet".
    assert not any(report["violations"].values()) and report["unconfirmed_paise"] == 50_000 and report["unresolved"] >= 1
    db.execute("UPDATE payments SET state = 'FAILED' WHERE id = %s", (story["payment"]["id"],))  # Pretend we told the shop it failed.
    report = room.post("/api/money-check").json()  # Check again.
    assert report["violations"]["failed_with_money"] == 1 and report["wrong"] == [story["payment"]["id"]]  # The check finds the lie and names the payment.


def test_moves_show_every_step_of_a_real_payment(room, database_url):  # The 3D hall may only show what really happened.
    start = room.get("/api/moves").json()["last"]  # The newest step before we begin.
    _, story = good_payment(room)  # A payment.
    mine = lambda feed: [m["to_state"] for m in feed["moves"] if m["payment"] == story["payment"]["id"]]  # noqa: E731
    feed = room.get(f"/api/moves?after={start}").json()  # Everything after that step.
    assert mine(feed)[-2:] == ["INITIATED", "AWAITING_CUSTOMER"] and feed["last"] > start  # Both steps are there, in order.
    assert mine(room.get("/api/moves").json()) == ["AWAITING_CUSTOMER"]  # A page opened later still sees it waiting.
    act(room, story, "approve")  # The customer pays.
    a = story["attempts"][-1]  # The try it belongs to.
    with ConnectionPool(database_url, min_size=1, max_size=1, kwargs={"row_factory": dict_row}) as pool, pool.connection() as conn:  # One database connection.
        apply_result(conn, a["id"], "SUCCEEDED", utc_now())  # The gateway's message arrives.
    assert mine(room.get(f"/api/moves?after={feed['last']}").json())[-1] == "SUCCEEDED"  # The last step arrives.
    assert mine(room.get("/api/moves").json()) == []  # Finished, so it no longer waits.


def test_live_traffic_starts_and_stops(room, db):
    room.post("/api/traffic", json={"per_second": 10})  # Ten payments a second.
    time.sleep(2)  # Let it run.
    room.post("/api/traffic", json={"per_second": 0})  # Stop it.
    time.sleep(1)  # Let the last ones finish.
    sent = db.execute("SELECT count(*) AS n FROM payments").fetchone()["n"]  # How many were made?
    time.sleep(1)  # Wait again.
    assert sent >= 5 and db.execute("SELECT count(*) AS n FROM payments").fetchone()["n"] == sent  # Some were made, and no new ones came.
    assert len(room.get("/api/payments").json()) == sent  # The list shows all of them.


BAD = [  # Wrong inputs the server must refuse.
    ("/api/faults", {"kind": "outage", "gateway": "nope", "seconds": 60, "value": 1}),  # A gateway that does not exist.
    ("/api/faults", {"kind": "flap", "gateway": "alpha", "seconds": 60, "value": 0}),  # Zero would crash the simulator.
    ("/api/faults", {"kind": "outage", "gateway": "alpha", "seconds": 99_999, "value": 1}),  # Too long.
    ("/api/traffic", {"per_second": 500}),  # Too fast.
    ("/api/pay", {**PAY, "amount_paise": 0}),  # No amount.
    ("/api/services/postgres/stop", None),  # Postgres may never be stopped from the page.
]


def test_bad_input_is_refused(room):
    assert [room.post(path, json=body).status_code for path, body in BAD] == [422] * len(BAD)  # Every one is answered with 422.


def test_a_port_that_hangs_up_is_not_ready():  # Docker does this while Kafka is still starting.
    with socket.create_server(("127.0.0.1", 0)) as server:  # Port 0 = any free port.
        port = server.getsockname()[1]  # Which one did we get?
        assert control.answers(port)  # It stays on the line: ready.
        server.accept()[0].close()  # Clear the first call.
        threading.Thread(target=lambda: server.accept()[0].close(), daemon=True).start()  # Hang up on the next one.
        assert not control.answers(port)
    assert not control.answers(port)  # Nothing is listening any more.


def test_other_websites_cannot_press_the_buttons(room):  # A page open in the same browser must be refused.
    # A request that comes from another website.
    assert room.post("/api/traffic", json={"per_second": 1}, headers={"Origin": "https://evil.example"}).status_code == 403
    assert room.get("/api/live", headers={"Host": "evil.example"}).status_code == 403  # A wrong host name.


def test_experiments_come_from_the_saved_reports(room):
    data = room.get("/api/experiments").json()  # Read the results.
    assert "ALL" in data["replay"]["summary"] and data["load"]["This laptop"][0]["rate"] == 5  # Both reports are there.
