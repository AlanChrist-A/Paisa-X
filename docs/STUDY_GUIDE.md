# Study guide: learn Paisa-X from zero

This guide is for a student who knows a little programming and has never seen this project. It tells you what to read, in which order, and what to try.

You don't need to know everything first. Every code file starts with a short summary (WHAT, WHY, USED BY, SAFE TO CHANGE), and nearly every line has a plain comment. Two words in capitals help you:

- `CHANGE ME`: a value you can change without fear. The comment says what happens.
- `CAREFUL`: this line protects money or data. Understand it before you touch it.

## 1. The problem, in one minute

A shop wants to take ₹499 from a customer. A **gateway** is the company that takes the money from the customer's bank. Gateways fail, and one kind of failure is nasty: the gateway takes the money, but its answer gets lost.

- If you say "failed" and try another gateway, the customer pays twice.
- If you say "paid" without knowing, the shop may lose money.

Paisa-X never guesses. It stores "unknown", asks the gateway later, and only then decides. It also picks the gateway that has worked best recently. Everything here is simulated: no real money, banks or cards.

## 2. Words you will meet

| Word | Meaning |
|---|---|
| Payment | One order from a shop. It ends as `SUCCEEDED` or `FAILED`. |
| Attempt | One try at one gateway. A payment can have up to three. |
| Idempotency key | A unique ID the shop sends with a payment. Sending the same key twice can never make two payments. |
| Transaction | A group of database changes that all happen, or none do. |
| Webhook | A signed message from a gateway: "this payment ended like this". It can be late, repeated or lost. |
| Failover | Trying another gateway after a safe failure. |
| Circuit breaker | A switch that stops sending payments to a failing gateway for a while. |
| Outbox | A table where events wait until they are sent to Kafka. |
| Kafka | A program that keeps a list of events, which other programs read. |
| Redis | A very fast store in memory. Here it holds gateway health numbers. |
| Parquet and DuckDB | A file format for history, and a tool that runs SQL on those files. |
| Paise | ₹1 = 100 paise. Money is always stored as whole paise, never as a decimal. |

## 3. Reading order

Read in this order. Each step needs only the ones before it.

