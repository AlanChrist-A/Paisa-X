# Demo script (about 5 minutes)

**Before the interview:** close heavy programs, run `uv run paisa up`, open http://127.0.0.1:8088 and press **3** at **Payments per second** in the bottom bar. Wait two minutes, so the charts have data.

**Sharing it with a recruiter:** send the public link. It is the same page, but it runs as a simulation in their browser, so say that. In the interview, show the real one on your laptop. In both, the Guide is the first screen. It starts the same tour, step by step, explains the words used, and says what is real and what is simulated.

| Step | Do | Say |
|---|---|---|
| 1. It is live | Show **Live**, then press **Follow a payment**. The camera follows one parcel from the shop to the vault | "Each parcel is one payment in my database, and each move is one saved step. The payments are simulated, but they go through my real API, database, Kafka and Redis on this laptop." |
| 2. Break a gateway | Press **Break** next to the busiest gateway and wait 20 seconds | "It collapsed. Now its barrier closes: the circuit breaker opened, and the router sends parcels down the other belts. One test payment every 15 seconds checks if it is back." |
| 3. Double click | Open **Pay**, choose **Click Pay twice, then retry**, press Pay | "Three requests arrive at the database, and two bounce off. One payment. The database allows each idempotency key only once." |
| 4. Lost reply | **Break things**, start **Charged, but the reply is lost** on all gateways. Make a payment | "The customer has paid, but we do not know it. A careless system would try another gateway and charge twice. Mine leaves the parcel hanging, sends the recovery worker to ask, and finds the charge." |
| 5. A gateway bug | Press **Repair all**. Make a payment, **Decline** it, then press **Charge the customer anyway** | "I cannot prevent a gateway's own bug. I can notice it and return the money." |
| 6. Proof | **Money check**, press **Check the money** | "This compares my records with the simulator's true ledger. The difference is zero, even after everything I just broke." |

**If they ask for more:** stop Kafka on the Live screen. Payments continue and events wait in the database. Start it early in the talk, because Kafka can need over a minute to come back.

**Say this honestly:** the gateways, banks and customers are simulated, and the learning router did not beat the simple one. The Experiments screen shows it.

**If something goes wrong:** press **Repair all**. If the page does not open, run `uv run paisa status`, then `uv run paisa down` and `uv run paisa up`.
