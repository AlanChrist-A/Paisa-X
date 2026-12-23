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
    process, base = start_api(database_url, simulator)
    try:
        with TestClient(control.create_app(database_url, httpx.Client(base_url=base, timeout=30), httpx.Client(base_url=simulator, timeout=10))) as client:
            yield client
    finally:
        process.kill(), process.wait()


def good_payment(room, **extra):  # Some payments fail by simulated bad luck, so try until one waits for the customer.
    for _ in range(20):
        answer = room.post("/api/pay", json={**PAY, **extra}).json()
        story = room.get(f"/api/payments/{answer['payment_id']}").json()
        if story["attempts"][-1]["really"] == "AWAITING_CUSTOMER":
            return answer, story
    raise AssertionError("No payment reached the customer")


def act(room, story, action):  # Play the customer.
    a = story["attempts"][-1]
    return room.post(f"/api/customer/{a['gateway']}/{a['id']}/{action}").json()["result"]


def test_person_plays_the_customer(room):  # Approval moves the money, a decline does not, and nobody else answers.
    _, story = good_payment(room)
    assert story["ledger"] == []
    assert act(room, story, "approve") == "SUCCEEDED"
    after = room.get(f"/api/payments/{story['payment']['id']}").json()
    assert [r["amount_paise"] for r in after["ledger"]] == [50_000]
    assert act(room, story, "approve") == "SUCCEEDED" and len(room.get(f"/api/payments/{story['payment']['id']}").json()["ledger"]) == 1  # A second click charges nothing.
    _, story = good_payment(room)
    assert act(room, story, "decline") == "DECLINED"
    assert room.get(f"/api/payments/{story['payment']['id']}").json()["ledger"] == []


def test_charge_after_the_end_is_refunded(room, database_url, simulator, db):  # noqa: F811  The worst gateway bug: money taken after a refusal.
    _, story = good_payment(room)
    act(room, story, "decline")
    with ConnectionPool(database_url, min_size=1, max_size=2, kwargs={"row_factory": dict_row}) as pool, httpx.Client(base_url=simulator, timeout=10) as http:
        later = lambda: utc_now() + timedelta(seconds=30)  # A clock that makes every check due.
        recovery.run_once(pool, http, later)  # The worker learns about the refusal.
        assert db.execute("SELECT state FROM payments WHERE id = %s", (story["payment"]["id"],)).fetchone()["state"] == "FAILED"
        assert act(room, story, "charge_anyway") == "SUCCEEDED"
        a = story["attempts"][-1]
        with pool.connection() as conn:
            apply_result(conn, a["id"], "SUCCEEDED", utc_now())  # What the webhook would report.
        assert room.post("/api/money-check").json()["refunding"] == 1  # Known, queued, and not called an error.
        recovery.run_once(pool, http, later)
    after = room.get(f"/api/payments/{story['payment']['id']}").json()
    assert [r["amount_paise"] for r in after["ledger"]] == [50_000, -50_000] and after["attempts"][-1]["refunded_at"]
    assert act(room, story, "charge_anyway") == "REVERSED"  # It cannot be repeated.


def test_same_request_three_times_makes_one_payment(room, db):
    answers = room.post("/api/pay", json={**PAY, "test": "double"}).json()["answers"]
    assert len(answers) == 3 and answers[-1]["replayed"]  # The last one gets the saved answer.
    assert db.execute("SELECT count(*) AS n FROM payments").fetchone()["n"] == 1


def test_same_key_with_another_amount_is_refused(room, db):
    answers = room.post("/api/pay", json={**PAY, "test": "changed"}).json()["answers"]
    assert answers[1]["code"] == 422 and db.execute("SELECT count(*) AS n FROM payments").fetchone()["n"] == 1


def test_breaking_a_gateway_moves_traffic_and_shows_it(room):
    assert room.post("/api/faults", json={"kind": "outage", "gateway": "alpha", "seconds": 60, "value": 1}).status_code == 200
    for _ in range(12):  # Enough failures to open the circuit breaker.
        room.post("/api/pay", json=PAY)
    live = room.get("/api/live").json()
    assert live["faults"][0]["gateway"] == "alpha" and live["gateways"]["alpha"]["paused"] == ["UPI"]
    assert live["gateways"]["alpha"]["bad"] == 7  # The breaker stopped traffic after 7 failures.
    assert sum(b["paid"] + b["failed"] + b["open"] for b in live["bars"]) == 12
    room.delete("/api/faults")
    assert room.get("/api/live").json()["faults"] == []


