"""
WHAT: runs the k6 load test in Docker against the running API, then writes docs/results/load-report.md.
WHY: the report must show where latency starts to degrade on this laptop.
RUN: uv run paisa up, then uv run python load/run.py   (about 4 minutes)
USES: Docker image grafana/k6, load/payments.js, and a new test merchant.
"""

import json  # Reads the k6 summary.
import re  # Finds the step rates in payments.js.
import subprocess  # Runs k6 in Docker.
import sys  # Tells Linux from Windows.
import time  # Report date.
from pathlib import Path  # File paths.

from paisa.adapters import postgres  # Creates the test merchant.

HERE = Path(__file__).resolve().parent  # The load/ folder.
REPORT = HERE.parent / "docs" / "results" / "load-report.md"  # Where the report goes.
K6_IMAGE = "grafana/k6:0.55.0"  # Pinned, so every run is the same.
SLOWER = 2.0  # CHANGE ME: "degraded" means p95 latency is this many times the first step's p95...
ERRORS = 0.01  # CHANGE ME: ...or more than 1% of requests fail or are dropped.


def main():  # The whole test.
    _, api_key = postgres.create_merchant()  # A fresh key for this run.
    (HERE / "out").mkdir(exist_ok=True)  # k6 writes its summary here.
    (HERE / "out").chmod(0o777)  # On Linux, k6 runs as another user and must be able to write.
    # Docker Desktop reaches the API by a special name. On Linux, k6 shares the machine's own network instead.
    network, host = (["--network", "host"], "127.0.0.1") if sys.platform == "linux" else ([], "host.docker.internal")
    # Start k6 in a container that deletes itself afterwards.
    subprocess.run(["docker", "run", "--rm", *network, "-v", f"{HERE}:/load", "-e", f"BASE_URL=http://{host}:8000", "-e", f"API_KEY={api_key}",
                    K6_IMAGE, "run", "--quiet", "--summary-export=/load/out/summary.json", "/load/payments.js"], check=True)  # check=True stops here if k6 fails.
    metrics = json.loads((HERE / "out" / "summary.json").read_text())["metrics"]  # Everything that k6 measured.
    rates = [int(r) for r in re.search(r"RATES = \[([^\]]+)\]", (HERE / "payments.js").read_text()).group(1).split(",")]  # The rates, read from the script itself.
    rows, knee, base = [], None, None  # Table rows, the first bad rate, and the first p95.
    for rate in rates:  # One step after the other.
        tag = f"{{scenario:r{rate}}}"  # How k6 names this step.
        latency = metrics[f"http_req_duration{tag}"]  # Response times of this step.
        sent = metrics[f"http_reqs{tag}"]["count"]  # How many requests were sent.
        dropped = metrics.get(f"dropped_iterations{tag}", {}).get("count", 0)  # How many could not even be sent.
        bad = (metrics[f"http_req_failed{tag}"]["value"] * sent + dropped) / max(sent + dropped, 1)  # Failed or never sent.
        base = base or latency["p(95)"]  # The first step is the yardstick.
        degraded = latency["p(95)"] > SLOWER * base or bad > ERRORS  # Too slow, or too many errors?
        knee = knee or (rate if degraded else None)  # Remember only the first bad one.
        # One row of the table. p95 = 95 of 100 requests were faster than this.
        rows.append(f"| {rate} | {sent / 30:.1f} | {latency['med']:.0f} | {latency['p(95)']:.0f} | {latency['p(99)']:.0f} | {100 * bad:.2f}% | {'**degraded**' if degraded else 'ok'} |")
    # The result in one sentence.
    verdict = f"Latency starts to degrade at **{knee} payments per second**." if knee else f"No step degraded, up to {rates[-1]} payments per second."
    REPORT.parent.mkdir(parents=True, exist_ok=True)  # Make the folder if needed.
    REPORT.write_text("\n".join([  # Write the report.
        "# Load test report", "",
        f"Generated {time.strftime('%Y-%m-%d %H:%M')} by `uv run python load/run.py` on {sys.platform}, with the full stack running (`uv run paisa up`).",
        f"k6 sends new payments at a fixed rate for 30 seconds per step. A step is degraded when p95 latency is over {SLOWER:g}x the first step's, or over {ERRORS:.0%} of payments fail or are dropped.", "",
        verdict, "",
        "| Target rate (per s) | Achieved (per s) | Median ms | p95 ms | p99 ms | Failed or dropped | Step |",
        "|---:|---:|---:|---:|---:|---:|---|", *rows, "",
        "Each payment includes a real gateway call to the simulator (about 200-300 ms of simulated gateway delay), three database transactions and an outbox event.",
    ]) + "\n", encoding="utf-8")
    print(REPORT.read_text(encoding="utf-8"))  # Show it.


if __name__ == "__main__":  # Only when this file is started directly.
    main()  # Go.
