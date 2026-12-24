// WHAT: the pages of the Control Room.
// WHY: each page answers one question an interviewer may ask, using live data.
// SAFE TO CHANGE: texts and the ready-made failures in SCENARIOS.
// React's tools for memory, work after drawing, and boxes that survive redraws.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
// The helper that talks to the server, shared texts, and the shapes of the answers.
import { call, clock, either, REALLY, rupees, STATE, STEP, type Answer, type Bar, type Experiments, type Live, type LoadRow, type Money, type Options, type Payment, type Story } from "./api";
import type { Reel, World } from "./hall/world"; // Only the shapes of the 3D scene, not its code.
import { Choices, Fold, Head, Tag } from "./parts"; // Shared pieces.

export type Run = (path: string, method?: string, body?: unknown) => Promise<void>; // A button's action: where to send it, how, and with what.
export type Shared = { live: Live; options: Options; run: Run; hall: World | null; sync: () => void }; // hall = the 3D scene, sync = move the cards now.

function usePoll<T>(path: string, every = 1500) { // Asks again and again while the page is open.
  const [data, setData] = useState<T | null>(null); // The newest answer. null = nothing yet.
  const [error, setError] = useState(""); // Why the last question failed.
  const load = useCallback(async () => { // Asks once.
    try {
      setData(await call<T>(path)); // Ask and remember the answer.
      setError(""); // It worked, so forget the old error.
    } catch (e) { setError((e as Error).message); }
  }, [path]); // A new path makes a new function.
  useEffect(() => { // Runs when the screen opens.
    let timer = 0, open = true; // The waiting timer, and whether the screen is still open.
    const loop = async () => { // One round.
      await load(); // Wait for the answer first, so slow answers never pile up.
      if (open) timer = window.setTimeout(loop, every); // Then ask again a little later.
    };
    loop(); // Go.
    return () => { // The screen closes.
      open = false; // No new round.
      clearTimeout(timer); // Cancel the waiting one.
    };
  }, [load, every]); // Start again if the question changes.
  return { data, error, load }; // load is for buttons that want a fresh answer now.
}

// ---------- Live ----------
const SPEEDS = [0, 1, 3, 5, 10]; // Payments per second.
const PARTS = [["paid", "Paid"], ["failed", "Failed"], ["open", "Still in progress"]] as const; // The three parts of a column, with their labels.

function PaymentChart({ bars, seconds }: { bars: Bar[]; seconds: number }) { // One column per 10 seconds.
  const [at, setAt] = useState<number | null>(null); // The column under the pointer.
  const top = Math.max(5, ...bars.map((b) => b.paid + b.failed + b.open)); // The highest column. At least 5, so one payment does not fill the chart.
  const sum = bars.reduce(( // Add all columns together.
    n, b) => ({ paid: n.paid + b.paid, failed: n.failed + b.failed, open: n.open + b.open }),
    { paid: 0, failed: 0, open: 0 } // The sum starts at zero.
  );
  const shown = at === null ? sum : bars[at]; // The legend counts everything, or only the column you point at.
  const ago = (i: number) => (bars.length - 1 - i) * seconds; // How many seconds ago column i started.
  return (
    // figure + figcaption: a picture with its title.
    <figure>
      <figcaption>
        <h2>
          {at === null // The title changes while you point at a column.
            ? "Payments, last 5 minutes"
            : ago(at) ? `Payments started ${ago(at)} seconds ago` : "Payments starting now"}
        </h2>
        {/* The legend. */}
        <ul className="totals">
          {PARTS.map(([key, name]) => <li key={key}>
            {/* The coloured dot. */}
            <i className={key} />
            {/* The number, written the Indian way. */}
            <b>{shown[key].toLocaleString("en-IN")}</b> {name}
          </li>)}
        </ul>
      </figcaption>
      <div // The columns.
        className="plot"
        onPointerLeave={() => setAt(null)} // Pointer gone: show the totals again.
        role="img" // A screen reader says one sentence instead of reading 30 columns.
        aria-label={`Payments in the last 5 minutes: ${sum.paid} paid, ${sum.failed} failed, ${sum.open} in progress`}>
        {/* The number at the top of the scale. */}
        <span className="tick" aria-hidden="true">{top}</span>
        {bars.map((b, i) => (
          // One column.
          <div key={i} className={i === at ? "column on" : "column"} onPointerEnter={() => setAt(i)}>
            {[...PARTS].reverse().map(([key]) => b[key] > 0 && <i // Reversed, because the first one drawn lands on top. An empty part is not drawn.
              key={key}
              className={key}
              // Its share of the full height.
              style={{ height: `${(100 * b[key]) / top}%` }} />)}
          </div>
        ))}
      </div>
      {/* The words below the chart. */}
      <div className="ends" aria-hidden="true"><span>5 minutes ago</span><span>now</span></div>
    </figure>
  );
}

