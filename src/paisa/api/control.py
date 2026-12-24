"""
WHAT: the Control Room server: a live screen for the running system, with buttons to pay, break things and check the money.
WHY: people should see Paisa-X work without reading code.
HOW: payments go through the real API over HTTP. Everything shown is read from Postgres and the simulator.
USED BY: `uv run paisa up` starts it on http://127.0.0.1:8088. The page itself is built from demo/src/control.
SETTINGS: DATABASE_URL, PAISA_API_URL and SIMULATOR_URL.
CAREFUL: it can break gateways and stop Kafka, so it answers this laptop only. Never expose it.
"""

import json  # Reads saved results.
import os  # Reads settings.
import socket  # Checks if a program answers.
import subprocess  # Stops and starts Kafka and Redis.
import threading  # Runs live traffic in the background.
import time  # Measures and waits.
import uuid  # Payment IDs and idempotency keys.
from concurrent.futures import ThreadPoolExecutor  # Sends several payments at once.
from contextlib import asynccontextmanager  # Setup and cleanup.
from datetime import timedelta  # Time windows.
from typing import Literal  # Restricts a field to fixed values.
from urllib.parse import urlsplit  # Reads the port from an address.

import httpx  # Calls the API and the simulator.
from fastapi import FastAPI, HTTPException, Request  # Web framework.
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse  # Page and error answers.
from fastapi.staticfiles import StaticFiles  # Serves the built page.
from psycopg.rows import dict_row  # Rows as dictionaries.
from psycopg_pool import ConnectionPool  # Reuses database connections.
from pydantic import BaseModel, Field  # Validates input.

from paisa.adapters import postgres  # Database address and project folder.
from paisa.api.app import PaymentIn  # The same input rules as the real API.
from paisa.pipeline.audit import audit  # The money rules.
from paisa.services.settlement import utc_now  # Real clock.
from simulator.engine import load_catalog, make_traffic  # Gateway names and realistic fake payments.

UI = postgres.ROOT / "demo" / "dist-control"  # The built page.
RESULTS = postgres.ROOT / "docs" / "results"  # Saved experiment results.
BUCKET_S, BUCKETS = 10, 30  # CHANGE ME: the live charts show 30 bars of 10 seconds.
MAX_RATE = 10  # CHANGE ME: payments per second. This laptop slows down above 20.
TRAFFIC_MINUTES = 15  # CHANGE ME: live traffic stops by itself, so it cannot run all night.
LOCAL_HOSTS = {"127.0.0.1", "localhost", "testserver"}  # CAREFUL: any other name means the request came through a web trick.

FAULTS = {  # Every failure the page offers: name, explanation, strength label, default, lowest, highest.
    # Kind -> title, explanation, meaning of the number, normal value, smallest, largest.
    "outage": ("Gateway down", "Every request is refused at once. No money moves.", None, 1, 1, 1),
    "brownout": ("Very slow", "Replies take many times longer, so some requests time out.", "Times slower", 20, 2, 50),
    "decay": ("Slowly getting worse", "The success rate sinks little by little until the end.", "Success left at the end (0-1)", 0.1, 0, 1),
    "flap": ("On and off", "The gateway goes down, comes back, and goes down again.", "Milliseconds per phase", 5000, 1000, 60000),
    "overload": ("Overloaded", "It refuses requests above a fixed number per second.", "Requests per second", 1, 1, 50),
    "timeout_after_charge": ("Charged, but no reply", "The customer pays, but the reply is lost. A careless retry would charge twice.", "Share of payments (0-1)", 1, 0, 1),
    "timeout_in_flight": ("Request stuck on the way", "The request arrives 5 seconds late, after we stopped waiting.", "Share of payments (0-1)", 1, 0, 1),
    "void_bug": ("Lies about cancelling", "It says a payment is cancelled, but can still take the money.", "Share of payments (0-1)", 1, 0, 1),
    "webhook_lost": ("Result messages lost", "Webhooks never arrive, so Paisa-X must ask for the result.", "Share of messages (0-1)", 1, 0, 1),
    "webhook_duplicate": ("Result messages repeated", "Every webhook arrives twice.", "Share of messages (0-1)", 1, 0, 1),
    "webhook_late": ("Result messages late", "Webhooks arrive 30 seconds late.", "Share of messages (0-1)", 1, 0, 1),
    "webhook_reorder": ("Result messages out of order", "'Waiting' arrives after the final result.", "Share of messages (0-1)", 1, 0, 1),
}