| Step | Read | Ask yourself |
|---|---|---|
| 1 | The [live page](https://alanchrist-a.github.io/Paisa-X/). Watch the film, make a payment, break a gateway | What does the user see? |
| 2 | [money.py](../src/paisa/core/money.py) and [states.py](../src/paisa/core/states.py) | Which steps can a payment take? Which steps are forbidden? |
| 3 | [failure_policy.py](../src/paisa/core/failure_policy.py) | Why is a strange answer "unknown" and not "failed"? |
| 4 | [0001_payment_core.sql](../migrations/versions/0001_payment_core.sql) | Which rules does the database itself enforce? |
| 5 | [payments.py](../src/paisa/services/payments.py), starting at `create()` at the bottom | What is already saved if the program crashes here? |
| 6 | [settlement.py](../src/paisa/services/settlement.py), the function `apply_result()` | Why may only one function change a result? |
| 7 | [recovery.py (worker)](../src/paisa/workers/recovery.py), starting at `run_once()` | Who finishes a payment that got stuck? |
| 8 | [router.py](../src/paisa/core/routing/router.py) and [policies.py](../src/paisa/core/routing/policies.py) | What happens if the router's own brain crashes? |
| 9 | [outbox.py](../src/paisa/services/outbox.py) and [relay.py](../src/paisa/workers/relay.py) | Why not write to Kafka directly? |
| 10 | [features.py (worker)](../src/paisa/workers/features.py), [parquet_sink.py](../src/paisa/workers/parquet_sink.py), [lake.py](../src/paisa/pipeline/lake.py) | How does raw data become a success rate? |
| 11 | [engine.py](../simulator/engine.py) | How do you fake a gateway that fails on command? |
| 12 | [lab.py](../src/paisa/replay/lab.py) and [the results](results/replay-report.md) | How do you compare two routers fairly? |
| 13 | The page: [main.tsx](../demo/src/control/main.tsx), [screens.tsx](../demo/src/control/screens.tsx), [tour.tsx](../demo/src/control/tour.tsx), then [hall/](../demo/src/control/hall) | How does live data become a moving town? |

If you have one evening, do steps 1 to 7. That is the heart of the project.

## 4. One payment, step by step

Follow this with the files open. The names are real functions.

```
Shop ──POST /v1/payments──► create_payment()          src/paisa/api/app.py
                               │ checks the API key and the input
                               ▼
                            create()                  src/paisa/services/payments.py
                               │ saves the key + the payment in ONE transaction
                               ▼
                            drive()  ◄──────────────────────────────┐
                               │                                    │ still PROCESSING:
                               ▼                                    │ try another gateway
                            start_attempt()                         │
                               │ asks the router, saves the attempt │
                               ▼                                    │
                            gateway.pay()   (no transaction open)   │
                               │                                    │
                               ▼                                    │
                            classify()                              │
                               │ clear yes, clear no, or UNKNOWN    │
                               ▼                                    │
                            apply_result() ─────────────────────────┘
                               │ saves the result + its event       src/paisa/services/settlement.py
                               ▼
                            save_response() ──► the shop gets its answer
```

1. **The request arrives.** `create_payment()` checks who the shop is. FastAPI has already checked the input, so a negative amount never gets this far.
2. **It is saved once.** `create()` inserts the idempotency key. If the key exists already, the database refuses the second one, and `existing_request()` returns the first answer. This is what makes "Click Pay twice" safe.
3. **The router chooses.** `start_attempt()` calls `router.decide()`. The attempt is saved *before* the gateway is called. If the program dies now, the record says what still has to be checked.
4. **The gateway is called.** `gateway.pay()` runs with no database transaction open. A slow gateway must not hold locks, or one bad gateway would freeze all payments.
5. **The answer is sorted.** `classify()` turns it into a state. Only an explicit "nothing was processed" counts as a safe failure. No answer means `UNKNOWN`.
6. **The result is applied.** `apply_result()` locks the payment, checks that the step is allowed, and saves the new state, its history and its event together.
7. **What next?** After a safe failure the loop in `drive()` tries another gateway. After `UNKNOWN` it stops, and the payment becomes `PENDING_CONFIRMATION`.

### If the answer was lost

The recovery worker runs `run_once()` again and again (it pauses half a second between rounds):

1. `process_webhooks()` reads messages that gateways sent.
2. `claim_attempts()` takes the attempts that are due for a check, and `check_attempt()` asks the gateway what really happened.
3. `resume_payments()` continues payments that stopped halfway, for example after a crash.
4. `reverse_charges()` sends back money that was taken once too often.

They all use the same `apply_result()`. API answers, webhooks and checks can arrive in any order, and one function with one set of rules keeps them from disagreeing.

### Where the events go

```
apply_result() ─► outbox table ─► relay ─► Kafka ─┬─► feature worker ─► Redis ─► router
                  (same transaction)              └─► parquet sink ─► files ─► DuckDB
```

If Kafka or Redis stops, payments continue. Events wait in the outbox, and the router uses what its own process has seen.

## 5. What each folder does

| Folder | Job | Knows about |
|---|---|---|
| `src/paisa/core/` | The rules: money, states, retries, routing | Nothing else. No database, no network. [A test](../tests/test_architecture.py) checks this |
| `src/paisa/adapters/` | Talks to Postgres, Kafka, Redis and gateways | The outside programs |
| `src/paisa/services/` | The payment flow. Uses the rules and the adapters | `core` and `adapters` |
| `src/paisa/api/` | `app.py` = the API for shops. `control.py` = the server of the Control Room | `services` |
| `src/paisa/workers/` | Programs that run in the background | `services`, `adapters`, `core` |
| `src/paisa/pipeline/` | The money audit, the event check and the data lake | The database, Kafka and files |
| `src/paisa/replay/` | Compares routers on the same traffic | `core` and the simulator |
| `simulator/` | Five fake gateways, fake customers, failures, and the true money record | Nothing from `src/paisa` |
| `migrations/` | Builds the database tables, one version after the other | SQL |
| `demo/` | The page: film, 3D town and screens (React, Three.js) | The server's answers, or `browser.ts` without a server |
| `tests/` | Proof that the rules hold | Everything |
| `experiments/` | Drills and measurements from each phase | Everything |
| `load/` | The load test | The API |
| `infra/` | AWS (Terraform), Prometheus and Grafana settings | |
| `docs/decisions/` | Why things were built this way, one note per phase | |

Why is `core/` kept so clean? Rules without a database are easy to test, and the Replay Lab can run exactly the same rules as live payments.

`demo/src/control/browser.ts` deserves a note. The public page has no server, so this file plays the API, the database and the gateways inside the browser. `npm test` in `demo/` checks its rules.

## 6. Run it and look inside

The [README](../README.md#run-it) has the setup. Then try these:

```
uv run pytest tests/test_simulator.py -q      # needs no database
uv run pytest tests/test_payment_core.py -q   # the money rules (needs Postgres)
uv run paisa up                               # the whole system
uv run paisa audit                            # is every paisa right?
```

With the system running, make a payment in the Control Room at http://127.0.0.1:8088, open it, and compare "Step by step" with section 4 above. The API's own help page is at http://127.0.0.1:8000/docs.

## 7. Small changes to try

Make a new branch first: `git switch -c my-experiment`. After each change, run the tests named here. To go back, use `git restore <file>`.

| # | Change | Where | What you learn |
|---|---|---|---|
| 1 | Set `PAYMENT_DEADLINE` to 5 minutes | `services/payments.py` | Where a limit lives. Run `tests/test_payment_core.py` |
| 2 | Set `MAX_ATTEMPTS` to 1 | `core/failure_policy.py` | Which tests need failover. Run `tests/test_recovery.py` and read what fails |
| 3 | Remove `"SUCCEEDED": set()` from `PAYMENT` and watch what breaks | `core/states.py` | Why final states are written down |
| 4 | Change a gateway's success rate | `simulator/catalog.toml` | `tests/test_export.py` fails. Its first lines and `demo/export.py` tell you why |
| 5 | Change `VOICE` or a sentence in `LINES` | `demo/story/voice.py` | How the film's sound is made (needs the voice model) |
| 6 | Change a colour | `demo/src/control/hall/kit.ts` | How one value changes the whole town. Run `npm run dev` in `demo/` |

Breaking a test on purpose is a good way to learn. The test tells you which rule you broke.

## 8. How to add a feature

**A new routing policy.** Write a class with `version` and `rank()` in [policies.py](../src/paisa/core/routing/policies.py), and add one line to `POLICIES`. Choose it with the setting `PAISA_ROUTING_POLICY`. Compare it with `uv run python -m paisa.replay`.

**A new kind of failure.**
1. Add its name to `FAULT_KINDS` in [engine.py](../simulator/engine.py) and use it where it should take effect.
2. Add its title and limits to the list of failures in [control.py](../src/paisa/api/control.py), so the page offers it.
3. Run `uv run python -m demo.export`, so the public page knows it, and add its behaviour to `browser.ts`.
4. Write a test in `tests/test_simulator.py`.

**A new database column.** Never edit an old migration. Add `0005_something.sql` and a small `.py` file next to it, copied from the last one.

**A new page.** Write it in [screens.tsx](../demo/src/control/screens.tsx) and add it to the menu in [main.tsx](../demo/src/control/main.tsx).

## 9. How to review code

Use this list for your own changes, and for reading other people's:

1. **Read the summary at the top of the file.** Does the change fit the file's job?
2. **Follow the data.** Where does it come in, where is it saved, where does it go out?
3. **Ask "what if it crashes here?"** after every line that saves or sends something.
4. **Ask "what if this runs twice?"** Requests, webhooks and Kafka messages all repeat.
5. **Look for unclear answers.** Does anything treat "no reply" as "failed"?
6. **Check the money.** Whole paise only, and no refund of the one valid charge.
7. **Check the locks.** The payment is locked before its attempt, always in that order.
8. **Look for the test.** Which test fails if this line is wrong?
9. **Check the comment.** Is it still true after the change?

Good practice: pick `reverse_charges()` in the recovery worker and answer questions 3 and 4 for it. The comments contain the answers.

## 10. Questions to test yourself

1. Why is the attempt saved before the gateway is called, and not after?
2. Two equal requests arrive at the same moment. Which line decides who wins?
3. A gateway says "cancelled" and takes the money anyway. How does Paisa-X notice?
4. Why does the relay sometimes send an event twice, and why is that fine?
5. What still works when Redis is down? What gets worse?
6. Why did the learning router not become the default?

Answers: 1 and 2 are in `services/payments.py`. 3 is in `void_attempt()` in `workers/recovery.py`. 4 is in the first lines of `workers/relay.py`. 5 is in `services/health_snapshot.py`. 6 is in [decision note 9](decisions/0009-learning-router.md) and [the report](results/replay-report.md).

## 11. Topics you can learn here

| Topic | Look at |
|---|---|
| State machines | `core/states.py` |
| Transactions, locks and unique indexes | `services/settlement.py`, `migrations/versions/` |
| Safe repeats (idempotency) | `services/payments.py`, `simulator/engine.py` |
| Events, Kafka and at-least-once delivery | `services/outbox.py`, `workers/` |
| Circuit breakers and retry budgets | `core/routing/router.py` |
| Machine learning that explores (Thompson Sampling) | `core/routing/bandit.py` |
| Fair experiments and confidence ranges | `replay/lab.py` |
| Webhook signatures | `services/webhooks.py` |
| Testing with crashes | `adapters/failpoints.py`, `tests/test_recovery.py` |
| Cloud as code | `infra/aws/main.tf` |
| 3D graphics and animation | `demo/src/control/hall/` |