function Lanes({ live, options, run }: Shared) { // The same facts as the 3D scene, as text.
  const all = Object.values(live.gateways).reduce((n, g) => n + g.minute, 0); // Payments of all gateways together.
  return (
    <ul className="lanes">
      {Object.entries(live.gateways).map(([name, g]) => {
        const down = live.faults.find((f) => f.gateway === name && f.kind === "outage"), // Is this gateway switched off right now?
          share = all ? (100 * g.minute) / all : 0; // Its part of all payments. The check avoids dividing by zero.
        const missing = options.methods.filter((m) => !options.gateways[name].includes(m)); // Payment methods it does not offer.
        return (
          // "cut" draws a broken road.
          <li key={name} className={down || g.paused.length ? "cut" : ""}>
            <div>
              <h3>{name}</h3>
              <small>
                {g.paused.length // The most important fact first: avoided, down, or what it cannot do.
                  ? `Avoided for ${g.paused.join(", ")}`
                  : down ? "Down, not noticed yet" : missing.length ? `No ${missing.join(", ")}` : "All methods"}
              </small>
            </div>
            {/* How much traffic it gets. */}
            <p><b>{Math.round(share)}%</b><small>of payments</small></p>
            <p>
              {/* How many it accepted. A dash when it had none. */}
              <b>{g.minute ? `${Math.round((100 * (g.minute - g.bad)) / g.minute)}%` : "–"}</b>
              <small>accepted</small>
            </p>
            <button // Breaks it for one minute.
              disabled={!!down} // !! turns "something or nothing" into true or false.
              onClick={() => run("faults", "POST", { kind: "outage", gateway: name, seconds: 60, value: 1 })}>
              {/* Count down while it is broken. */}
              {down ? `${down.seconds_left}s left` : "Break"}
            </button>
            {/* The bar below the row. */}
            <span className="share"><i style={{ width: `${share}%` }} /></span>
          </li>
        );
      })}
    </ul>
  );
}

const HELPERS: Record<string, string> = { // The names people see for each program.
  api: "Payment API",
  simulator: "Gateway simulator",
  recovery: "Recovery worker",
  relay: "Event relay",
  features: "Health worker",
  kafka: "Kafka",
  redis: "Redis"
};

export function LivePage(shared: Shared) {
  const { live, run, hall } = shared; // Take out the parts that are used here.
  const [busy, setBusy] = useState(""); // Kafka or Redis is being switched.
  const flip = async (name: string) => { // Stops a program that runs, or starts one that is stopped.
    setBusy(name); // The button waits.
    await run(`services/${name}/${live.services[name] ? "stop" : "start"}`); // The ` ` text with ${ } builds the address.
    setBusy(""); // Done.
  };
  return (
    <>
      {/* The title. Its sentence is honest about where the page runs. */}
      <Head title="Live">
        {either(
          "Every card is a real payment moving through Paisa-X.",
          "Every card is one simulated payment, following the rules of the real system."
        )} Click a card to see its story, or a bank building to break that gateway.</Head>
      <div className="aim">
        <Choices // The traffic speed.
          label="Payments per second"
          items={SPEEDS.map((s): [number, string] => [s, s ? String(s) : "Off"])} // 0 is shown as Off.
          value={live.rate} // The speed the server reports, not the one we hope for.
          // Ask for a new speed.
          onPick={(s) => run("traffic", "POST", { per_second: s })} />
        {/* Sends the camera to the next card. */}
        {live.rate > 0 && hall && <button onClick={() => hall.next()}>Follow a payment</button>}
      </div>
      <h2>Gateways, last minute</h2>
      {/* The five gateways as text. {...shared} passes everything on. */}
      <Lanes {...shared} />
        {/* The chart. */}
        <PaymentChart bars={live.bars} seconds={live.bucket_seconds} />
        {/* Numbers that most visitors do not need at once. */}
        <Fold title="Not settled yet">
          {/* dl, dt and dd are the HTML tags for a list of names and values. */}
          <dl className="counts">
            <div><dt>Waiting for the customer</dt><dd>{live.waiting}</dd></div>
            <div><dt>Result unknown, being checked</dt><dd>{live.checking}</dd></div>
            <div><dt>Refunds in progress</dt><dd>{live.refunding}</dd></div>
            <div><dt>Events waiting for Kafka</dt><dd>{live.events_waiting.toLocaleString("en-IN")}</dd></div>
          </dl>
          <p className="note">Some payments fail even when every gateway works, because simulated customers decline or give up.</p>
        </Fold>
      {/* The programs that make up the system. */}
      <Fold title={either("Programs running now", "Programs, simulated here")}>
      <ul className="parts">
        {Object.entries(live.services).map(([name, on]) => ( // One row per program.
          <li key={name} className={on ? "" : "off"}>
            <span>
              <b>{HELPERS[name]}</b>
              <small>
                {busy === name // What it is doing.
                  ? (on ? "Stopping" : either("Starting, up to a minute", "Starting"))
                  : on ? "Running" : "Stopped"}
              </small>
            </span>
            {/* Only these two may be stopped here. The system must survive without them. */}
            {(name === "kafka" || name === "redis") && <button disabled={!!busy} onClick={() => flip(name)}>
              {on ? "Stop" : "Start"}
            </button>}
          </li>
        ))}
      </ul>
      <p className="note">Stop Kafka while traffic runs. Payments continue, and letters with waiting events pile up at its closed gate. Start it again and they are all sent.</p>
      </Fold>
    </>
  );
}

// ---------- Make a payment ----------
const TESTS = { // The three tests, each with a title and an explanation.
  once: ["Pay once", "The normal case."],
  double: [
    "Click Pay twice, then retry",
    "Two identical requests at the same moment, then one more. Only one payment may exist."
  ],
  changed: ["Reuse the key for another amount", "A bug in the shop. The second request must be refused."]
};

function explain(a: Answer) { // One API answer in plain words.
  if (a.code === 409) return "Refused for now: the first request is still running"; // 409 = conflict. The same request is being worked on.
  if (a.code === 422) return "Refused: this key already belongs to a different payment"; // 422 = the server understood it, but does not accept it.
  if (a.replayed) return "Got the saved answer. No new payment was made"; // The key was used before.
  return `Created the payment. State: ${STATE[a.body.state ?? ""] ?? a.body.state ?? a.body.error}`; // A new payment.
}

