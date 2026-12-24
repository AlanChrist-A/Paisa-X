# Paisa-X

A simulated payment orchestrator that routes each payment to the healthiest gateway, handles failures safely, and measures what smart routing saves.

**[Try it in your browser](https://alanchrist-a.github.io/Paisa-X/)**: break a gateway and check the money. The link runs a simulation with the same rules; the full system runs locally with the steps below.

**New here?** Read the [study guide](docs/STUDY_GUIDE.md). It explains the project from zero: what to read first, how one payment travels through the code, how to review it and which small changes to try.

## What it does

A gateway is the company that takes money from a customer's bank. Gateways fail, and sometimes they take the money and their answer gets lost. Paisa-X is built for that moment.

- **Pays once.** The same request sent twice makes one payment. The database enforces it.
- **Never guesses.** A lost answer is stored as "unknown". A recovery worker asks the gateway before anything else happens.
- **Moves away from trouble.** Circuit breakers and recent success rates pick the gateway for each payment.
- **Returns extra charges.** If a gateway's bug charges a customer twice, the second charge is found and sent back.
- **Proves it.** An audit compares every paisa with the simulator's hidden money record.
- **Shows it.** The Control Room is a 3D town in which each card is one payment. You can break the gateways yourself.

## Results

All numbers come from simulated traffic.

| Question | Answer | Details |
|---|---|---|
| Does the learning router beat the simple one? | Not clearly: 84.18% of payments succeed, against 84.16%. The simple one stays the default | [Report](docs/results/replay-report.md) |
| How much traffic can it take? | A laptop is steady up to 20 payments per second. A small AWS server was steady up to 60 | [Laptop](docs/results/load-report.md), [AWS](docs/results/load-report-aws.md) |
| Does the money stay right when things break? | Yes, in every failure drill | [Drills](docs/results/chaos.json) |

## How it is built

```
Shop ──► Payment API ──► Router ──► 5 simulated gateways
              │                          ▲
              ▼                          │ asks "what happened?"
          Postgres ◄──────────── Recovery worker
              │ outbox
              ▼
            Kafka ──► health worker ──► Redis ──► Router
              └─────► history files (Parquet) ──► DuckDB
```

| Part | Tools |
|---|---|
| API and workers | Python 3.12, FastAPI, plain SQL with psycopg |
| Data | PostgreSQL, Kafka, Redis, Parquet, DuckDB |
| Page | React, TypeScript, Vite, Three.js |
| Testing | pytest, Hypothesis, k6, crash and chaos drills |
| Running it | Docker Compose, GitHub Actions, Prometheus, Grafana, Terraform on AWS |

```
src/paisa/      the system: core (rules), services (payment flow), workers, api, adapters, pipeline, replay
simulator/      the fake gateways, their failures and the true money record
demo/           the Control Room page and its 3D town
migrations/     the database tables
tests/          the tests
experiments/    drills and measurements of each phase
load/           the load test
infra/          AWS, Prometheus and Grafana
docs/           study guide, design, decision notes, results
```

## Run it

**You need:** [uv](https://docs.astral.sh/uv/), [Docker Desktop](https://www.docker.com/products/docker-desktop/), [Node.js](https://nodejs.org/) and PostgreSQL 16. About 2 GB of free RAM.

**Postgres.** Pick one of these:
- **Windows, no install:** unzip `postgresql-16.13-1-windows-x64-binaries.zip` from EnterpriseDB so that `.local/pgsql/bin/pg_ctl.exe` exists. Paisa-X starts and stops it for you, on port 55432.
- **Any OS:** point Paisa-X at a Postgres 16 you already run: `PAISA_PG_URL=postgresql://user:password@127.0.0.1:5432/{database}`. Keep `{database}` exactly as written.

Then:

```
uv sync                         # install Python packages
npm --prefix demo ci            # once: packages for the Control Room page
npm --prefix demo run build:control   # once, and after changing the page
uv run paisa up                 # start Postgres, Kafka, Redis, Prometheus, Grafana, simulator, API and workers
uv run paisa create-merchant    # prints a test API key
uv run paisa status             # what is running
uv run paisa down               # stop everything and free RAM
```

**Open these:**
- **Control Room: http://127.0.0.1:8088**. Make payments, break gateways, check the money. The [demo script](docs/DEMO_SCRIPT.md) is a five-minute tour.
- API docs: http://127.0.0.1:8000/docs
- Grafana dashboard: http://127.0.0.1:3000
- Prometheus: http://127.0.0.1:9090

If another program already uses port 8000 or 8088, Paisa-X adds 100 to it and prints the address.

Logs are JSON lines in `.local/logs/`. Each API answer carries an `X-Trace-Id` header, and every log line of that request has the same `trace_id`.

**Check it:**

| Command | What it does |
|---|---|
| `uv run pytest -q` | All tests |
| `uv run paisa chaos` | Every failure drill, then a money audit after each one. Exits 1 if any rule broke (about 15 minutes). **Erases the local Kafka topics and Redis data.** |
| `uv run python load/run.py` | k6 load test in Docker; writes [load-report.md](docs/results/load-report.md) |
| `terraform apply` in [infra/aws](infra/aws/README.md) | The short AWS run ([results](docs/results/load-report-aws.md)) |
| `uv run python -m paisa.replay` | Replay Lab on the tuning scenarios |

All payments, gateways, banks and customers are simulated. This project handles no real money or real card data.

## Read more

1. [Study guide](docs/STUDY_GUIDE.md): learn the code from zero
2. [Architecture and system design](docs/ARCHITECTURE.md)
3. [Build rules](docs/BUILD_RULES.md): how the code is written and commented
4. [Implementation plan](docs/IMPLEMENTATION_PLAN.md): the phases

Decision notes, one per step:

| Note | Topic |
|---|---|
| [1](docs/decisions/0001-phase0-protocol.md), [2](docs/decisions/0002-phase0-verdict.md) | The first routing experiment and its verdict |
| [3](docs/decisions/0003-gateway-simulator.md) | The gateway simulator |
| [4](docs/decisions/0004-safe-payment-core.md) | The safe payment core |
| [5](docs/decisions/0005-recovery-and-webhooks.md) | Recovery and webhooks |
| [6](docs/decisions/0006-rule-based-router.md) | The rule-based router |
| [7](docs/decisions/0007-outbox-and-kafka.md) | Outbox and Kafka |
| [8](docs/decisions/0008-streaming-features-and-lake.md) | Live health numbers and the data lake |
| [9](docs/decisions/0009-learning-router.md) | The learning router |
| [10](docs/decisions/0010-replay-lab.md) | The Replay Lab |
| [11](docs/decisions/0011-hardening.md) | Metrics, load test, chaos drills, CI |
| [12](docs/decisions/0012-control-room.md) | The Control Room |
| [13](docs/decisions/0013-aws-run.md) | The short AWS run (about $0.03) |

## Known limits

- Gateways, banks and customers are simulated. The public link runs only in your browser, without the real backend.
- No system can stop a gateway from charging twice by mistake. Paisa-X finds the extra charge and returns it.
- It runs on one machine. It is a learning project, not a finished payment product.
