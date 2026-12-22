// WHAT: the pages of the Control Room.
// WHY: each page answers one question an interviewer may ask, using live data.
// SAFE TO CHANGE: texts and the ready-made failures in SCENARIOS.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { call, clock, REALLY, rupees, STATE, STEP, type Answer, type Bar, type Experiments, type Live, type LoadRow, type Money, type Options, type Payment, type Story } from "./api";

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

const Tag = ({ state }: { state: string }) => <span className={`tag ${state}`}>{STATE[state] ?? state}</span>;

// ---------- Live ----------
const PARTS = [["paid", "Paid"], ["failed", "Failed"], ["open", "Still in progress"]] as const;

function PaymentChart({ bars, seconds }: { bars: Bar[]; seconds: number }) { // One column per 10 seconds.
  const [at, setAt] = useState<number | null>(null); // The column under the pointer.
  const top = Math.max(5, ...bars.map((b) => b.paid + b.failed + b.open));
  const shown = at === null ? null : bars[at];
  const ago = (i: number) => (bars.length - 1 - i) * seconds;
  return (
    <figure>
      <figcaption>
        <b>Payments started in each {seconds} seconds</b>
        <span className="legend">{PARTS.map(([key, name]) => <span key={key}><i className={key} />{name}{shown ? ` ${shown[key]}` : ""}</span>)}<span className="when">{at === null ? "Last 5 minutes" : ago(at) ? `${ago(at)} seconds ago` : "Now"}</span></span>
      </figcaption>
      <div className="plot" onPointerLeave={() => setAt(null)} role="img" aria-label={`Payments in the last 5 minutes: ${bars.reduce((n, b) => n + b.paid, 0)} paid, ${bars.reduce((n, b) => n + b.failed, 0)} failed, ${bars.reduce((n, b) => n + b.open, 0)} in progress`}>
        <span className="tick" aria-hidden="true">{top}</span>
        {bars.map((b, i) => (
          <div key={i} className={i === at ? "column on" : "column"} onPointerEnter={() => setAt(i)}>
            {[...PARTS].reverse().map(([key]) => b[key] > 0 && <i key={key} className={key} style={{ height: `${(100 * b[key]) / top}%` }} />)}
          </div>
        ))}
      </div>
    </figure>
  );
}

const HELPERS: Record<string, string> = { api: "Payment API", simulator: "Gateway simulator", recovery: "Recovery worker", relay: "Event relay", features: "Health worker", kafka: "Kafka", redis: "Redis" };