class PayIn(PaymentIn):  # A payment typed into the page.
    instrument_token: str = "tok_control_room"  # Always a fake token.
    test: Literal["once", "double", "changed"] = "once"  # Pay once, send it several times, or reuse the key for another amount.
    hold: bool = True  # The person will play the customer.


class FaultIn(BaseModel):  # A failure to start.
    kind: Literal[tuple(FAULTS)]  # One of the failures above.
    gateway: str  # Which gateway.
    seconds: int = Field(ge=5, le=600)  # How long.
    value: float  # How strong.


class RateIn(BaseModel):  # Live traffic speed.
    per_second: int = Field(ge=0, le=MAX_RATE)  # 0 stops it.


class Traffic:  # Sends realistic fake payments at a steady speed.
    def __init__(self, send):  # send(body) makes one payment.
        self.send, self.rate, self.until = send, 0, 0.0  # Starts switched off.
        self.busy = threading.Semaphore(40)  # Most payments waiting at once, so a slow API cannot build an endless queue.
        self.stop = threading.Event()  # Ends the loop.
        self.pool = ThreadPoolExecutor(16)  # Payments sent at the same time.

    def set(self, rate):  # Changes the speed.
        self.rate, self.until = rate, time.monotonic() + TRAFFIC_MINUTES * 60

    def loop(self):  # Runs in the background.
        while not self.stop.wait(1 / self.rate if self.rate else 0.2):  # Wait for the next moment. 0 per second means: only look again.
            if time.monotonic() > self.until:  # Time is up.
                self.rate = 0  # Time is up.
            if self.rate and self.busy.acquire(blocking=False):  # Skip this one if too many are waiting.
                self.pool.submit(self.one)  # Pay in the background.

    def one(self):  # One random payment.
        try:  # One failed payment must not stop the traffic.
            p = make_traffic(uuid.uuid4().hex, 1)[0]  # Method, bank and amount in realistic shares.
            self.send({k: p[k] for k in ("amount_paise", "method", "bank", "network")} | {"instrument_token": "tok_live_traffic"}, uuid.uuid4().hex)  # Send it.
        except httpx.HTTPError:  # The API is down. The page already shows that.
            pass  # Ignore it: the page shows failures anyway.
        finally:  # Always.
            self.busy.release()  # Free the place.


def overview(conn):  # Everything on the live screen that comes from the database.
    now = utc_now()  # The time now.
    start = now - timedelta(seconds=BUCKET_S * BUCKETS)  # The start of the chart.
    ago = f"floor(extract(epoch FROM %(now)s - created_at) / {BUCKET_S})::int"  # Which bar: 0 = newest.
    args = {"now": now, "start": start}  # Values for the queries. They are sent apart from the SQL, so nobody can smuggle in commands.
    bars = [{"paid": 0, "failed": 0, "open": 0} for _ in range(BUCKETS)]  # 30 empty bars.
    # Count the payments per bar and per state.
    for r in conn.execute(f"""SELECT {ago} AS ago, count(*) FILTER (WHERE state = 'SUCCEEDED') AS paid, count(*) FILTER (WHERE state = 'FAILED') AS failed,
                              count(*) FILTER (WHERE state NOT IN ('SUCCEEDED', 'FAILED')) AS open FROM payments WHERE created_at > %(start)s GROUP BY 1""", args):
        if 0 <= r["ago"] < BUCKETS:  # Inside the chart?
            bars[BUCKETS - 1 - r["ago"]] = {k: r[k] for k in ("paid", "failed", "open")}  # Oldest first.
    # A gateway's first answer shows its health: refused or unclear is bad. The customer's later choice says nothing about it.
    gateways = {g: {"bars": [0] * BUCKETS, "minute": 0, "bad": 0, "paused": []} for g in load_catalog()["gateways"]}
    # Count the tries per gateway and bar, and how many of them began badly.
    for r in conn.execute(f"""SELECT gateway, {ago} AS ago, count(*) AS n, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM attempt_transitions t WHERE t.attempt_id = a.id
                              AND t.from_state = 'INITIATED' AND t.to_state IN ('FAILED_SAFE', 'UNKNOWN'))) AS bad FROM payment_attempts a WHERE created_at > %(start)s GROUP BY 1, 2""", args):
        g = gateways.get(r["gateway"])  # The gateway of this row.
        if g and 0 <= r["ago"] < BUCKETS:  # Known, and inside the chart?
            g["bars"][BUCKETS - 1 - r["ago"]] = r["n"]  # Its bar.
            if r["ago"] < 60 // BUCKET_S:  # The last minute.
                g["minute"] += r["n"]  # Payments of the last minute.
                g["bad"] += r["bad"]  # The bad ones.
    # The newest 100 routing decisions of the last minute.
    for gateway, method in paused(conn.execute("""SELECT p.method, d.options, d.scores FROM routing_decisions d JOIN payment_attempts a ON a.id = d.attempt_id JOIN payments p ON p.id = a.payment_id
                                                  WHERE d.at > %(now)s - interval '60 seconds' ORDER BY d.at DESC LIMIT 100""", args).fetchall()):
        if gateway in gateways:  # Known gateway?
            gateways[gateway]["paused"].append(method)  # The page shows "avoided" for this method.
    # Four totals in one query.
    totals = conn.execute("""SELECT (SELECT count(*) FROM payments WHERE state = 'AWAITING_CUSTOMER') AS waiting, (SELECT count(*) FROM payments WHERE state = 'PENDING_CONFIRMATION') AS checking,
                             (SELECT count(*) FROM reversal_tasks WHERE done_at IS NULL) AS refunding, (SELECT count(*) FROM outbox WHERE published_at IS NULL) AS events_waiting""").fetchone()
    return {"bars": bars, "gateways": gateways, **totals}  # The ** puts all totals into the answer.


