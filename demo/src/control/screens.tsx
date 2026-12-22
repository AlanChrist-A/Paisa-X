// WHAT: the pages of the Control Room.
// WHY: each page answers one question an interviewer may ask, using live data.
// SAFE TO CHANGE: texts and the ready-made failures in SCENARIOS.
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { call, clock, REALLY, rupees, STATE, STEP, type Answer, type Bar, type Experiments, type Live, type LoadRow, type Money, type Options, type Payment, type Story } from "./api";
import { Choices, Head, Tag } from "./parts";

type Run = (path: string, method?: string, body?: unknown) => Promise<void>;
type Shared = { live: Live; options: Options; run: Run };

function usePoll<T>(path: string, every = 1500) { // Asks again and again while the page is open.
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setData(await call<T>(path)); setError(""); } catch (e) { setError((e as Error).message); }
  }, [path]);
  useEffect(() => {
    let timer = 0, open = true;
    const loop = async () => { await load(); if (open) timer = window.setTimeout(loop, every); };
    loop();
    return () => { open = false; clearTimeout(timer); };
  }, [load, every]);
  return { data, error, load };
}

// ---------- Live ----------
const PARTS = [["paid", "Paid"], ["failed", "Failed"], ["open", "Still in progress"]] as const;

function PaymentChart({ bars, seconds }: { bars: Bar[]; seconds: number }) { // One column per 10 seconds.
  const [at, setAt] = useState<number | null>(null); // The column under the pointer.
  const top = Math.max(5, ...bars.map((b) => b.paid + b.failed + b.open));
  const sum = bars.reduce((n, b) => ({ paid: n.paid + b.paid, failed: n.failed + b.failed, open: n.open + b.open }), { paid: 0, failed: 0, open: 0 });
  const shown = at === null ? sum : bars[at]; // The legend counts everything, or only the column you point at.
  const ago = (i: number) => (bars.length - 1 - i) * seconds;
  return (
    <figure>
      <figcaption>
        <h2>{at === null ? "Payments, last 5 minutes" : ago(at) ? `Payments started ${ago(at)} seconds ago` : "Payments starting now"}</h2>
        <ul className="totals">{PARTS.map(([key, name]) => <li key={key}><i className={key} /><b>{shown[key].toLocaleString("en-IN")}</b> {name}</li>)}</ul>
      </figcaption>
      <div className="plot" onPointerLeave={() => setAt(null)} role="img" aria-label={`Payments in the last 5 minutes: ${sum.paid} paid, ${sum.failed} failed, ${sum.open} in progress`}>
        <span className="tick" aria-hidden="true">{top}</span>
        {bars.map((b, i) => (
          <div key={i} className={i === at ? "column on" : "column"} onPointerEnter={() => setAt(i)}>
            {[...PARTS].reverse().map(([key]) => b[key] > 0 && <i key={key} className={key} style={{ height: `${(100 * b[key]) / top}%` }} />)}
          </div>
        ))}
      </div>
      <div className="ends" aria-hidden="true"><span>5 minutes ago</span><span>now</span></div>
    </figure>
  );
}

const LANE = 76, BAND = 68; // CHANGE ME: height of one gateway row, and total thickness of all lines, in pixels. LANE must match .lanes in style.css.

