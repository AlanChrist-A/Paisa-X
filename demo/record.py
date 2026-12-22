"""
WHAT: records the runs that the "Kill a Gateway" demo page plays back.
WHY: a recorded run needs no server, so the public page is free and always works.
HOW: the REAL payment flow, Router, Recovery Worker and Postgres on a virtual clock. For each gateway we
     kill, the same payments run twice: smart routing (the default) and fixed routing. Both are audited.
RUN: uv run python -m demo.record      (about 5 minutes; writes demo/src/runs.json)
FAIR: both runs get the same payments and the same luck, so the only difference is the routing.
"""

import json  # Saves the recording.
import uuid  # Repeatable IDs.
from multiprocessing import Pool  # Records several runs at once.
from pathlib import Path  # File paths.

import psycopg  # Reads what really happened.

from experiments.phase3.soak import World, run_traffic, temporary_database  # Virtual-clock world.
from paisa.adapters import postgres  # Local database.
from paisa.core.routing.policies import RollingPolicy, StaticPolicy  # Default policy, and fixed order.
from paisa.core.routing.router import Router  # Breakers and retry budget.
from paisa.pipeline.audit import audit_records  # Money audit.
from paisa.services import payments  # Its ID maker is replaced below.
from simulator.engine import Fault, load_catalog, make_traffic  # Faults and fake payments.

SEED, SECONDS, PER_SECOND = 11, 70, 5  # CHANGE ME: one world, its length and its traffic.
KILL_S, HEAL_S = 10, 45  # CHANGE ME: when the chosen gateway dies and when it comes back.
WORKERS = 3  # CHANGE ME: runs recorded at the same time. Higher needs more CPU and memory.
GATEWAYS = list(load_catalog()["gateways"])


class FixedRouter(Router):  # What many shops do: always the first gateway on the list, with one try.
    def admit(self, first):  # No second gateway.
        return first

    def record(self, *_):  # Never learns that a gateway is broken, so its breakers never open.
        pass


def record(job):  # One run. Returns its key and its recording.
    killed, mode = job
    faults = [Fault("outage", killed, KILL_S * 1000, HEAL_S * 1000)]
    router = Router(RollingPolicy()) if mode == "smart" else FixedRouter(StaticPolicy())
    with temporary_database(f"paisa_demo_{killed}_{mode}") as url:
        traffic = make_traffic(SEED, SECONDS * PER_SECOND, PER_SECOND)
        world = World(url, postgres.create_merchant(url)[0], SEED, faults, router=router)
        count = [-1, 0]  # Payment number, and IDs made for it.

        def next_id():  # IDs decide a payment's luck, so both modes must give payment N the same ones.
            count[1] += 1
            return uuid.uuid5(uuid.NAMESPACE_OID, f"demo:{count[0]}:{count[1]}")

        def next_payment(_):  # Runs before each payment.
            count[0], count[1] = count[0] + 1, 0

        payments.new_id = next_id
        try:
            run_traffic(world, traffic, next_payment)
            report = audit_records(url, world.sim.truth())
        finally:
            world.close()
        with psycopg.connect(url) as conn:
            rows = conn.execute("""SELECT k.key, p.state, array_agg(a.gateway ORDER BY a.attempt_no), array_agg(a.state = 'FAILED_SAFE' AND NOT a.customer_prompted ORDER BY a.attempt_no)
                FROM payments p JOIN idempotency_keys k ON k.payment_id = p.id JOIN payment_attempts a ON a.payment_id = p.id GROUP BY k.key, p.state""").fetchall()
    # One payment = [arrival ms, paid 0/1, gateways tried, which of them refused it].
    items = [[traffic[int(key[5:])]["at_ms"], int(state == "SUCCEEDED"), [GATEWAYS.index(g) for g in tried], [int(r) for r in refused]] for key, state, tried, refused in rows]
    return f"{killed}/{mode}", {"payments": sorted(items), "audit": report}


def main():
    started = postgres.start()  # Keep Postgres up for every worker.
    try:
        with Pool(WORKERS) as pool:
            runs = {}
            for key, run in pool.imap_unordered(record, [(g, m) for g in GATEWAYS for m in ("smart", "fixed")]):
                runs[key] = run
                print(key, sum(p[1] for p in run["payments"]), "paid;", run["audit"], flush=True)
    finally:
        if started:
            postgres.stop()
    assert all(r["audit"]["unresolved"] == 0 and r["audit"]["pending_reversals"] == 0 and not any(r["audit"]["violations"].values()) for r in runs.values()), "a money rule broke"  # Never publish a bad run.
    out = Path(__file__).parent / "src" / "runs.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"gateways": GATEWAYS, "seconds": SECONDS, "killAt": KILL_S, "healAt": HEAL_S, "runs": dict(sorted(runs.items()))}, separators=(",", ":")))


if __name__ == "__main__":  # Needed on Windows, where workers import this file again.
    main()