export function PayPage({ options, test = "once", run, hall, sync }: Shared & { test?: string }) { // The form that makes a payment.
  const answers = useRef<HTMLElement>(null); // The place to scroll to after paying.
  const [form, setForm] = useState({ // What is filled in.
    rupees: "499", // Kept as text while the person types.
    method: "UPI", // UPI is the most common way to pay in India.
    bank: options.banks[0], // The first test bank.
    network: options.networks[0], // The first card network.
    test: test in TESTS ? test : "once", // The address can choose a test. Unknown names are ignored.
    hold: true // true = the person plays the customer.
  });
  const [result, setResult] = useState<{ payment_id: string | null; answers: Answer[] } | null>(null); // What came back.
  const [state, setState] = useState<"" | "sending" | "error">(""); // What the form is doing.
  const [error, setError] = useState(""); // Why it failed.
  const set = (change: Partial<typeof form>) => setForm({ ...form, ...change }); // Changes some fields and keeps the rest.
  const paise = Math.round(Number(form.rupees) * 100); // Rupees -> paise, as a whole number.

  const submit = async (e: FormEvent) => { // Runs when Pay is pressed.
    e.preventDefault(); // A form normally loads a new page. Stop that.
    setState("sending"); // The button shows "Paying".
    setResult(null); // Remove the old answers.
    try {
      const answer = await call<{ payment_id: string | null; answers: Answer[] }>( // Send it and wait.
        "pay",
        "POST",
        {
          amount_paise: paise, // Money always travels in paise.
          method: form.method,
          bank: form.bank,
          network: form.method === "CARD" ? form.network : null, // Only cards have a network.
          test: form.test, // The server sends one, two or three requests, depending on the test.
          hold: form.hold // Hold = the simulated customer does nothing by itself.
        }
      );
      setResult(answer); // Show the answers.
      setState("");
      // Shows the answer and the Approve button.
      setTimeout(() => answers.current?.scrollIntoView({
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
          }),
        50
      );
      hall?.follow(answer.payment_id); // The camera goes with your payment.
      hall?.copies(answer.answers.length - 1); // The repeated requests bounce off the database.
      sync(); // Move the new card now instead of waiting a second.
    } catch (x) { // It did not work.
      setError((x as Error).message); // Show why,
      setState("error"); // and allow another try.
    }
  };

  return (
    <>
      <Head title="Make a payment">Press Pay and the camera follows your payment. {either(
        "This form calls the same API a shop would use.",
        "It follows the rules of the real API, inside your browser."
      )}
      </Head>
        {/* Enter or the button both send it. */}
        <form onSubmit={submit}>
          <label className="amount">Amount<span>₹<input // The amount.
            required // Must be filled in.
            type="number" // The browser checks these limits. The server checks them again, because a browser can be fooled.
            min="0.02"
            max="1000000"
            step="0.01"
            inputMode="decimal" // Phones show a number keyboard.
            value={form.rupees}
            // Each key press is remembered.
            onChange={(e) => set({ rupees: e.target.value })} />
          </span>
          </label>
          <Choices // UPI, card or netbanking.
            label="Payment method"
            items={options.methods.map((m) => [m, m])}
            value={form.method}
            onPick={(method) => set({ method })} />
          {/* Less important choices are folded away. */}
          <Fold title={form.method === "CARD" ? "Bank and card network" : "Customer's bank"}><div className="pair">
            <label>Customer's bank<select value={form.bank} onChange={(e) => set({ bank: e.target.value })}>
              {options.banks.map((b) => <option key={b}>{b}</option>)}
            </select>
            </label>
            {form.method === "CARD" && <label>Card network<select // Only for cards.
              value={form.network}
              onChange={(e) => set({ network: e.target.value })}>
              {options.networks.map((n) => <option key={n}>{n}</option>)}
            </select>
            </label>}
          </div></Fold>
          <fieldset>
            <legend>What to test</legend>
            {Object.entries(TESTS).map(([key, [name, about]]) => ( // One radio button per test.
              <label key={key} className="choice">
                <input type="radio" name="test" checked={form.test === key} onChange={() => set({ test: key })} />
                <span><b>{name}</b>{about}</span>
              </label>
            ))}
          </fieldset>
          {/* Who answers the payment prompt? */}
          <label className="choice">
            <input type="checkbox" checked={form.hold} onChange={(e) => set({ hold: e.target.checked })} />
            <span>
              <b>I will play the customer</b>You approve or decline. Otherwise a simulated customer answers by itself.</span>
          </label>
          {/* No second press while the first one runs. */}
          <button className="main big" disabled={state === "sending"}>
            {state === "sending" ? "Paying" : `Pay ${paise > 0 ? rupees(paise) : ""}`}
          </button>
          <p className="note">Simulated money only. Never type a real card or bank number.</p>
        </form>
        {/* aria-live reads new answers out loud for people who cannot see them. */}
        <section aria-live="polite" ref={answers}>
          <h2>What the API answered</h2>
          {state === "error" && <p className="alert">{error}</p>}
          {/* Nothing to show yet. */}
          {!result && state !== "error" && <p className="hint">
            {state === "sending"
              ? "Waiting for the gateway"
              : "Nothing sent yet. Each request will appear here with its status code and time."}
          </p>}
          {/* One row per request. */}
          {result && <>
            <ol className="answers">{result.answers.map((a, i) => (
              <li key={i} className={a.code < 300 ? "" : "refused"}>
                {/* The HTTP status code. */}
                <code>{a.code}</code>
                <div>
                  <b>Request {i + 1}</b>
                  {/* The same in plain words. */}
                  <p>{explain(a)}</p>
                  <span className="time">
                    {/* How long it took, compared with the slowest one. */}
                    <i style={{ width: `${(100 * a.ms) / Math.max(...result.answers.map((x) => x.ms))}%` }} />
                  </span>
                </div>
                <span className="num">{a.ms} ms</span>
              </li>
            ))}</ol>
            {/* The main lesson of this test. */}
            {result.answers.length > 1 && <p className="result">
              <b>
                {result.answers.length} requests, 1 payment.</b> The database allows each idempotency key only once.</p>}
            {/* Follow the new payment here. */}
            {result.payment_id && <Watch id={result.payment_id} run={run} sync={sync} />}
          </>}
        </section>
    </>
  );
}