function Flow({ live, options, run }: Shared) { // The router and its five gateways. Line thickness = share of the payments.
  const lanes = Object.entries(live.gateways), all = lanes.reduce((n, [, g]) => n + g.minute, 0);
  const widths = lanes.map(([, g]) => (all ? Math.max(1.5, (BAND * g.minute) / all) : 1.5));
  let from = (lanes.length * LANE - widths.reduce((a, b) => a + b, 0)) / 2; // Lines leave the router side by side, so start above the middle.
  return (
    <section className="flow" aria-label="Where payments went in the last minute">
      <div className="source">
        <h2>Router</h2>
        {live.rate ? <p><b>{live.rate}</b> new payments per second</p> : <><p>{all ? "Traffic is off." : "No payments yet."}</p><button className="main" onClick={() => run("traffic", "POST", { per_second: 3 })}>Start traffic</button></>}
      </div>
      <svg className="lines-out" viewBox={`0 0 100 ${lanes.length * LANE}`} preserveAspectRatio="none" aria-hidden="true">
        {lanes.map(([name, g], i) => {
          const start = from + widths[i] / 2, end = (i + 0.5) * LANE;
          from += widths[i];
          const cut = live.faults.some((f) => f.gateway === name && f.kind === "outage") || g.paused.length > 0; // Broken, or avoided by the router.
          const d = `M0 ${start.toFixed(1)}C50 ${start.toFixed(1)} 50 ${end} 100 ${end}`;
          const move = { d: `path("${d}")` } as CSSProperties; // Lets the browser slide the line to its new place.
          return <g key={name} className={cut ? "cut" : ""}><path d={d} style={{ ...move, strokeWidth: widths[i] }} />{live.rate > 0 && widths[i] > 5 && <path className="drops" d={d} style={move} />}</g>;
        })}
      </svg>
      <ul className="lanes">
        {lanes.map(([name, g]) => {
          const down = live.faults.find((f) => f.gateway === name && f.kind === "outage");
          return (
            <li key={name} className={down || g.paused.length ? "cut" : ""} style={{ "--share": `${all ? (100 * g.minute) / all : 0}%` } as CSSProperties}>
              <div><h3>{name}</h3><small>{options.gateways[name].length === options.methods.length ? "All methods" : `No ${options.methods.filter((m) => !options.gateways[name].includes(m)).join(", ")}`}</small></div>
              <p className="share"><b>{all ? Math.round((100 * g.minute) / all) : 0}%</b><small>of payments</small></p>
              <p><b>{g.minute ? `${Math.round((100 * (g.minute - g.bad)) / g.minute)}%` : "–"}</b><small>accepted</small></p>
              <p className="state">{g.paused.length ? `Avoided for ${g.paused.join(", ")}` : down ? "Down, not noticed yet" : "In use"}</p>
              <button disabled={!!down} onClick={() => run("faults", "POST", { kind: "outage", gateway: name, seconds: 60, value: 1 })}>{down ? `${down.seconds_left}s left` : "Break for 60s"}</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const HELPERS: Record<string, string> = { api: "Payment API", simulator: "Gateway simulator", recovery: "Recovery worker", relay: "Event relay", features: "Health worker", kafka: "Kafka", redis: "Redis" };

export function LivePage({ live, options, run }: Shared) {
  const [busy, setBusy] = useState(""); // Kafka or Redis is being switched.
  const flip = async (name: string) => { setBusy(name); await run(`services/${name}/${live.services[name] ? "stop" : "start"}`); setBusy(""); };
  return (
    <>
      <Head title="Live">Each line is the share of payments a gateway got in the last minute. Break one and its line turns red.</Head>
      <Flow live={live} options={options} run={run} />
      <div className="wide-narrow">
        <PaymentChart bars={live.bars} seconds={live.bucket_seconds} />
        <section>
          <h2>Not settled yet</h2>
          <dl className="counts">
            <div><dt>Waiting for the customer</dt><dd>{live.waiting}</dd></div>
            <div><dt>Result unknown, being checked</dt><dd>{live.checking}</dd></div>
            <div><dt>Refunds in progress</dt><dd>{live.refunding}</dd></div>
            <div><dt>Events waiting for Kafka</dt><dd>{live.events_waiting.toLocaleString("en-IN")}</dd></div>
          </dl>
          <p className="note">Some payments fail even when every gateway works, because simulated customers decline or give up.</p>
        </section>
      </div>
      <h2>Programs running now</h2>
      <ul className="parts">
        {Object.entries(live.services).map(([name, on]) => (
          <li key={name} className={on ? "" : "off"}>
            <span><b>{HELPERS[name]}</b><small>{busy === name ? (on ? "Stopping" : "Starting, up to a minute") : on ? "Running" : "Stopped"}</small></span>
            {(name === "kafka" || name === "redis") && <button disabled={!!busy} onClick={() => flip(name)}>{on ? "Stop" : "Start"}</button>}
          </li>
        ))}
      </ul>
      <p className="note">Try stopping Kafka while traffic runs. Payments continue and their events wait in the database. After you start Kafka again, the waiting events are sent and the count returns to 0.</p>
    </>
  );
}

// ---------- Make a payment ----------
const TESTS = { once: ["Pay once", "The normal case."], double: ["Click Pay twice, then retry", "Two identical requests at the same moment, then one more. Only one payment may exist."], changed: ["Reuse the key for another amount", "A bug in the shop. The second request must be refused."] };

function explain(a: Answer) { // One API answer in plain words.
  if (a.code === 409) return "Refused for now: the first request is still running";
  if (a.code === 422) return "Refused: this key already belongs to a different payment";
  if (a.replayed) return "Got the saved answer. No new payment was made";
  return `Created the payment. State: ${STATE[a.body.state ?? ""] ?? a.body.state ?? a.body.error}`;
}

export function PayPage({ options, test = "once" }: Shared & { test?: string }) {
  const [form, setForm] = useState({ rupees: "499", method: "UPI", bank: options.banks[0], network: options.networks[0], test: test in TESTS ? test : "once", hold: true });
  const [result, setResult] = useState<{ payment_id: string | null; answers: Answer[] } | null>(null);
  const [state, setState] = useState<"" | "sending" | "error">("");
  const [error, setError] = useState("");
  const set = (change: Partial<typeof form>) => setForm({ ...form, ...change });
  const paise = Math.round(Number(form.rupees) * 100);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState("sending"); setResult(null);
    try {
      setResult(await call("pay", "POST", { amount_paise: paise, method: form.method, bank: form.bank, network: form.method === "CARD" ? form.network : null, test: form.test, hold: form.hold }));
      setState("");
    } catch (x) { setError((x as Error).message); setState("error"); }
  };

  return (
    <>
      <Head title="Make a payment">This form calls the same API a shop would use. The answer on the right is exactly what the shop gets back.</Head>
      <div className="desk">
        <form onSubmit={submit}>
          <label className="amount">Amount<span>₹<input required type="number" min="0.02" max="1000000" step="0.01" inputMode="decimal" value={form.rupees} onChange={(e) => set({ rupees: e.target.value })} /></span></label>
          <Choices label="Payment method" items={options.methods.map((m) => [m, m])} value={form.method} onPick={(method) => set({ method })} />
          <div className="pair">
            <label>Customer's bank<select value={form.bank} onChange={(e) => set({ bank: e.target.value })}>{options.banks.map((b) => <option key={b}>{b}</option>)}</select></label>
            {form.method === "CARD" && <label>Card network<select value={form.network} onChange={(e) => set({ network: e.target.value })}>{options.networks.map((n) => <option key={n}>{n}</option>)}</select></label>}
          </div>
          <fieldset>
            <legend>What to test</legend>
            {Object.entries(TESTS).map(([key, [name, about]]) => (
              <label key={key} className="choice"><input type="radio" name="test" checked={form.test === key} onChange={() => set({ test: key })} /><span><b>{name}</b>{about}</span></label>
            ))}
          </fieldset>
          <label className="choice"><input type="checkbox" checked={form.hold} onChange={(e) => set({ hold: e.target.checked })} /><span><b>I will play the customer</b>You approve or decline. Otherwise a simulated customer answers by itself.</span></label>
          <button className="main big" disabled={state === "sending"}>{state === "sending" ? "Paying" : `Pay ${paise > 0 ? rupees(paise) : ""}`}</button>
          <p className="note">Simulated money only. Never type a real card or bank number.</p>
        </form>
        <section className="panel" aria-live="polite">
          <h2>What the API answered</h2>
          {state === "error" && <p className="alert">{error}</p>}
          {!result && state !== "error" && <p className="hint">{state === "sending" ? "Waiting for the gateway" : "Nothing sent yet. Press Pay, and each request appears here with its status code and time."}</p>}
          {result && <>
            <ol className="answers">{result.answers.map((a, i) => (
              <li key={i} className={a.code < 300 ? "" : "refused"}><code>{a.code}</code><div><b>Request {i + 1}</b><p>{explain(a)}</p><span className="time"><i style={{ width: `${(100 * a.ms) / Math.max(...result.answers.map((x) => x.ms))}%` }} /></span></div><span className="num">{a.ms} ms</span></li>
            ))}</ol>
            {result.answers.length > 1 && <p className="result"><b>{result.answers.length} requests, 1 payment.</b> The database allows each idempotency key only once.</p>}
            {result.payment_id && <a className="button main" href={`#payments/${result.payment_id}`}>Open this payment</a>}
          </>}
        </section>
      </div>
    </>
  );
}

// ---------- Payments and one payment's story ----------
export function PaymentsPage() {
  const [state, setState] = useState("");
  const { data, error } = usePoll<Payment[]>(`payments${state ? `?state=${state}` : ""}`);
  return (
    <>
      <Head title="Payments">The newest 50 payments. Open one to see every step and what really happened to its money.</Head>
      <label className="inline">Show<select value={state} onChange={(e) => setState(e.target.value)}><option value="">All states</option>{Object.entries(STATE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {error && <p className="alert" role="alert">{error}</p>}
      {data && !data.length && <p className="hint">No payments here yet. <a href="#pay">Make one</a>, or switch on live traffic.</p>}
      {!!data?.length && <div className="scroll"><table>
        <thead><tr><th>Time</th><th className="num">Amount</th><th>Method</th><th>Gateways tried</th><th>State</th><th><span className="hidden">Open</span></th></tr></thead>
        <tbody>{data.map((p) => (
          <tr key={p.id}>
            <td>{clock(p.created_at)}</td><td className="num">{rupees(p.amount_paise)}</td><td>{p.method}, {p.bank}</td><td>{p.gateways?.join(", then ") ?? "none"}</td>
            <td><Tag state={p.state} />{p.refund && " extra charge refunded or queued"}</td><td><a href={`#payments/${p.id}`} aria-label={`Open payment ${p.id.slice(0, 8)}`}>Open</a></td>
          </tr>
        ))}</tbody>
      </table></div>}
    </>
  );
}

function why(a: Story["attempts"][number]) { // Why the router chose this gateway.
  const scores = a.scores ?? {}, best = Math.max(...Object.values(scores));
  if (a.fallback) return "The routing policy failed, so the fixed priority order was used.";
  if (a.explored) return "A planned test. 5% of payments try another gateway, so the scores stay fresh.";
  if (scores[a.gateway] < best) return "Not the highest score. Either a better one is being avoided, or this is the single test payment that checks if a broken gateway has recovered.";
  return "It had the best recent success rate. On a tie, the fixed priority order decides.";
}

export function StoryPage({ id, run }: { id: string; run: Run }) {
  const { data, error, load } = usePoll<Story>(`payments/${id}`);
  if (!data) return <Head title="Payment">{error || "Loading"}</Head>;
  const { payment: p, attempts, steps, ledger, events } = data;
  const net = ledger.reduce((n, r) => n + r.amount_paise, 0);
  const waiting = attempts.filter((a) => a.really === "AWAITING_CUSTOMER"); // The gateway would still take the money.
  const act = async (gateway: string, attempt: string, action: string) => { await run(`customer/${gateway}/${attempt}/${action}`); await load(); };
  const truth = net ? `${rupees(net)} taken` : ledger.length ? "Taken, then returned" : "No money taken";
  const agree = p.state === "SUCCEEDED" ? net === p.amount_paise : p.state === "FAILED" && net === 0; // Both sides say the same thing.
  return (
    <>
      <p className="back"><a href="#payments">All payments</a></p>
      <header className="head story"><h1>{rupees(p.amount_paise)}</h1><p><Tag state={p.state} /> {p.method}, {p.bank}{p.network ? `, ${p.network}` : ""}, started {clock(p.created_at)}<br /><code>{p.id}</code></p></header>
      {error && <p className="alert" role="alert">{error}</p>}

      <div className={agree ? "balance agree" : "balance"}>
        <div><h2>Paisa-X believes</h2><p>{STATE[p.state]}</p></div>
        <div><h2>The money</h2><p>{truth}</p></div>
        <p className="verdict">{agree ? "They agree" : p.state === "FAILED" ? "Extra charge, refund on its way" : "Not settled yet"}</p>
      </div>

      {waiting.map((a) => (
        <div key={a.id} className="ask">
          <p><b>{p.state === "PENDING_CONFIRMATION" ? `Time is up, but ${a.gateway} still shows the prompt. Paisa-X does not know if you will pay, so it tries no other gateway.` : `You are the customer. ${a.gateway} asks: pay ${rupees(p.amount_paise)}?`}</b></p>
          <button className="main" onClick={() => act(a.gateway, a.id, "approve")}>Approve</button> <button onClick={() => act(a.gateway, a.id, "decline")}>Decline</button>
          <p className="note">Or do nothing. After about {{ UPI: 60, CARD: 75, NETBANKING: 150 }[p.method]} seconds, Paisa-X cancels the attempt.</p>
        </div>
      ))}
      {p.state === "FAILED" && attempts.filter((a) => ["VOIDED", "DECLINED", "FAILED"].includes(a.really)).slice(-1).map((a) => (
        <div key={a.id} className="ask">
          <p><b>This payment ended and no money was taken. What if {a.gateway} has a bug and charges the customer anyway?</b></p>
          <button onClick={() => act(a.gateway, a.id, "charge_anyway")}>Charge the customer anyway</button>
          <p className="note">Paisa-X cannot prevent a gateway's own bug. It must notice the charge and return the money.</p>
        </div>
      ))}

      <div className="desk even">
        <section>
          <h2>Step by step</h2>
          <ol className="steps">
            <li><time>{clock(p.created_at)}</time><span>The payment and its idempotency key were saved together</span></li>
            {steps.map((s, i) => <li key={i} className={s.type === "webhook" ? "" : s.to_state}><time>{clock(s.at)}</time><span><b>{s.gateway}:</b> {s.type === "webhook" ? `sent a signed message (webhook): ${s.to_state.toLowerCase()}` : STEP[s.to_state]}</span></li>)}
          </ol>
          <p className="note">{events.length} events for other systems were saved in the same database transactions. {events.filter((e) => e.published_at).length} have reached Kafka.</p>
        </section>
        <section>
          <h2>Which gateway, and why</h2>
          {attempts.map((a) => (
            <article key={a.id} className="attempt">
              <h3>Try {a.attempt_no}: {a.gateway}</h3>
              <p>{why(a)}</p>
              <ul className="scores">
                {Object.entries(a.scores ?? {}).sort((x, y) => y[1] - x[1]).map(([g, score]) => (
                  <li key={g} className={g === a.gateway ? "chosen" : ""}><span>{g}</span><span className="meter"><i style={{ width: `${100 * score}%` }} /></span><span className="num">{Math.round(100 * score)}%</span><span>{g === a.gateway ? "chosen" : a.options?.includes(g) ? "" : "avoided"}</span></li>
                ))}
              </ul>
              <p className="note">Our record: <b>{a.state.replaceAll("_", " ").toLowerCase()}</b>{a.failure_class ? ` (${a.failure_class})` : ""}. Gateway's own record: <b>{REALLY[a.really] ?? a.really}</b>.</p>
              {a.refund_at && <p className="refund">Charged after the payment had already ended. The refund was queued at {clock(a.refund_at)} and {a.refunded_at ? `finished at ${clock(a.refunded_at)}` : "is in progress"}.</p>}
            </article>
          ))}
          {!attempts.length && <p className="hint">No gateway has been called yet.</p>}
        </section>
      </div>
    </>
  );
}

// ---------- Break things ----------
const SCENARIOS = [ // Ready-made failures for a demo.
  { name: "A gateway goes down", kinds: ["outage"], see: "Choose one gateway and run live traffic. On the Live page, traffic leaves it within seconds and returns after the repair." },
  { name: "Charged, but the reply is lost", kinds: ["timeout_after_charge", "webhook_lost"], see: "Make a payment. The customer has paid, but we do not know it. No second gateway is tried. After about 5 seconds the recovery worker asks the gateway and finds the charge." },
  { name: "A gateway lies about cancelling", kinds: ["void_bug"], see: "Make a UPI payment as the customer and wait about a minute. Paisa-X cancels it, checks again, catches the lie and keeps watching. Approve it late: it is still paid exactly once." },
  { name: "All result messages are lost", kinds: ["webhook_lost"], see: "Make a payment and approve it. No message arrives, so Paisa-X asks the gateway itself." },
];

export function BreakPage({ live, options, run }: Shared) {
  const names = Object.keys(options.gateways);
  const [gateway, setGateway] = useState("");
  const [kind, setKind] = useState("outage");
  const [value, setValue] = useState(String(options.faults.outage.value));
  const [seconds, setSeconds] = useState("120");
  const info = options.faults[kind];
  const target = gateway || "all gateways"; // Empty means all of them.
  const start = async (k: string, strength = options.faults[k].value) => { // One failure on the chosen gateway, or on all of them.
    for (const g of gateway ? [gateway] : names) await run("faults", "POST", { kind: k, gateway: g, seconds: Number(seconds), value: strength });
  };
  return (
    <>
      <Head title="Break things">Choose where and for how long, then start a failure. Everything repairs itself when the time is over.</Head>
      <div className="aim">
        <Choices label="Where" items={[["", "All gateways"], ...names.map((n): [string, string] => [n, n])]} value={gateway} onPick={setGateway} />
        <Choices label="How long" items={[["30", "30s"], ["60", "1 min"], ["120", "2 min"], ["300", "5 min"]]} value={seconds} onPick={setSeconds} />
      </div>
      <p className="note">Break all gateways to be sure your own payment is affected. Break one gateway to see the router move traffic away from it.</p>
      <div className="desk wide-left">
        <section>
          <h2>Ready-made failures</h2>
          <ul className="scenarios">{SCENARIOS.map((s) => (
            <li key={s.name}><div><h3>{s.name}</h3><p>{s.see}</p></div><button onClick={async () => { for (const k of s.kinds) await start(k); }} aria-label={`Start on ${target}: ${s.name}`}>Start</button></li>
          ))}</ul>
        </section>
        <section>
          <h2>Active now</h2>
          {live.faults.length ? <ul className="active">{live.faults.map((f, i) => <li key={i}><span><b>{f.gateway}</b> {options.faults[f.kind]?.name ?? f.kind}</span><span className="num">{f.seconds_left}s</span></li>)}</ul> : <p className="hint">Nothing is broken.</p>}
          <form className="panel" onSubmit={(e) => { e.preventDefault(); start(kind, Number(value)); }}>
            <h2>Build your own</h2>
            <label>What goes wrong<select value={kind} onChange={(e) => { setKind(e.target.value); setValue(String(options.faults[e.target.value].value)); }}>{Object.entries(options.faults).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}</select></label>
            <p className="note">{info.about}</p>
            {info.unit && <label>{info.unit}<input required type="number" min={info.min} max={info.max} step="any" value={value} onChange={(e) => setValue(e.target.value)} /></label>}
            <button className="main">Break {target}</button>
          </form>
        </section>
      </div>
    </>
  );
}

// ---------- Money check ----------
const RULES: Record<string, string> = {
  overcharged: "Customer charged more than the amount", success_without_charge: "Marked paid, but no money was taken", failed_with_money: "Marked failed, but money was kept",
  charge_without_payment: "Money taken with no payment record", illegal_transitions: "Payment history with an impossible step",
};

export function MoneyPage() {
  const [report, setReport] = useState<Money | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const check = async () => {
    setBusy(true); setError("");
    try { setReport(await call("money-check", "POST")); } catch (e) { setReport(null); setError((e as Error).message); }
    setBusy(false);
  };
  const errors = report ? Object.values(report.violations).reduce((a, b) => a + b, 0) : 0;
  return (
    <>
      <Head title="Money check">Compares every payment in our database with the simulator's hidden record of money that really moved. Try it while things are broken.</Head>
      <div aria-live="polite">
        <div className={report ? (errors ? "balance wrong" : "balance agree") : "balance"}>
          <div><h2>Our records say</h2><p>{report ? rupees(report.ours_paise) : "–"}</p></div>
          <div><h2>Gateways really hold</h2><p>{report ? rupees(report.gateways_paise) : "–"}</p></div>
          <p className="verdict">{!report ? "Not checked yet" : errors ? `${errors} money errors found` : `${rupees(report.gateways_paise - report.ours_paise)} difference in ${report.payments.toLocaleString("en-IN")} payments`}</p>
        </div>
        <button className="main big" onClick={check} disabled={busy}>{busy ? "Checking every payment" : report ? "Check again" : "Check the money"}</button>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="desk even">
          <section>
            <h2>Rules that must never break</h2>
            <ul className="rules">{Object.entries(RULES).map(([k, rule]) => { const n = report?.violations[k]; return <li key={k} className={n === undefined ? "" : n ? "wrong" : "fine"}><span>{rule}</span><b className="num">{n === undefined ? "not checked" : `${n} found`}</b></li>; })}</ul>
            {!!report?.wrong.length && <p>Look at: {report.wrong.map((id) => <a key={id} href={`#payments/${id}`}>{id.slice(0, 8)} </a>)}</p>}
          </section>
          {report && <section>
            <h2>Still moving</h2>
            <dl className="counts">
              <div><dt>Payments not finished yet</dt><dd>{report.unresolved}</dd></div>
              <div><dt>Taken, but we are still confirming it</dt><dd>{rupees(report.unconfirmed_paise)}</dd></div>
              <div><dt>Extra charges on their way back</dt><dd>{report.refunding}</dd></div>
              <div><dt>Extra charges returned</dt><dd>{report.refunded}</dd></div>
            </dl>
            <p className="note">Payments with a refund on its way are left out until it is done. Covers payments since the simulator started at {clock(report.since)}.</p>
          </section>}
        </div>
      </div>
    </>
  );
}

// ---------- Experiments ----------
const POLICIES = { static: "Fixed order", rolling: "Best recent success", thompson: "Learning router" };

function LoadTable({ rows }: { rows: LoadRow[] }) {
  if (!rows.length) return <p className="hint">No saved result.</p>;
  return <div className="scroll"><table>
    <thead><tr><th>Sent per second</th><th className="num">Completed per second</th><th className="num">Typical time</th><th className="num">Slowest 5%</th><th className="num">Failed</th><th>Result</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.rate}><td>{r.rate}</td><td className="num">{r.done}</td><td className="num">{r.median.toLocaleString("en-IN")} ms</td><td className="num">{r.p95.toLocaleString("en-IN")} ms</td><td className="num">{r.failed}%</td><td>{r.ok ? "Fine" : <span className="bad">Too much</span>}</td></tr>)}</tbody>
  </table></div>;
}

export function ExperimentsPage() {
  const [data, setData] = useState<Experiments | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { call<Experiments>("experiments").then(setData).catch((e) => setError(e.message)); }, []);
  if (!data) return <Head title="Experiments">{error || "Loading"}</Head>;
  const rows = Object.entries(data.replay?.summary ?? {}).filter(([name]) => name !== "ALL");
  const top = Math.max(1, ...rows.flatMap(([, r]) => Object.keys(POLICIES).map((p) => r[p].regret)));
  const all = data.replay?.summary.ALL;
  return (
    <>
      <Head title="Experiments">Saved results, not live. Every router faced the same simulated payments with the same luck: 30 worlds of 6,000 payments for each failure.</Head>
      {all && <section className="finding">
        <h2>The learning router did not win</h2>
        <p>Across all failures it succeeded {all.thompson.success_pct.toFixed(2)}% of the time. The simple rule, “best recent success”, got {all.rolling.success_pct.toFixed(2)}% and a fixed order got {all.static.success_pct.toFixed(2)}%. That is a tie, so the simple rule stayed the default. It pays off in a retry storm, where the fixed order loses far more payments.</p>
      </section>}
      <h2>Payments lost compared with a perfect router</h2>
      <p className="lead">Out of 6,000. Further left is better. A perfect router always knows which gateway is healthy, so nobody can beat it.</p>
      <div className="scroll"><table className="dots">
        <thead><tr><th>Failure</th><th className="axis"><span>0</span><span>{Math.round(top)} lost</span></th>{Object.entries(POLICIES).map(([key, name]) => <th key={key} className="num"><i className={key} />{name}</th>)}</tr></thead>
        <tbody>{rows.map(([name, r]) => (
          <tr key={name}><th scope="row">{name.replaceAll("_", " ")}</th>
            <td><div className="track" aria-hidden="true">{Object.keys(POLICIES).map((p) => <i key={p} className={p} style={{ left: `${(100 * r[p].regret) / top}%` }} />)}</div></td>
            {Object.keys(POLICIES).map((p) => <td key={p} className="num">{r[p].regret.toFixed(1)}</td>)}</tr>
        ))}</tbody>
      </table></div>
      <h2>How much traffic can one API process take?</h2>
      {Object.entries(data.load).map(([name, rows]) => <section key={name}><h3>{name}</h3><LoadTable rows={rows} /></section>)}
      <p className="note">Each speed ran for 30 seconds. "Too much" means over 1% of payments failed, or the slowest 5% took more than twice as long as at the lowest speed.</p>
    </>
  );
}