def paused(decisions):  # Which (gateway, method) pairs the router is avoiding. Newest decision first.
    # The router scores every gateway that fits, but only ranks healthy ones. Scored and not ranked = its circuit breaker is open.
    seen = {}  # (gateway, method) -> was it skipped? Newest first.
    for d in decisions:  # One decision.
        for gateway in d["scores"] or {}:  # Every gateway that was scored.
            seen.setdefault((gateway, d["method"]), []).append(gateway not in d["options"])  # Scored, but not among the choices = skipped.
    return sorted(key for key, skipped in seen.items() if sum(skipped[:3]) >= 2)  # Two of the last three, because one test payment may be let through.


def recent(conn, state, limit=50):  # The payments list.
    # The newest payments, their gateways, and whether a refund exists. ::text turns an ID into text.
    return conn.execute("""SELECT p.id::text, p.amount_paise, p.method, p.bank_code AS bank, p.state, p.created_at,
                           (SELECT array_agg(gateway ORDER BY attempt_no) FROM payment_attempts WHERE payment_id = p.id) AS gateways,
                           EXISTS (SELECT 1 FROM reversal_tasks r JOIN payment_attempts a ON a.id = r.attempt_id WHERE a.payment_id = p.id) AS refund
                           FROM payments p WHERE %(state)s::text IS NULL OR p.state = %(state)s ORDER BY p.created_at DESC LIMIT %(limit)s""", {"state": state, "limit": limit}).fetchall()


MOVE = """SELECT t.id, p.id::text AS payment, p.amount_paise, p.method, a.gateway, a.attempt_no, t.from_state, t.to_state
          FROM attempt_transitions t JOIN payment_attempts a ON a.id = t.attempt_id JOIN payments p ON p.id = a.payment_id"""  # One step of one real payment.


def moves(conn, after):  # Feeds the 3D hall: every step since `after`. Without it, only the payments that are waiting now.
    if after is None:  # The page has just opened.
        last = conn.execute("SELECT coalesce(max(id), 0) AS id FROM attempt_transitions").fetchone()["id"]  # The newest step.
        # Payments that wait now.
        rows = conn.execute(f"{MOVE} WHERE t.id <= %s AND a.state IN ('AWAITING_CUSTOMER', 'UNKNOWN') AND t.to_state = a.state ORDER BY t.id DESC LIMIT 150", (last,)).fetchall()
        return {"last": last, "moves": rows[::-1]}  # Oldest first.
    # CAREFUL: a row with a lower ID can appear later than a higher one. So look 100 rows back; the page skips the ones it knows.
    rows = conn.execute(f"{MOVE} WHERE t.id > %s ORDER BY t.id DESC LIMIT 500", (after - 100,)).fetchall()
    return {"last": max([after] + [r["id"] for r in rows]), "moves": rows[::-1]}