// ---------- Payments and one payment's story ----------
export function PaymentsPage() { // The list of payments.
  const [state, setState] = useState(""); // The chosen filter. Empty = all.
  // Ask for the list. ?state= is added only when a filter is chosen.
  const { data, error } = usePoll<Payment[]>(`payments${state ? `?state=${state}` : ""}`);
  return (
    <>
      <Head title="Payments">The newest 50. Open one and watch its whole trip again, step by step.</Head>
      {/* The filter. */}
      <label className="inline">Show<select value={state} onChange={(e) => setState(e.target.value)}>
        <option value="">All states</option>
        {/* One entry per payment state. */}
        {Object.entries(STATE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      </label>
      {error && <p className="alert" role="alert">{error}</p>}
      {data && !data.length // Tell the person what to do when the list is empty.
        && <p className="hint">No payments here yet. <a href="#pay">Make one</a>, or switch on live traffic.</p>}
      <ul className="list">{data?.map((p) => ( // The ? means: only when the list is here.
        // The whole row is a link to its story.
        <li key={p.id}><a href={`#payments/${p.id}`}>
          {/* Amount and state. */}
          <b className="num">{rupees(p.amount_paise)}</b><Tag state={p.state} />
          <small>
            {clock(p.created_at)}, {p.method}, {p.bank}
          </small><small>
            {/* Every gateway it was sent to. */}
            {p.gateways?.join(", then ") ?? "no gateway yet"}
            {/* It was charged once too often, and the money went back. */}
            {p.refund && ", extra charge refunded"}
          </small>
        </a></li>
      ))}</ul>
    </>
  );
}

function why(a: Story["attempts"][number]) { // Why the router chose this gateway.
  const scores = a.scores ?? {}, best = Math.max(...Object.values(scores)); // The score of each gateway, and the highest one.
  if (a.fallback) return "The routing policy failed, so the fixed priority order was used."; // The first reason that fits is the answer.
  if (a.explored) return "A planned test. 5% of payments try another gateway, so the scores stay fresh.";
  if (scores[a.gateway] < best)
    return "Not the highest score. Either a better one is being avoided, or this is the single test payment that checks if a broken gateway has recovered.";
  return "It had the best recent success rate. On a tie, the fixed priority order decides.";
}

function Ask({ data, act }: { data: Story; act: (gateway: string, attempt: string, action: string) => void }) { // The person plays the customer, or a gateway with a bug.
  const { payment: p, attempts } = data; // Short names.
  const waiting = attempts.filter((a) => a.really === "AWAITING_CUSTOMER"); // The gateway would still take the money.
  // One box for each open prompt.
  return <>
    {waiting.map((a) => (
      <div key={a.id} className="ask">
        <p>
          <b>
            {p.state === "PENDING_CONFIRMATION" // Our payment may already have run out of time while the gateway still waits.
              ? `Time is up, but ${a.gateway} still shows the prompt. Paisa-X does not know if you will pay, so it tries no other gateway.`
              : `You are the customer. ${a.gateway} asks: pay ${rupees(p.amount_paise)}?`}
          </b>
        </p>
        <button
          className="main"
          onClick={() => act(
              a.gateway,
              a.id,
              "approve"
            )}>Approve</button> <button onClick={() => act(a.gateway, a.id, "decline")}>Decline</button>
        <p className="note">Or do nothing. After about {{ // How long we wait, by payment method.
          UPI: 60,
          CARD: 75,
          NETBANKING: 150
        }[p.method]} seconds, Paisa-X cancels the attempt.</p>
      </div>
    ))}
    {p.state === "FAILED" // Only the last try that ended without money.
      && attempts.filter((a) => ["VOIDED", "DECLINED", "FAILED"].includes(a.really)).slice(-1).map((a) => (
      <div key={a.id} className="ask">
        <p><b>No money was taken. What if {a.gateway} has a bug and charges the customer anyway?</b></p>
        {/* Asks the simulator to break the rules, so we can watch the repair. */}
        <button onClick={() => act(a.gateway, a.id, "charge_anyway")}>Charge the customer anyway</button>
        <p className="note">Paisa-X cannot prevent a gateway's own bug. It must notice the charge and return the money.</p>
      </div>
    ))}
  </>;
}

function useStory(id: string, run: Run, sync: () => void) { // One payment, refreshed, and the buttons that change it.
  const poll = usePoll<Story>(`payments/${id}`); // Ask for its story again and again.
  const act = async (gateway: string, attempt: string, action: string) => { // Plays the customer or the gateway.
    await run(`customer/${gateway}/${attempt}/${action}`); // Do it,
    await poll.load(); // read the new story,
    sync(); // and move its card.
  };
  return { ...poll, act }; // The story plus the button action.
}

function Watch({ id, run, sync }: { id: string; run: Run; sync: () => void }) { // Your new payment, below the form.
  const { data, act } = useStory(id, run, sync); // The payment and the action.
  return <>
    {/* Its state, and the question for the customer. */}
    {data && <><p className="now"><Tag state={data.payment.state} /></p><Ask data={data} act={act} /></>}
    {/* The full story is one click away. */}
    <a className="button" href={`#payments/${id}`}>Open its story</a>
  </>;
}

function Player({ reel, hall, story }: { reel: Reel | null; hall: World; story: Story }) { // Controls of the replay.
  const [speed, setSpeed] = useState(1); // 1 = normal speed.
  const restart = () => { // From the beginning,
    hall.play(story); // with the steps of this payment,
    hall.pace(speed); // at the chosen speed.
  };
  return (
    <div className="player">
      <button // Play, pause or start again, depending on where we are.
        className="main"
        onClick={() => (reel ? (reel.playing ? hall.pause(true) : hall.pause(false)) : restart())}>
        {reel?.playing ? "Pause" : reel && reel.part < 1 ? "Play" : "Watch again"}
      </button>
      <input // The bar to jump to any moment.
        type="range"
        aria-label="Position in the replay"
        min="0" // 0 = start and 1 = end.
        max="1"
        step="0.001"
        value={reel?.part ?? 0} // Where the replay is now.
        style={{ "--part": `${(reel?.part ?? 0) * 100}%` } as object} // style.css uses this to colour the part that is over.
        onChange={(e) => {
        if (!reel) restart(); // Moving the bar also starts a replay that was closed.
        hall.pause(true); // Stop there,
        hall.seek(Number(e.target.value)); // at the chosen place.
      }} />
      <Choices label="Speed" items={[[0.4, "Slow"], [1, "Normal"], [2, "Fast"]]} value={speed} onPick={(n) => { // Slow is for explaining.
        setSpeed(n); // Remember it for the button.
        hall.pace(n); // Tell the scene.
      }} />
    </div>
  );
}

export function StoryPage({ // Everything about one payment.
  id,
  run,
  hall,
  sync,
  reel }: { id: string; run: Run; hall: World | null; sync: () => void; reel: Reel | null
}) {
  const { data, error, act } = useStory(id, run, sync); // The story, refreshed.
  const begun = useRef(false); // The replay starts only once by itself.
  const ended = !!data && ["SUCCEEDED", "FAILED"].includes(data.payment.state); // Nothing more will happen to it, except a refund.
  useEffect(() => { // A finished payment is replayed. A running one is followed live.
    if (!data || !hall || begun.current) return; // Not ready, or already started.
    begun.current = true; // Remember it.
    ended ? hall.play(data) : hall.follow(id); // Replay it, or follow it.
  }, [data, hall, ended, id]);
  if (!data) return <Head title="Payment">{error || "Loading"}</Head>; // Still loading, or there is no such payment.
  const { payment: p, attempts, steps, ledger, events } = data; // Take the parts out.
  const net = ledger.reduce((n, r) => n + r.amount_paise, 0); // The sum of all money records. A refund counts as minus.
  const truth = net ? `${rupees(net)} taken` : ledger.length ? "Taken, then returned" : "No money taken"; // The money in words.
  const agree = p.state === "SUCCEEDED" ? net === p.amount_paise : p.state === "FAILED" && net === 0; // Both sides say the same thing.
  return (
    <>
      <p className="back"><a href="#payments">All payments</a></p>
      {/* The headline: amount, state and how it was paid. */}
      <header className="head story">
        <h1>{rupees(p.amount_paise)}</h1>
        <p>
          <Tag state={p.state} /> {p.method}, {p.bank}
          {p.network ? `, ${p.network}` : ""}, started {clock(p.created_at)}
        </p>
      </header>
      {error && <p className="alert" role="alert">{error}</p>}
      {/* The replay buttons need the 3D scene and a finished payment. */}
      {hall && ended && <Player reel={reel} hall={hall} story={data} />}
      {/* The question for the customer, if there is one. */}
      <Ask data={data} act={act} />

      {/* What we believe, next to what is true. */}
      <div className={agree ? "balance agree" : "balance"}>
        <div><h2>Paisa-X believes</h2><p>{STATE[p.state]}</p></div>
        <div><h2>The money</h2><p>{truth}</p></div>
        <p className="verdict">
          {agree ? "They agree" : p.state === "FAILED" ? "Extra charge, refund on its way" : "Not settled yet"}
        </p>
      </div>

      {/* The history. */}
      <h2>Step by step</h2>
      <ol className="steps">
        {/* The first step is the same for every payment. */}
        <li>
          <time>{clock(p.created_at)}</time>
          <span>The payment and its idempotency key were saved together</span>
        </li>
        {steps.map((s, i) => {
          // The sentence of this step.
          const text = <>
            <b>
              {s.gateway}:</b> {s.type === "webhook"
                ? `sent a signed message (webhook): ${s.to_state.toLowerCase()}`
                : STEP[s.to_state]}
          </>;
          // "at" marks the step the replay shows now.
          return <li key={i} className={`${s.type === "webhook" ? "" : s.to_state}${reel?.step === i ? " at" : ""}`}>
            <time>{clock(s.at)}</time>
            {hall && ended && s.type === "step" ? <button onClick={() => { // With a replay, each step is a button that jumps to it.
            if (!reel) hall.play(data); // No replay is open: start it.
            hall.jump(i); // Go to this step.
          }}>{text}</button> : <span>{text}</span>}</li>;
        })}
      </ol>
      {/* Events are messages for other programs. They are saved first and sent later, so none can get lost. */}
      <p className="note">
        {/* published_at is filled in when Kafka has it. */}
        {events.length} events for other systems were saved in the same database transactions. {events.filter((e) =>
          e.published_at).length} have reached Kafka.</p>

      {/* The router's reasons. */}
      <Fold title="Which gateway, and why">
      {attempts.map((a) => ( // One block for each try.
        <article key={a.id} className="attempt">
          <h3>Try {a.attempt_no}: {a.gateway}</h3>
          {/* Why this gateway. */}
          <p>{why(a)}</p>
          <ul className="scores">
            {Object.entries(a.scores ?? {}).sort((x, y) => y[1] - x[1]).map(([g, score]) => ( // The scores, highest first.
              <li key={g} className={g === a.gateway ? "chosen" : ""}>
                <span>{g}</span>
                {/* The bar. */}
                <span className="meter"><i style={{ width: `${100 * score}%` }} /></span>
                {/* The same as a number. */}
                <span className="num">{Math.round(100 * score)}%</span>
                {/* A gateway that is missing from the options was avoided. */}
                <span>{g === a.gateway ? "chosen" : a.options?.includes(g) ? "" : "avoided"}</span>
              </li>
            ))}
          </ul>
          {/* AWAITING_CUSTOMER becomes "awaiting customer". */}
          <p className="note">Our record: <b>{a.state.replaceAll("_", " ").toLowerCase()}</b>
            {a.failure_class ? ` (${a.failure_class})` : ""}. Gateway's own record: <b>
              {/* The truth, from the gateway itself. */}
              {REALLY[a.really] ?? a.really}
            </b>.</p>
          {a.refund_at
            && <p className="refund">Charged after the payment had already ended. The refund was queued at {clock(
              a.refund_at
            )} and {a.refunded_at
              ? `finished at ${clock(a.refunded_at)}`
              : "is in progress"}.</p>}
        </article>
      ))}
      {!attempts.length && <p className="hint">No gateway has been called yet.</p>}
      {/* The number to look for in the database or the logs. */}
      <p className="note">Payment ID: <code>{p.id}</code></p>
      </Fold>
    </>
  );
}

// ---------- Break things ----------
const SCENARIOS = [ // Ready-made failures for a demo.
  {
    name: "A gateway goes down", // Its name.
    kinds: ["outage"], // The failures it switches on.
    // What the person should look for.
    see: "The building collapses. Run live traffic, and payments leave it within seconds, then return after the repair."
  },
  {
    name: "Charged, but the reply is lost",
    kinds: ["timeout_after_charge", "webhook_lost"],
    see: "The antenna on the roof snaps. Make a payment: the customer has paid, but we do not know it. No second gateway is tried. After about 5 seconds the recovery worker asks the gateway and finds the charge."
  },
  {
    name: "A gateway lies about cancelling",
    kinds: ["void_bug"],
    see: "Make a UPI payment as the customer and wait about a minute. Paisa-X cancels it, checks again, catches the lie and keeps watching. Approve it late: it is still paid exactly once."
  },
  {
    name: "All result messages are lost",
    kinds: ["webhook_lost"],
    see: "Make a payment and approve it. No message arrives, so Paisa-X asks the gateway itself."
  },
];

export function BreakPage({ live, options, run, aim }: Shared & { aim: string }) { // aim = the gateway chosen by a click on its building.
  const names = Object.keys(options.gateways); // The five gateways.
  const gateway = names.includes(aim) ? aim : ""; // Kept in the address, so a click on a building chooses it.
  const [kind, setKind] = useState("outage"); // The chosen kind of failure.
  const [value, setValue] = useState(String(options.faults.outage.value)); // How strong it is. The server knows a good default.
  const [seconds, setSeconds] = useState("120"); // How long it lasts.
  const info = options.faults[kind]; // The help text and limits of the chosen failure.
  const target = gateway || "all gateways"; // Empty means all of them.
  const start = async (k: string, strength = options.faults[k].value) => { // One failure on the chosen gateway, or on all of them.
    for (const g of gateway ? [gateway] : names) // One after the other.
      await run("faults", "POST", { kind: k, gateway: g, seconds: Number(seconds), value: strength });
  };
  return (
    <>
      <Head title="Break things">Click a building, or choose it here. Every failure looks different, and everything repairs itself when the time is over.</Head>
      <div className="aim">
        <Choices
          label="Where"
          items={[["", "All gateways"], ...names.map((n): [string, string] => [n, n])]} // An empty value stands for all of them.
          value={gateway}
          onPick={(g) => {
          location.hash = g ? `break/${g}` : "break"; // Put the choice into the address.
        }} />
        <Choices
          label="How long"
          items={[["30", "30s"], ["60", "1 min"], ["120", "2 min"], ["300", "5 min"]]}
          value={seconds}
          // Remember the time.
          onPick={setSeconds} />
      </div>
      <p className="note">Break all gateways to be sure your own payment is affected. Break one gateway to see the router move traffic away from it.</p>
        <section>
          <h2>Ready-made failures</h2>
          <ul className="scenarios">{SCENARIOS.map((s) => ( // One row per ready-made failure.
            <li key={s.name}><div><h3>{s.name}</h3><p>{s.see}</p></div><button onClick={async () => { // Press once: every failure in the list starts.
              for (const k of s.kinds) await start(k);
            // The button only says Start, so screen readers get the full sentence.
            }} aria-label={`Start on ${target}: ${s.name}`}>Start</button></li>
          ))}</ul>
        </section>
        <section>
          <h2>Active now</h2>
          {/* What is broken now, and for how long. */}
          {live.faults.length ? <ul className="active">
            {live.faults.map((f, i) => <li key={i}>
              <span><b>{f.gateway}</b> {options.faults[f.kind]?.name ?? f.kind}</span>
              <span className="num">{f.seconds_left}s</span>
            </li>)}
          </ul> : <p className="hint">Nothing is broken.</p>}
          <Fold title="Build your own failure"><form onSubmit={(e) => { // For people who want more control.
            e.preventDefault(); // Stay on this page.
            start(kind, Number(value)); // Text -> number.
          }}>
            <label>What goes wrong<select value={kind} onChange={(e) => { // Another failure
              setKind(e.target.value);
              setValue(String(options.faults[e.target.value].value)); // brings its own default strength.
            }}>
              {Object.entries(options.faults).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
            </select></label>
            {/* What it does. */}
            <p className="note">{info.about}</p>
            {/* Some failures have no strength to choose. */}
            {info.unit && <label>
              {info.unit}
              <input
                required
                type="number"
                min={info.min} // The limits come from the server.
                max={info.max}
                step="any"
                value={value}
                onChange={(e) => setValue(e.target.value)} />
            </label>}
            <button className="main">Break {target}</button>
          </form></Fold>
        </section>
    </>
  );
}

// ---------- Money check ----------
const RULES: Record<string, string> = { // Each rule and what it means when it is broken.
  overcharged: "Customer charged more than the amount", success_without_charge: "Marked paid, but no money was taken", failed_with_money: "Marked failed, but money was kept",
  charge_without_payment: "Money taken with no payment record", illegal_transitions: "Payment history with an impossible step",
};

export function MoneyPage({ hall }: Shared) {
  const [report, setReport] = useState<Money | null>(null); // The last result.
  const [busy, setBusy] = useState(false); // A check is running.
  const [error, setError] = useState(""); // Why it failed.
  const check = async () => { // Compares every payment with the gateways' records.
    setBusy(true); // Start.
    setError("");
    try {
      setReport(await call("money-check", "POST")); // The server does the counting.
    } catch (e) {
      setReport(null); // An old result would be misleading, so remove it.
      setError((e as Error).message);
    }
    setBusy(false); // Finished, with or without an error.
  };
  useEffect(() => { hall?.weigh(busy, report && [report.ours_paise, report.gateways_paise]); }, [hall, busy, report]); // The scale shows the same two sums.
  useEffect(() => () => hall?.weigh(false, null), [hall]); // Empty it when leaving.
  const errors = report ? Object.values(report.violations).reduce((a, b) => a + b, 0) : 0; // All broken rules together.
  return (
    <>
      <Head title="Money check">Our records on one side, the money the gateways really hold on the other. Try it while things are broken.</Head>
      <div aria-live="polite">
        {/* Red for errors, green when both sides agree. */}
        <div className={report ? (errors ? "balance wrong" : "balance agree") : "balance"}>
          <div><h2>Our records say</h2><p>{report ? rupees(report.ours_paise) : "–"}</p></div>
          <div><h2>Gateways really hold</h2><p>{report ? rupees(report.gateways_paise) : "–"}</p></div>
          <p className="verdict">
            {!report // The verdict in one line.
              ? "Not checked yet"
              : errors
                ? `${errors} money errors found`
                : `${rupees(
                  report.gateways_paise - report.ours_paise
                )} difference in ${report.payments.toLocaleString("en-IN")} payments`}
          </p>
        </div>
        {/* The button's words follow the situation. */}
        <button className="main big" onClick={check} disabled={busy}>
          {busy ? "Checking every payment" : report ? "Check again" : "Check the money"}
        </button>
        {error && <p className="alert" role="alert">{error}</p>}
          <section>
            <h2>Rules that must never break</h2>
            <ul className="rules">{Object.entries(RULES).map(([k, rule]) => { // One line per rule.
              const n = report?.violations[k]; // How often it was broken. undefined = not checked yet.
              // No colour, red or green.
              return <li key={k} className={n === undefined ? "" : n ? "wrong" : "fine"}>
                <span>{rule}</span>
                <b className="num">{n === undefined ? "not checked" : `${n} found`}</b>
              </li>;
            })}</ul>
            {/* Links to the wrong payments. This should always stay empty. */}
            {!!report?.wrong.length && <p>Look at: {report.wrong.map((id) => <a key={id} href={`#payments/${id}`}>
              {id.slice(0, 8)} </a>)}
            </p>}
          </section>
          {/* Money on its way is not an error. It is shown so nobody has to guess. */}
          {report && <Fold title="Still moving">
            <dl className="counts">
              <div><dt>Payments not finished yet</dt><dd>{report.unresolved}</dd></div>
              <div><dt>Taken, but we are still confirming it</dt><dd>{rupees(report.unconfirmed_paise)}</dd></div>
              <div><dt>Extra charges on their way back</dt><dd>{report.refunding}</dd></div>
              <div><dt>Extra charges returned</dt><dd>{report.refunded}</dd></div>
            </dl>
            <p className="note">Payments with a refund on its way are left out until it is done. Covers payments since the simulator started at {clock(
              report.since
            )}.</p>
          </Fold>}
      </div>
    </>
  );
}

// ---------- Experiments ----------
// The three routers that were compared, by their names in the code.
const POLICIES = { static: "Fixed order", rolling: "Best recent success", thompson: "Learning router" };

function LoadTable({ rows }: { rows: LoadRow[] }) { // A table with one row per speed.
  if (!rows.length) return <p className="hint">No saved result.</p>; // This file was not made on this computer.
  return <div className="scroll"><table>
    {/* The headings. */}
    <thead>
      <tr>
        <th>Sent per second</th>
        <th className="num">Completed per second</th>
        <th className="num">Typical time</th>
        <th className="num">Slowest 5%</th>
        <th className="num">Failed</th>
        <th>Result</th>
      </tr>
    </thead>
    {/* One line for each traffic speed. */}
    <tbody>
      {rows.map((r) => <tr key={r.rate}>
        <td>{r.rate}</td>
        <td className="num">{r.done}</td>
        {/* The median: half of all payments were faster. */}
        <td className="num">{r.median.toLocaleString("en-IN")} ms</td>
        {/* p95: 95 out of 100 payments were faster than this. */}
        <td className="num">{r.p95.toLocaleString("en-IN")} ms</td>
        <td className="num">{r.failed}%</td>
        <td>{r.ok ? "Fine" : <span className="bad">Too much</span>}</td>
      </tr>)}
    </tbody>
  </table></div>;
}

export function ExperimentsPage({ hall }: Shared) {
  const [data, setData] = useState<Experiments | null>(null); // The saved results.
  const [error, setError] = useState(""); // Why loading failed.
  useEffect(() => { call<Experiments>("experiments").then(setData).catch((e) => setError(e.message)); }, []); // Load them once.
  const [pick, setPick] = useState("retry_storm"); // The failure shown in the 3D scene.
  const chosen = data?.replay?.summary[pick]; // The numbers of the chosen failure.
  useEffect(() => { // A new choice drops new bundles in the 3D scene.
    // One lane per router. Its height is the number of lost payments.
    if (chosen) hall?.race(Object.entries(POLICIES).map(([p, name]) => [name, chosen[p].regret]));
  }, [hall, chosen]);
  if (!data) return <Head title="Experiments">{error || "Loading"}</Head>;
  // One entry per failure. ALL is the average, so it is not a failure.
  const rows = Object.entries(data.replay?.summary ?? {}).filter(([name]) => name !== "ALL");
  const top = Math.max(1, ...rows.flatMap(([, r]) => Object.keys(POLICIES).map((p) => r[p].regret))); // The longest distance, to scale the dots.
  const all = data.replay?.summary.ALL; // The average over everything.
  return (
    <>
      <Head title="Experiments">Three ways to pick a gateway faced the same payments with the same luck. One bundle of notes is one lost payment out of 6,000. Saved results, not live.</Head>
      {/* The honest headline: the clever router did not win. */}
      {all && <section className="finding">
        <h2>The learning router did not win</h2>
        <p>Across all failures it succeeded {all.thompson.success_pct.toFixed( // toFixed(2) = two digits after the point.
          2
        )}% of the time. The simple rule, “best recent success”, got {all.rolling.success_pct.toFixed(
          2
        )}% and a fixed order got {all.static.success_pct.toFixed(
          2
        )}%. That is a tie, so the simple rule stayed the default. It pays off in a retry storm, where the fixed order loses far more payments.</p>
      </section>}
      <h2>Payments lost compared with a perfect router</h2>
      <p className="lead">Average of 30 worlds. Choose a failure to see its bundles fall. Further left is better: a perfect router, which always knows who is healthy, would be at 0.</p>
      {/* The legend. */}
      <ul className="totals">
        {Object.entries(POLICIES).map(([key, name]) => <li key={key}><i className={key} />{name}</li>)}
      </ul>
      <ul className="race">{rows.map(([name, r]) => ( // One row per failure, with three dots.
        // A click shows it in the 3D scene.
        <li key={name}><button aria-pressed={name === pick} onClick={() => setPick(name)}>
          {/* retry_storm -> retry storm. */}
          <span className="name">{name.replaceAll("_", " ")}</span>
          <span className="track" aria-hidden="true">
            {Object.keys(POLICIES).map((p) => <i // One dot per router.
              key={p}
              className={p}
              // Further right = more payments lost.
              style={{ left: `${(100 * r[p].regret) / top}%` }} />)}
          </span>
          {/* The same numbers as text. */}
          <small>
            {Object.entries(POLICIES).map(([p, label], i) => <span key={p}>
              {/* Only for screen readers, which cannot see the colours. */}
              <span className="hidden">{label}: </span>
              {i ? " / " : ""}
              {r[p].regret.toFixed(1)}
            </span>)}
          </small>
        </button></li>
      ))}</ul>
      {/* The results of the load test. */}
      <Fold title="How much traffic can one API process take?">
      {Object.entries(data.load).map(([name, rows]) => <section key={name}>
        <h3>{name}</h3>
        {/* The table for this computer. */}
        <LoadTable rows={rows} />
      </section>)}
      <p className="note">Each speed ran for 30 seconds. "Too much" means over 1% of payments failed, or the slowest 5% took more than twice as long as at the lowest speed.</p>
      </Fold>
    </>
  );
}
