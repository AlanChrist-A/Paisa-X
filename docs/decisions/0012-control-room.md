# Decision 0012: Control Room (a live website for demos)

**Decision:** Paisa-X has a local website, http://127.0.0.1:8088, that is connected to the real running system. You can make payments, break gateways, stop Kafka or Redis, and check the money. Nothing on it is faked: each button calls the real API, the Gateway Simulator or Docker.

## The seven screens

| Screen | What it shows |
|---|---|
| Guide | The first screen: a tour whose buttons do the real thing, what is real and what is simulated, and links to the code |
| Live | A flow map from the router to the five gateways, payments per 10 seconds, and which programs are running |
| Make a payment | Pay once, click Pay twice, or reuse a key. You can also play the customer |
| Payments | Every step of one payment, why that gateway was chosen, and what really happened to the money |
| Break things | 12 kinds of failure, on one gateway or all of them |
| Money check | Our records against the simulator's true ledger |
| Experiments | Saved results of the Replay Lab and the load tests (not live, and the page says so) |

## Design choices

| Choice | Reason | Trade-off |
|---|---|---|
| A separate process, not new routes in the payment API | Buttons that break things must never exist in the real API | One more process |
| Listens on this laptop only, and checks the Host and Origin headers | Another website open in the browser must not be able to press the buttons | It cannot be shared by link. The recorded demo page is for that |
| The money check reads our database before the ledger, and tries up to 3 times | Payments keep moving during the check, so a gap can be a timing effect | A check takes a few seconds |
| Live traffic is limited to 10 per second and stops after 15 minutes | It cannot overload the laptop or run all night | Not a load test. Use `load/run.py` |
| The page updates by asking about once a second | Simple, and it recovers by itself | Numbers can be a second or two old |

| The flow map is the main picture on the Live screen | Routing is what the project does. Line thickness is the gateway's real share in the last minute | The share lags a new failure by up to a minute |
| The typeface (Anek Latin, open licence) is stored with the page | It works without internet in an interview | About 100 KB |

## Bugs found by using it

- **The Feature Worker died when Kafka stopped, and stayed dead.** It now reconnects. A test covers it.
- **Kafka was shown as running before it was ready.** Docker opens the port early. The page now checks that Kafka really answers.

## Limits

- After a Kafka stop, a busy laptop can need over a minute before Kafka is ready. Events wait safely in Postgres until then.
- If the API is not on port 8000, Grafana and `load/run.py` do not see it.