def story(conn, sim, payment_id):  # Everything that happened to one payment, in time order.
    # The payment itself.
    p = conn.execute("SELECT id::text, amount_paise, method, bank_code AS bank, network, state, created_at FROM payments WHERE id = %s", (payment_id,)).fetchone()
    if not p:  # No such payment.
        raise HTTPException(404, "Payment not found")  # 404 = not found.
    # Its tries, with the router's reasons and any refund.
    attempts = conn.execute("""SELECT a.id::text, a.attempt_no, a.gateway, a.state, a.failure_class, d.options, d.scores, d.explored, d.fallback, d.policy_version, r.created_at AS refund_at, r.done_at AS refunded_at
                               FROM payment_attempts a LEFT JOIN routing_decisions d ON d.attempt_id = a.id LEFT JOIN reversal_tasks r ON r.attempt_id = a.id
                               WHERE a.payment_id = %s ORDER BY a.attempt_no""", (payment_id,)).fetchall()
    ids = [uuid.UUID(a["id"]) for a in attempts]  # The IDs of the tries.
    # Every saved step.
    steps = conn.execute("""SELECT 'step' AS type, a.gateway, t.from_state, t.to_state, t.at, a.failure_class FROM attempt_transitions t JOIN payment_attempts a ON a.id = t.attempt_id WHERE t.attempt_id = ANY(%s) ORDER BY t.id""", (ids,)).fetchall()
    # Every message from a gateway.
    hooks = conn.execute("SELECT 'webhook' AS type, gateway, status AS to_state, received_at AS at FROM webhook_inbox WHERE attempt_id = ANY(%s) ORDER BY id", (ids,)).fetchall()
    # Every event that goes to Kafka.
    events = conn.execute("SELECT event ->> 'event_type' AS name, created_at AS at, published_at FROM outbox WHERE key = %s ORDER BY id", (str(payment_id),)).fetchall()
    ledger = [r for r in sim.get("/sim/admin/truth").raise_for_status().json()["ledger"] if r["payment_id"] == str(payment_id)]  # The money that really moved.
    for a in attempts:  # The gateway's own record, which Paisa-X may not know yet.
        a["really"] = sim.get(f"/sim/{a['gateway']}/status/{a['id']}").raise_for_status().json()["result"]  # Ask the gateway.
    # Sorting is stable, so steps saved at the same moment keep their order.
    return {"payment": p, "attempts": attempts, "steps": sorted(steps + hooks, key=lambda s: s["at"]), "events": events, "ledger": ledger}


def compare_money(pool, sim):  # One comparison of our records with the simulator's true ledger.
    since = utc_now() - timedelta(milliseconds=sim.get("/sim/admin/faults").raise_for_status().json()["now_ms"])  # The simulator forgets everything when it restarts.
    with pool.connection() as conn:  # CAREFUL: read our records BEFORE the ledger. Money always moves before we record a success.
        rows = conn.execute("SELECT id::text, amount_paise, state FROM payments WHERE created_at >= %s", (since,)).fetchall()  # Our payments since then.
        # Every step they made.
        steps = conn.execute("SELECT t.from_state, t.to_state FROM attempt_transitions t JOIN payment_attempts a ON a.id = t.attempt_id JOIN payments p ON p.id = a.payment_id WHERE p.created_at >= %s", (since,)).fetchall()
        refunds = {r["id"] for r in conn.execute("SELECT a.payment_id::text AS id FROM reversal_tasks r JOIN payment_attempts a ON a.id = r.attempt_id WHERE r.done_at IS NULL")}  # Extra money already queued to go back.
    truth = sim.get("/sim/admin/truth").raise_for_status().json()  # What really happened.
    seen = {p["id"] for p in rows}  # The IDs we have read.
    with pool.connection() as conn:  # Payments made while we were reading are not errors.
        # Which of the others are simply new?
        newer = {r["id"] for r in conn.execute("SELECT id::text FROM payments WHERE id::text = ANY(%s)", ([i for i in truth["net_paise"] if i not in seen],))}
    judged = [p for p in rows if p["id"] not in refunds]  # Leave out payments whose refund is on its way.
    net = {i: paise for i, paise in truth["net_paise"].items() if i not in newer and i not in refunds}  # The money of the same payments.
    report = audit(judged, steps, net)  # Check all rules.
    total = lambda states: sum(net.get(p["id"], 0) for p in judged if p["state"] in states)  # noqa: E731  Money the gateways really hold.
    # Everything the page shows.
    return {**report, "payments": len(rows), "since": since, "refunding": len(refunds & seen), "refunded": sum(r["kind"] == "REVERSAL" for r in truth["ledger"]),
            # What we say, and what the gateways hold.
            "ours_paise": sum(p["amount_paise"] for p in judged if p["state"] == "SUCCEEDED"), "gateways_paise": total(("SUCCEEDED",)),
            "unconfirmed_paise": total(("CREATED", "PROCESSING", "AWAITING_CUSTOMER", "PENDING_CONFIRMATION")),  # Taken by a gateway, but not confirmed to us yet.
            # The first 20 payments that do not match.
            "wrong": [p["id"] for p in judged if net.get(p["id"], 0) != (p["amount_paise"] if p["state"] == "SUCCEEDED" else 0) and p["state"] in ("SUCCEEDED", "FAILED")][:20]}


