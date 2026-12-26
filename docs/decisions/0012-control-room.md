# Decision 0012: Control Room (a live website for demos)

**Decision:** Paisa-X has a local website, http://127.0.0.1:8088, that is connected to the real running system. You can make payments, break gateways, stop Kafka or Redis, and check the money. Nothing on it is faked: each button calls the real API, the Gateway Simulator or Docker.

The whole site is one blocky toy town: studded grass, streets, houses, cars and short square people. The banks stand in the middle of it. A bank card is one payment, a bank building is one gateway, the round hall with the arrow is the router, the safe-deposit wall is Postgres, and the vault is confirmed money. The houses, cars and walkers are decoration and stand for nothing. The camera flies to the part that belongs to the open screen.

## The first page: "In this town"

A one-minute film in the style of the "In this town" reels. One example payment, a small person in a yellow hoodie, tells its own story: saved, routed, charged, no reply, the recovery worker, the money check. You can scroll it, or press **Play with sound** and the page scrolls along with the voice. Scrolling yourself stops the sound. The page says that this payment is an example.

| Part | File |
|---|---|
| Script, voice, music and sound effects | `demo/story/voice.py` writes `story.mp3` and `story.json` (the time of every word) |
| Where the camera, the person and the light are at each second | `demo/src/control/hall/film.ts` |
| The people and their walk | `demo/src/control/hall/people.ts` |
| Streets, houses, trees, cars and crowd | `demo/src/control/hall/town.ts` |

The words, voice, music and models are our own. The voice is the free Kokoro model (Apache 2.0), run offline and played 1.33 times faster. Nothing is copied from a reel or from Roblox, because those belong to their makers. After a change to the script, run `voice.py` again: the pictures follow the new times by themselves. People who asked for less motion get one still camera position per line.

## The guided tour

Six steps that you scroll through over the full town: send traffic, break the busiest bank, click Pay twice, lose a reply, catch a bank's mistake, check the money. Each step has one sentence and one yellow button that does the real thing on the spot, and the camera flies to it. Code: `demo/src/control/tour.tsx`.

A fresh visit always opens on the first page, even if the address ends in `#live`. Links inside the page work as usual.

## The seven screens

The town fills the window. A screen is a dark glass sheet that floats at the right and can be hidden with its round button.

The menu shows the four screens most visitors need: Live, Pay, Break and Money. The rest is behind **More**. Details that few people need are folded.


| Screen | What it shows |
|---|---|
| Guide | The way into the tour, what the colours mean, what is real and what is simulated, and links to the code |
| Live | Cards moving through the town, each gateway's share, payments per 10 seconds, and which programs are running. The camera can follow one payment |
| Pay | Pay once, click Pay twice, or reuse a key. You can also play the customer |
| Payments | A replay of one payment with pause, slow motion and a slider, why that gateway was chosen, and what really happened to the money |
| Break things | 12 kinds of failure, on one gateway or all of them. A dead gateway collapses, a lost reply breaks its antenna, and a slow one slows its road |
| Money check | Our records against the simulator's true ledger, as coins on a scale |
| Experiments | Saved results of the Replay Lab and the load tests (not live, and the page says so) |

## Design choices

| Choice | Reason | Trade-off |
|---|---|---|
| A separate process, not new routes in the payment API | Buttons that break things must never exist in the real API | One more process |
| Listens on this laptop only, and checks the Host and Origin headers | Another website open in the browser must not be able to press the buttons | It cannot be shared by link. The public version is for that |
| The money check reads our database before the ledger, and tries up to 3 times | Payments keep moving during the check, so a gap can be a timing effect | A check takes a few seconds |
| Live traffic is limited to 10 per second and stops after 15 minutes | It cannot overload the laptop or run all night | Not a load test. Use `load/run.py` |
| The page updates by asking about once a second | Simple, and it recovers by itself | Numbers can be a second or two old |
| A 3D town instead of charts (Three.js, all models made in code) | A viewer understands a collapsing gateway in a second | About 180 KB more to download, and a weak graphics chip draws fewer pixels. Without 3D, the panels still work |
| `/api/moves` sends the saved steps of real payments, and the live scene only draws those | The picture is proof, not decoration | A card moves about a second after the real step. The feed repeats the last 100 steps, because a row with a lower ID can appear late |
| Every fact in the scene is also text in the panel | Screen readers and people who asked for less motion get the same information | Two places to keep correct |
| The typeface (Anek Latin, open licence) is stored with the page | It works without internet in an interview | About 100 KB |

## One page, two ways to run it

| | On the laptop (`npm run build:control`) | Public link (`npm run build`) |
|---|---|---|
| Behind the page | The real API, Postgres, Kafka, Redis and workers | `demo/src/control/browser.ts`, a small copy of the rules that runs in the visitor's browser |
| Why | Proof that the real system works | GitHub Pages is free and only serves files. A shared server would cost money, and one visitor could break it for the others |
| Label | None | The Live, Pay and Guide pages say that it is a simulation |

**Trade-off:** the main rules exist twice, in Python and in TypeScript. `demo/browser.test.ts` checks the money rules under all 12 failures, and `tests/test_export.py` checks that gateway settings and saved results are the same. The copy leaves out crash recovery, the health scores shared through Redis, and the learning router.

## Bugs found by using it

- **The Feature Worker died when Kafka stopped, and stayed dead.** It now reconnects. A test covers it.
- **Kafka was shown as running before it was ready.** Docker opens the port early. The page now checks that Kafka really answers.

## Limits

- After a Kafka stop, a busy laptop can need over a minute before Kafka is ready. Events wait safely in Postgres until then.
- If the API is not on port 8000, Grafana and `load/run.py` do not see it.