def test_money_check_is_clean_and_catches_a_real_mismatch(room, db, monkeypatch):
    monkeypatch.setattr(control.time, "sleep", lambda _: None)
    _, story = good_payment(room)
    act(room, story, "approve")
    report = room.post("/api/money-check").json()  # Our records still say "waiting", which is not an error.
    assert not any(report["violations"].values()) and report["unconfirmed_paise"] == 50_000 and report["unresolved"] >= 1
    db.execute("UPDATE payments SET state = 'FAILED' WHERE id = %s", (story["payment"]["id"],))  # Pretend we told the shop it failed.
    report = room.post("/api/money-check").json()
    assert report["violations"]["failed_with_money"] == 1 and report["wrong"] == [story["payment"]["id"]]


def test_moves_show_every_step_of_a_real_payment(room, database_url):  # The 3D hall may only show what really happened.
    start = room.get("/api/moves").json()["last"]
    _, story = good_payment(room)
    mine = lambda feed: [m["to_state"] for m in feed["moves"] if m["payment"] == story["payment"]["id"]]  # noqa: E731
    feed = room.get(f"/api/moves?after={start}").json()
    assert mine(feed)[-2:] == ["INITIATED", "AWAITING_CUSTOMER"] and feed["last"] > start
    assert mine(room.get("/api/moves").json()) == ["AWAITING_CUSTOMER"]  # A page opened later still sees it waiting.
    act(room, story, "approve")
    a = story["attempts"][-1]
    with ConnectionPool(database_url, min_size=1, max_size=1, kwargs={"row_factory": dict_row}) as pool, pool.connection() as conn:
        apply_result(conn, a["id"], "SUCCEEDED", utc_now())  # The gateway's message arrives.
    assert mine(room.get(f"/api/moves?after={feed['last']}").json())[-1] == "SUCCEEDED"
    assert mine(room.get("/api/moves").json()) == []  # Finished, so it no longer waits.


def test_live_traffic_starts_and_stops(room, db):
    room.post("/api/traffic", json={"per_second": 10})
    time.sleep(2)
    room.post("/api/traffic", json={"per_second": 0})
    time.sleep(1)
    sent = db.execute("SELECT count(*) AS n FROM payments").fetchone()["n"]
    time.sleep(1)
    assert sent >= 5 and db.execute("SELECT count(*) AS n FROM payments").fetchone()["n"] == sent
    assert len(room.get("/api/payments").json()) == sent


BAD = [  # Wrong inputs the server must refuse.
    ("/api/faults", {"kind": "outage", "gateway": "nope", "seconds": 60, "value": 1}),
    ("/api/faults", {"kind": "flap", "gateway": "alpha", "seconds": 60, "value": 0}),  # Zero would crash the simulator.
    ("/api/faults", {"kind": "outage", "gateway": "alpha", "seconds": 99_999, "value": 1}),
    ("/api/traffic", {"per_second": 500}),
    ("/api/pay", {**PAY, "amount_paise": 0}),
    ("/api/services/postgres/stop", None),
]


def test_bad_input_is_refused(room):
    assert [room.post(path, json=body).status_code for path, body in BAD] == [422] * len(BAD)


def test_a_port_that_hangs_up_is_not_ready():  # Docker does this while Kafka is still starting.
    with socket.create_server(("127.0.0.1", 0)) as server:
        port = server.getsockname()[1]
        assert control.answers(port)  # It stays on the line: ready.
        server.accept()[0].close()  # Clear the first call.
        threading.Thread(target=lambda: server.accept()[0].close(), daemon=True).start()  # Hang up on the next one.
        assert not control.answers(port)
    assert not control.answers(port)  # Nothing is listening any more.


def test_other_websites_cannot_press_the_buttons(room):  # A page open in the same browser must be refused.
    assert room.post("/api/traffic", json={"per_second": 1}, headers={"Origin": "https://evil.example"}).status_code == 403
    assert room.get("/api/live", headers={"Host": "evil.example"}).status_code == 403


def test_experiments_come_from_the_saved_reports(room):
    data = room.get("/api/experiments").json()
    assert "ALL" in data["replay"]["summary"] and data["load"]["This laptop"][0]["rate"] == 5