def check_money(pool, sim, tries=3, wait=2):  # The money check button.
    for left in reversed(range(tries)):  # A charge can land a moment before its message reaches us, so look again before calling it an error.
        report = compare_money(pool, sim)  # Compare once.
        if not any(report["violations"].values()) or not left:  # Fine, or no tries left.
            return report  # That is the answer.
        time.sleep(wait)  # Wait two seconds.


def answers(port):  # Is the program behind this port really ready?
    try:  # This fails if nobody listens.
        s = socket.create_connection(("127.0.0.1", port), timeout=0.3)  # Knock at the port.
    except OSError:  # Nobody is there. CAREFUL: Windows often times out here instead of refusing.
        return False  # Something else.
    with s:  # The connection is closed at the end.
        try:  # Now see how the program behaves.
            return s.recv(1) != b""  # CAREFUL: Docker opens the port early, then hangs up until Kafka or Redis is ready.
        except TimeoutError:  # It stayed on the line and waits for our question. That means ready.
            return True  # A number.
        except OSError:  # Cut off.
            return False  # A word.


def load_rows(name):  # Reads the table of a saved load test report.
    path = RESULTS / name  # Where the report is.
    if not path.exists():  # No report yet.
        return []  # Nothing to show.
    # Take the table rows that start with a number, and cut them into cells.
    cells = [[c.strip(" *%") for c in line.strip("|").split("|")] for line in path.read_text("utf-8").splitlines() if line.startswith("|") and line[2:3].isdigit()]
    # Name the cells and turn text into numbers.
    return [{"rate": int(c[0]), "done": float(c[1]), "median": int(c[2]), "p95": int(c[3]), "failed": float(c[5]), "ok": c[6] == "ok"} for c in cells]


def form_options():  # What the forms may offer. The public page gets the same through demo/export.py.
    catalog = load_catalog()  # The simulated market.
    # What each gateway offers, and the lists for the form.
    return {"gateways": {name: list(g["success"]) for name, g in catalog["gateways"].items()}, "banks": catalog["banks"], "networks": catalog["networks"], "methods": list(catalog["methods"]), "max_rate": MAX_RATE,
            "faults": {k: dict(zip(("name", "about", "unit", "value", "min", "max"), v)) for k, v in FAULTS.items()}}  # The failures with their limits.


