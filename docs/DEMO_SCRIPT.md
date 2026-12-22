# Demo script (about 5 minutes)

**Before the interview:** close heavy programs, run `uv run paisa up`, open http://127.0.0.1:8088 and choose traffic speed 3. Wait two minutes, so the charts have data.

| Step | Do | Say |
|---|---|---|
| 1. It is live | Show **Live** | "These are simulated payments going through my real API, database, Kafka and Redis on this laptop." |
| 2. Break a gateway | Press **Break for 60s** next to the busiest gateway and wait 20 seconds | "Its circuit breaker opens and the router moves traffic away. One test payment every 15 seconds checks if it is back." |
| 3. Double click | **Make a payment**, choose **Click Pay twice, then retry**, press Pay | "Three requests, one payment. The database allows each idempotency key only once." |
| 4. Lost reply | **Break things**, start **Charged, but the reply is lost** on all gateways. Make a payment | "The customer has paid, but we do not know it. A careless system would try another gateway and charge twice. Mine waits, asks the gateway, and finds the charge." |
| 5. A gateway bug | Press **Repair all**. Make a payment, **Decline** it, then press **Charge the customer anyway** | "I cannot prevent a gateway's own bug. I can notice it and return the money." |
| 6. Proof | **Money check**, press **Check the money** | "This compares my records with the simulator's true ledger. The difference is zero, even after everything I just broke." |

**If they ask for more:** stop Kafka on the Live screen. Payments continue and events wait in the database. Start it early in the talk, because Kafka can need over a minute to come back.

**Say this honestly:** the gateways, banks and customers are simulated, and the learning router did not beat the simple one. The Experiments screen shows it.

**If something goes wrong:** press **Repair all**. If the page does not open, run `uv run paisa status`, then `uv run paisa down` and `uv run paisa up`.
