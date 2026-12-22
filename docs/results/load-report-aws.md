# Load test report

Generated 2026-12-22 16:54 by `uv run python load/run.py` on linux, with the full stack running (`uv run paisa up`).
k6 sends new payments at a fixed rate for 30 seconds per step. A step is degraded when p95 latency is over 2x the first step's, or over 1% of payments fail or are dropped.

Latency starts to degrade at **80 payments per second**.

| Target rate (per s) | Achieved (per s) | Median ms | p95 ms | p99 ms | Failed or dropped | Step |
|---:|---:|---:|---:|---:|---:|---|
| 5 | 5.0 | 256 | 473 | 591 | 0.00% | ok |
| 10 | 10.0 | 272 | 512 | 592 | 0.00% | ok |
| 20 | 20.0 | 265 | 520 | 564 | 0.00% | ok |
| 40 | 40.0 | 277 | 527 | 570 | 0.00% | ok |
| 60 | 60.0 | 322 | 589 | 671 | 0.00% | ok |
| 80 | 77.9 | 850 | 1438 | 1664 | 2.58% | **degraded** |
| 120 | 83.5 | 4739 | 5537 | 5705 | 30.46% | **degraded** |

Each payment includes a real gateway call to the simulator (about 200-300 ms of simulated gateway delay), three database transactions and an outbox event.