def create_app(database_url=None, api=None, sim=None):  # Builds the app. Tests can inject the API and the simulator.
    address = database_url or os.getenv("DATABASE_URL") or postgres.url()  # Which database.
    # Where the API and the simulator are.
    api_url, sim_url = os.getenv("PAISA_API_URL", "http://127.0.0.1:8000"), os.getenv("SIMULATOR_URL", "http://127.0.0.1:9000")
    api = api or httpx.Client(base_url=api_url, timeout=30)  # A line to the API.
    sim = sim or httpx.Client(base_url=sim_url, timeout=10)  # A line to the simulator.
    pool = ConnectionPool(address, min_size=1, max_size=4, open=False, kwargs={"row_factory": dict_row})  # Up to 4 database connections.
    key = {}  # The Control Room's own merchant key, kept in memory only.
    # The port of every program.
    ports = {"api": urlsplit(api_url).port, "simulator": urlsplit(sim_url).port, "recovery": 8001, "relay": 8002, "features": 8003, "kafka": 9092, "redis": 6379}
    services = dict.fromkeys(ports, False)  # Refreshed in the background, because checking a dead port is slow.

    def send(body, idempotency_key):  # One payment through the real API.
        started = time.perf_counter()  # Start the clock.
        # The key says which shop we are. The idempotency key says which request this is.
        r = api.post("/v1/payments", json=body, headers={"Authorization": f"Bearer {key['value']}", "Idempotency-Key": idempotency_key})
        # The answer and how long it took.
        return {"code": r.status_code, "replayed": "Idempotent-Replayed" in r.headers, "ms": round((time.perf_counter() - started) * 1000), "body": r.json()}

    traffic = Traffic(send)  # Live traffic uses the same function.

    def watch_services():  # Runs in the background.
        while not traffic.stop.wait(2):  # Every two seconds, until the end.
            services.update({name: answers(port) for name, port in ports.items()})  # Ask every port.

    @asynccontextmanager  # Everything before `yield` runs at the start, everything after it at the end.
    async def lifespan(_):  # Opens and closes shared resources.
        key["value"] = postgres.create_merchant(address)[1]  # A fresh merchant per start.
        pool.open(wait=True)  # Open the database connections.
        for job in (traffic.loop, watch_services):  # The two background jobs.
            threading.Thread(target=job, daemon=True).start()  # daemon = it ends with the program.
        yield  # The server runs here.
        traffic.stop.set()  # Stop both jobs.
        traffic.pool.shutdown(wait=True, cancel_futures=True)  # Let open payments finish.
        pool.close(), api.close(), sim.close()  # Close everything.

    # The web app. Its automatic documentation pages are switched off.
    app = FastAPI(title="Paisa-X Control Room", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")  # Runs around every request.
    async def this_laptop_only(request: Request, call_next):  # CAREFUL: stops other websites open in the browser from pressing these buttons.
        origin = request.headers.get("origin")  # Which website is asking?
        # Wrong name, or another website?
        if request.url.hostname not in LOCAL_HOSTS or (origin and origin != f"{request.url.scheme}://{request.url.netloc}"):
            return JSONResponse({"detail": "Local use only"}, 403)  # 403 = forbidden.
        return await call_next(request)  # Everything is fine, so go on.

    @app.exception_handler(httpx.HTTPError)  # If a call to another program fails, do this.
    def unreachable(_, error):  # The API or the simulator did not answer.
        # 502 = a program behind us failed.
        return JSONResponse({"detail": "The API or the simulator is not answering. Check that `uv run paisa up` finished."}, 502)

    @app.get("/api/options")  # The line above a function says which address it answers.
    def options():  # What the forms may offer.
        return form_options()  # Send it.

    @app.get("/api/live")  # GET = only read.
    def live():  # The page asks for this every second.
        with pool.connection() as conn:  # One connection.
            data = overview(conn)  # The numbers from the database.
        try:  # The simulator may be stopped.
            faults = sim.get("/sim/admin/faults").json()["active"]  # What is broken now.
        except httpx.HTTPError:  # The rest of the screen must still work.
            faults = []  # Nothing is known.
        # Everything together.
        return {**data, "faults": faults, "rate": traffic.rate, "services": services, "bucket_seconds": BUCKET_S}

    @app.post("/api/traffic")  # POST = change something.
    def set_traffic(body: RateIn):  # Live traffic speed.
        traffic.set(body.per_second)  # Set it.
        return {"rate": traffic.rate}  # Say what is set now.

    @app.post("/api/pay")  # The Pay button.
    def pay(body: PayIn):  # The payment form.
        # The payment without our two extra fields, and one new key.
        request, one_key = body.model_dump(exclude={"test", "hold"}), uuid.uuid4().hex
        if body.test == "double":  # An impatient customer: two clicks at the same moment, then one more.
            with ThreadPoolExecutor(2) as two:  # Two at the same moment.
                answers = list(two.map(lambda _: send(request, one_key), range(2)))  # Send both.
            answers.append(send(request, one_key))  # And one more.
        else:  # The normal case.
            answers = [send(request, one_key)]  # One request.
        if body.test == "changed":  # A bug in the shop: the same key with another amount.
            other = request["amount_paise"] - 1 or 2  # Always a valid, different amount.
            answers.append(send({**request, "amount_paise": other}, one_key))  # Send it with the same key.
        first = next((a["body"] for a in answers if a["code"] in (201, 202)), None)  # The first request that made a payment.
        if body.hold and first:  # The person will answer instead of the simulated customer.
            for a in first["attempts"]:  # Each of its tries.
                # Tell the simulator to wait.
                sim.post(f"/sim/admin/customer/{a['gateway']}/{a['id']}", params={"action": "hold"}).raise_for_status()
        return {"payment_id": first and first["id"], "answers": answers}  # The ID, and every answer.

    @app.get("/api/moves")  # The steps for the 3D town.
    def get_moves(after: int | None = None):  # The page asks for this every second, to move the parcels.
        with pool.connection() as conn:  # One connection.
            return moves(conn, after)  # Read them.

    @app.get("/api/payments")  # The list of payments.
    def payments(state: str | None = None):  # The list.
        with pool.connection() as conn:  # One connection.
            return recent(conn, state)  # Read them.

    @app.get("/api/payments/{payment_id}")  # One payment.
    def payment(payment_id: uuid.UUID):  # One payment's story.
        with pool.connection() as conn:  # One connection.
            return story(conn, sim, payment_id)  # Collect its story.

    @app.post("/api/customer/{gateway}/{attempt_id}/{action}")  # The customer's buttons.
    def customer(gateway: str, attempt_id: uuid.UUID, action: Literal["approve", "decline", "charge_anyway"]):  # The person plays the customer, or a broken gateway.
        if gateway not in load_catalog()["gateways"]:  # No such gateway.
            raise HTTPException(404, "Unknown gateway")  # 404 = not found.
        # Tell the simulator.
        return sim.post(f"/sim/admin/customer/{gateway}/{attempt_id}", params={"action": action}).raise_for_status().json()

    @app.post("/api/faults")  # The Break button.
    def add_fault(body: FaultIn):  # Break a gateway.
        low, high = FAULTS[body.kind][4:]  # The limits of this failure.
        if body.gateway not in load_catalog()["gateways"] or not low <= body.value <= high:  # Unknown gateway, or too strong or weak.
            raise HTTPException(422, f"Choose a known gateway and a strength from {low} to {high}")  # 422 = the input is wrong.
        # Tell the simulator. It counts in milliseconds.
        return sim.post("/sim/admin/faults", json={"kind": body.kind, "gateway": body.gateway, "duration_ms": body.seconds * 1000, "value": body.value}).raise_for_status().json()

    @app.delete("/api/faults")  # DELETE = remove something.
    def clear_faults():  # Repair everything.
        return sim.delete("/sim/admin/faults").raise_for_status().json()  # Tell the simulator.

    @app.post("/api/services/{name}/{action}")  # The Stop and Start buttons.
    def service(name: Literal["kafka", "redis"], action: Literal["stop", "start"]):  # CAREFUL: only these fixed words reach the command.
        # Run the Docker command.
        done = subprocess.run(["docker", "compose", action, name], cwd=postgres.ROOT, capture_output=True, text=True, timeout=90)
        if done.returncode:  # 0 = it worked.
            raise HTTPException(502, f"Docker could not {action} {name}")  # 502 = a program behind us failed.
        until = time.monotonic() + 120  # CHANGE ME: Kafka can need over a minute on a busy laptop.
        while action == "start" and not answers(ports[name]) and time.monotonic() < until:  # Wait until it is really ready.
            time.sleep(1)  # Look again in a second.
        services[name] = answers(ports[name])  # Is it running now?
        return {"running": services[name]}  # Tell the page.

    @app.post("/api/money-check")  # The money check button.
    def money_check():  # Compare our records with the truth.
        return check_money(pool, sim)  # Do it.

    @app.get("/api/experiments")  # The experiments page.
    def experiments():  # Saved results. Nothing here is live.
        path = RESULTS / "replay-report.json"  # The saved report.
        # Everything that was saved.
        return {"replay": json.loads(path.read_text()) if path.exists() else None, "load": {"This laptop": load_rows("load-report.md"), "AWS server": load_rows("load-report-aws.md")}}

    @app.get("/")  # The address without anything behind it.
    def page():  # The Control Room itself.
        file = UI / "index.html"  # The built page.
        # 503 = not ready.
        return FileResponse(file) if file.exists() else PlainTextResponse("The page is not built yet. Run: npm --prefix demo ci, then npm --prefix demo run build:control", 503)

    app.mount("/assets", StaticFiles(directory=UI / "assets", check_dir=False), name="assets")  # Scripts and styles.
    return app  # The app is finished.