export function LivePage({ live, options, run }: Shared) {
  const [busy, setBusy] = useState(""); // Kafka or Redis is being switched.
  const done = live.bars.reduce((n, b) => ({ paid: n.paid + b.paid, failed: n.failed + b.failed }), { paid: 0, failed: 0 });
  const all = Object.values(live.gateways).reduce((n, g) => n + g.minute, 0);
  const quiet = live.bars.every((b) => b.paid + b.failed + b.open === 0);
  const flip = async (name: string) => { setBusy(name); await run(`services/${name}/${live.services[name] ? "stop" : "start"}`); setBusy(""); };
  return (
    <>
      <h1>Live system</h1>
      {quiet && <p className="hint">Nothing is happening yet. Choose a traffic speed above to send simulated payments through the real API.</p>}
      <dl className="tiles">
        <div><dt>Paid, last 5 minutes</dt><dd>{done.paid}</dd></div>
        <div><dt>Failed, last 5 minutes</dt><dd>{done.failed}</dd></div>
        <div><dt>Waiting for the customer</dt><dd>{live.waiting}</dd></div>
        <div><dt>Result unknown, being checked</dt><dd>{live.checking}</dd></div>
        <div><dt>Refunds in progress</dt><dd>{live.refunding}</dd></div>
      </dl>
      <PaymentChart bars={live.bars} seconds={live.bucket_seconds} />
      <p className="note">Some payments fail even when every gateway works, because simulated customers decline or give up.</p>

      <h2>Gateways, last minute</h2>
      <div className="scroll">
        <table>
          <thead><tr><th>Gateway</th><th>Traffic, last 5 minutes</th><th className="num">Share</th><th className="num">Working</th><th>Router</th><th><span className="hidden">Action</span></th></tr></thead>
          <tbody>
            {Object.entries(live.gateways).map(([name, g]) => {
              const top = Math.max(1, ...Object.values(live.gateways).flatMap((x) => x.bars)); // The same scale for every gateway.
              const down = live.faults.some((f) => f.gateway === name && f.kind === "outage");
              return (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td><div className="spark" aria-hidden="true">{g.bars.map((n, i) => <i key={i} style={{ height: `${(100 * n) / top}%` }} />)}</div></td>
                  <td className="num">{all ? `${Math.round((100 * g.minute) / all)}%` : "–"}</td>
                  <td className="num">{g.minute ? `${Math.round((100 * (g.minute - g.bad)) / g.minute)}%` : "–"}</td>
                  <td>{g.paused.length ? <span className="bad">Avoiding for {g.paused.join(", ")}</span> : "Allowed"}</td>
                  <td><button disabled={down} onClick={() => run("faults", "POST", { kind: "outage", gateway: name, seconds: 60, value: 1 })}>{down ? "Down" : "Break for 60s"}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note">Working = the gateway accepted the request. Avoiding = its circuit breaker is open, so the router sends only one test payment every 15 seconds.</p>

      <h2>Parts of the system</h2>
      <ul className="parts">
        {Object.entries(live.services).map(([name, on]) => (
          <li key={name}>
            <span><i className={on ? "dot" : "dot off"} /><b>{HELPERS[name]}</b> {busy === name ? (on ? "stopping" : "starting, up to a minute") : on ? "running" : "stopped"}</span>
            {(name === "kafka" || name === "redis") && <button disabled={!!busy} onClick={() => flip(name)}>{on ? "Stop" : "Start"}</button>}
          </li>
        ))}
        <li><span><b>{live.events_waiting.toLocaleString("en-IN")}</b> events waiting for Kafka</span></li>
      </ul>
      <p className="note">Stop Kafka while traffic is running. Payments continue, events wait safely in the database, and the number falls back to 0 about a minute after you start it again. {Object.keys(options.gateways).length} simulated gateways, no real money.</p>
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

export function PayPage({ options }: Shared) {
  const [form, setForm] = useState({ rupees: "499", method: "UPI", bank: options.banks[0], network: options.networks[0], test: "once", hold: true });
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
      <h1>Make a payment</h1>
      <div className="two">
        <form onSubmit={submit}>
          <label>Amount in rupees<input required type="number" min="0.02" max="1000000" step="0.01" inputMode="decimal" value={form.rupees} onChange={(e) => set({ rupees: e.target.value })} /></label>
          <label>Payment method<select value={form.method} onChange={(e) => set({ method: e.target.value })}>{options.methods.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>Customer's bank<select value={form.bank} onChange={(e) => set({ bank: e.target.value })}>{options.banks.map((b) => <option key={b}>{b}</option>)}</select></label>
          {form.method === "CARD" && <label>Card network<select value={form.network} onChange={(e) => set({ network: e.target.value })}>{options.networks.map((n) => <option key={n}>{n}</option>)}</select></label>}
          <fieldset>
            <legend>What to test</legend>
            {Object.entries(TESTS).map(([key, [name, about]]) => (
              <label key={key} className="choice"><input type="radio" name="test" checked={form.test === key} onChange={() => set({ test: key })} /><span><b>{name}</b>{about}</span></label>
            ))}
          </fieldset>
          <label className="choice"><input type="checkbox" checked={form.hold} onChange={(e) => set({ hold: e.target.checked })} /><span><b>I will play the customer</b>You approve or decline. Otherwise a simulated customer answers by itself.</span></label>
          <button className="main" disabled={state === "sending"}>{state === "sending" ? "Paying" : `Pay ${paise > 0 ? rupees(paise) : ""}`}</button>
          <p className="note">Simulated money only. Never type a real card or bank number.</p>
        </form>
        <section aria-live="polite">
          <h2>What the API answered</h2>
          {state === "error" && <p className="alert">{error}</p>}
          {!result && state !== "error" && <p className="hint">{state === "sending" ? "Waiting for the gateway" : "Press Pay. The answer from the real API appears here."}</p>}
          {result && <>
            <ol className="answers">{result.answers.map((a, i) => <li key={i}><b>Request {i + 1}</b> <code>HTTP {a.code}</code> in {a.ms} ms<br />{explain(a)}</li>)}</ol>
            {result.answers.length > 1 && <p><b>{result.answers.length} requests, 1 payment.</b> The database allows each idempotency key only once.</p>}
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
      <h1>Payments</h1>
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
      <p className="note">The newest 50 payments.</p>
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
  if (!data) return <><h1>Payment</h1><p className="hint">{error || "Loading"}</p></>;
  const { payment: p, attempts, steps, ledger, events } = data;
  const net = ledger.reduce((n, r) => n + r.amount_paise, 0);
  const waiting = attempts.filter((a) => a.really === "AWAITING_CUSTOMER"); // The gateway would still take the money.
  const act = async (gateway: string, attempt: string, action: string) => { await run(`customer/${gateway}/${attempt}/${action}`); await load(); };
  return (
    <>
      <p><a href="#payments">All payments</a></p>
      <h1>{rupees(p.amount_paise)} by {p.method}</h1>
      <p><Tag state={p.state} /> {p.bank}{p.network ? `, ${p.network}` : ""}, started {clock(p.created_at)}, <code>{p.id}</code></p>
      {error && <p className="alert" role="alert">{error}</p>}

      <div className="compare">
        <div><h2>What Paisa-X believes</h2><p>{STATE[p.state]}</p></div>
        <div><h2>What really happened to the money</h2><p>{net ? `${rupees(net)} taken from the customer` : ledger.length ? "Taken, then returned" : "No money taken"}</p></div>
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

      <h2>Which gateway, and why</h2>
      {attempts.map((a) => (
        <article key={a.id} className="attempt">
          <h3>Try {a.attempt_no}: {a.gateway}</h3>
          <p>{why(a)}</p>
          <ul className="scores">
            {Object.entries(a.scores ?? {}).sort((x, y) => y[1] - x[1]).map(([g, score]) => (
              <li key={g} className={g === a.gateway ? "chosen" : ""}><span>{g}</span><span className="meter"><i style={{ width: `${100 * score}%` }} /></span><span className="num">{Math.round(100 * score)}%</span><span>{g === a.gateway ? "chosen" : a.options?.includes(g) ? "" : "avoided, breaker open"}</span></li>
            ))}
          </ul>
          <p>Our record: <b>{a.state.replaceAll("_", " ").toLowerCase()}</b>{a.failure_class ? ` (${a.failure_class})` : ""}. Gateway's own record: <b>{REALLY[a.really] ?? a.really}</b>.</p>
          {a.refund_at && <p className="refund">Charged after the payment had already ended. The refund was queued at {clock(a.refund_at)} and {a.refunded_at ? `finished at ${clock(a.refunded_at)}` : "is in progress"}.</p>}
        </article>
      ))}
      {!attempts.length && <p className="hint">No gateway has been called yet.</p>}

      <h2>Step by step</h2>
      <ol className="steps">
        <li><time>{clock(p.created_at)}</time><span>The payment and its idempotency key were saved together</span></li>
        {steps.map((s, i) => <li key={i}><time>{clock(s.at)}</time><span><b>{s.gateway}:</b> {s.type === "webhook" ? `sent a signed message (webhook): ${s.to_state.toLowerCase()}` : STEP[s.to_state]}</span></li>)}
      </ol>

      <h2>Events for other systems</h2>
      <p>{events.length} events were saved in the same database transactions as the changes above. {events.filter((e) => e.published_at).length} have reached Kafka.</p>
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
      <h1>Break things</h1>
      <div className="pickers">
        <label>Gateway<select value={gateway} onChange={(e) => setGateway(e.target.value)}><option value="">All gateways</option>{names.map((n) => <option key={n} value={n}>{n} ({options.gateways[n].join(", ")})</option>)}</select></label>
        <label>For how many seconds<input type="number" min="5" max="600" value={seconds} onChange={(e) => setSeconds(e.target.value)} /></label>
      </div>
      <h2>Ready-made failures</h2>
      <ul className="scenarios">{SCENARIOS.map((s) => (
        <li key={s.name}><div><b>{s.name}</b><p>{s.see}</p></div><button onClick={async () => { for (const k of s.kinds) await start(k); }}>Start on {target}</button></li>
      ))}</ul>
      <p className="note">Break all gateways to be sure your own payment is affected. Break one gateway to see the router move traffic away from it.</p>

      <h2>Your own failure</h2>
      <form onSubmit={(e) => { e.preventDefault(); start(kind, Number(value)); }}>
        <label>What goes wrong<select value={kind} onChange={(e) => { setKind(e.target.value); setValue(String(options.faults[e.target.value].value)); }}>{Object.entries(options.faults).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}</select></label>
        <p>{info.about}</p>
        {info.unit && <label>{info.unit}<input required type="number" min={info.min} max={info.max} step="any" value={value} onChange={(e) => setValue(e.target.value)} /></label>}
        <button className="main">Break {target}</button>
      </form>

      <h2>Active now</h2>
      {live.faults.length ? <ul>{live.faults.map((f, i) => <li key={i}><b>{f.gateway}</b>: {options.faults[f.kind]?.name ?? f.kind}, {f.seconds_left} seconds left</li>)}</ul> : <p className="hint">Nothing is broken.</p>}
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
      <h1>Money check</h1>
      <p>Compares every payment in our database with the simulator's hidden record of money that really moved. Try it while things are broken.</p>
      <button className="main" onClick={check} disabled={busy}>{busy ? "Checking every payment" : "Check the money"}</button>
      {error && <p className="alert" role="alert">{error}</p>}
      {report && <div aria-live="polite">
        <p className={errors ? "verdict bad" : "verdict"}>{errors ? `${errors} money errors found` : `No money errors in ${report.payments.toLocaleString("en-IN")} payments`}</p>
        <table>
          <tbody>
            <tr><th scope="row">Our records: money from paid payments</th><td className="num">{rupees(report.ours_paise)}</td></tr>
            <tr><th scope="row">Gateways really hold for them</th><td className="num">{rupees(report.gateways_paise)}</td></tr>
            <tr><th scope="row">Difference</th><td className="num"><b>{rupees(report.gateways_paise - report.ours_paise)}</b></td></tr>
            <tr><th scope="row">Taken, but we are still confirming it</th><td className="num">{rupees(report.unconfirmed_paise)}</td></tr>
          </tbody>
        </table>
        <h2>Rules that must never break</h2>
        <table><tbody>{Object.entries(report.violations).map(([k, n]) => <tr key={k}><th scope="row">{RULES[k] ?? k}</th><td className={n ? "num bad" : "num"}>{n}</td></tr>)}</tbody></table>
        {!!report.wrong.length && <p>Look at: {report.wrong.map((id) => <a key={id} href={`#payments/${id}`}>{id.slice(0, 8)} </a>)}</p>}
        <p className="note">{report.unresolved} payments are not finished yet. {report.refunding} have an extra charge on its way back and are left out until the refund is done. {report.refunded} extra charges have been returned. Covers payments since the simulator started at {clock(report.since)}.</p>
      </div>}
    </>
  );
}

// ---------- Experiments ----------
const POLICIES = { static: "Fixed order", rolling: "Best recent success (default)", thompson: "Learning router" };

function LoadTable({ rows }: { rows: LoadRow[] }) {
  if (!rows.length) return <p className="hint">No saved result.</p>;
  return <div className="scroll"><table>
    <thead><tr><th className="num">Sent per second</th><th className="num">Completed per second</th><th className="num">Typical time</th><th className="num">Slowest 5%</th><th className="num">Failed</th><th>Result</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.rate}><td className="num">{r.rate}</td><td className="num">{r.done}</td><td className="num">{r.median.toLocaleString("en-IN")} ms</td><td className="num">{r.p95.toLocaleString("en-IN")} ms</td><td className="num">{r.failed}%</td><td>{r.ok ? "Fine" : <span className="bad">Too much</span>}</td></tr>)}</tbody>
  </table></div>;
}

export function ExperimentsPage() {
  const [data, setData] = useState<Experiments | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { call<Experiments>("experiments").then(setData).catch((e) => setError(e.message)); }, []);
  if (!data) return <><h1>Experiments</h1><p className="hint">{error || "Loading"}</p></>;
  const rows = Object.entries(data.replay?.summary ?? {}).filter(([name]) => name !== "ALL");
  const top = Math.max(1, ...rows.flatMap(([, r]) => Object.keys(POLICIES).map((p) => r[p].regret)));
  const all = data.replay?.summary.ALL;
  return (
    <>
      <h1>Experiments</h1>
      <p>Saved results, not live. Every router faced the same simulated payments with the same luck: 30 worlds of 6,000 payments for each failure.</p>
      <h2>Payments lost compared with a perfect router</h2>
      <p>Out of 6,000. Shorter is better. A perfect router always knows which gateway is healthy, so nobody can beat it.</p>
      <p className="legend">{Object.entries(POLICIES).map(([key, name]) => <span key={key}><i className={key} />{name}</span>)}</p>
      <div className="regret">{rows.map(([name, r]) => (
        <div key={name}><b>{name.replaceAll("_", " ")}</b><div>{Object.entries(POLICIES).map(([p, label]) => <div key={p} className="row" title={`${label}: ${r[p].regret.toFixed(1)}`}><i className={p} style={{ width: `${(85 * r[p].regret) / top}%` }} /><span className="num">{r[p].regret.toFixed(1)}</span></div>)}</div></div>
      ))}</div>
      {all && <p><b>The honest result:</b> across all failures, the learning router succeeded {all.thompson.success_pct.toFixed(2)}% of the time and the simple one {all.rolling.success_pct.toFixed(2)}%. Fixed order got {all.static.success_pct.toFixed(2)}%. That is a tie, so the simple router stayed the default. Its real advantage shows in a retry storm, where fixed order loses far more payments.</p>}
      <h2>How much traffic can one API process take?</h2>
      {Object.entries(data.load).map(([name, rows]) => <section key={name}><h3>{name}</h3><LoadTable rows={rows} /></section>)}
      <p className="note">Each speed ran for 30 seconds. "Too much" means over 1% of payments failed, or the slowest 5% took more than twice as long as at the lowest speed.</p>
    </>
  );
}
