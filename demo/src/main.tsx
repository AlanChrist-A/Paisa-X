// WHAT: the "Kill a Gateway" page. It plays back runs recorded by demo/record.py.
// HOW: everything on screen is worked out from two values: the clock `t` and the gateway you broke.
// SAFE TO CHANGE: texts, TRIP and WINDOW.
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import recording from "./runs.json";
import "./style.css";

type Payment = [atMs: number, paid: number, tried: number[], refused: number[]]; // One recorded payment.
type Run = { payments: Payment[]; audit: { payments: number; unresolved: number; pending_reversals: number; violations: Record<string, number> } };

const { gateways, seconds, killAt, healAt } = recording;
const runs = recording.runs as unknown as Record<string, Run>; // JSON lists have no fixed length in TypeScript.
const TRIP = 0.9; // Seconds a dot takes to reach a gateway.
const WINDOW = 5; // Seconds of recent traffic behind each "share" number.
const END = seconds + 3; // Lets the last dots land.

const landed = (p: Payment) => p[0] / 1000 + TRIP * p[2].length; // When its last try arrives.
const paidBy = (run: Run, t: number) => run.payments.filter((p) => p[1] && landed(p) <= t).length;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t) % 60).padStart(2, "0")}`;

function Lane({ index, t, run, broken, choosing, onBreak }: { index: number; t: number; run: Run; broken: boolean; choosing: boolean; onBreak: () => void }) {
  const name = gateways[index];
  const recent = run.payments.filter((p) => p[0] / 1000 > t - WINDOW && p[0] / 1000 <= t);
  const share = recent.length ? Math.round((100 * recent.filter((p) => p[2][0] === index).length) / recent.length) : 0; // First choice only.
  const dots = run.payments.flatMap((p) =>
    p[2].flatMap((gateway, n) => {
      const progress = (t - p[0] / 1000 - n * TRIP) / TRIP; // 0 = leaving, 1 = arrived.
      if (gateway !== index || progress < 0 || progress > 1.35) return []; // Stays a moment after it lands.
      const state = progress < 1 ? "moving" : p[3][n] ? "refused" : "accepted";
      return [<i key={`${p[0]}-${n}`} className={`dot ${state}`} style={{ left: `${Math.min(progress, 1) * 100}%` }} />];
    }),
  );
  return (
    <li className={broken ? "lane broken" : "lane"}>
      <span className="name">{name}</span>
      <div className="track" aria-hidden="true">{dots}</div>
      <span className="share">{broken ? "down" : `${share}%`}</span>
      <button onClick={onBreak} disabled={!choosing} aria-label={`Break ${name}`}>Break</button>
    </li>
  );
}

function App() {
  const [t, setT] = useState(0); // Seconds into the recording.
  const [target, setTarget] = useState<string | null>(null); // The gateway the visitor broke.
  const stop = target ? END : killAt - 0.01; // Without a choice, wait just before the break.

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const step = Math.min((now - last) / 1000, 0.1); // A hidden tab must not skip ahead.
      last = now;
      setT((old) => Math.min(old + step, stop));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stop]);

  const smart = runs[`${target ?? gateways[0]}/smart`]; // Every run is identical until the break.
  const fixed = runs[`${target ?? gateways[0]}/fixed`];
  const down = target !== null && t >= killAt && t < healAt;
  const waiting = !target && t >= stop;
  const done = t >= END;
  const smartPaid = paidBy(smart, t);
  const fixedPaid = paidBy(fixed, t);
  const saved = smartPaid - fixedPaid;
  const broken = [smart, fixed].reduce((sum, r) => sum + Object.values(r.audit.violations).reduce((a, b) => a + b, 0), 0);

  const choose = (name: string) => { setTarget(name); setT((old) => Math.max(old, killAt)); };
  const restart = () => { setTarget(null); setT(0); };

  const result = saved > 0 ? `Smart routing completed ${saved} more payments.`
    : `Fixed routing only uses ${gateways[0]}, so it lost nothing here. Smart routing ${saved ? `completed ${-saved} fewer, the price of spreading payments out` : "completed the same number"}. Try breaking ${gateways[0]}.`;
  const message = done ? `${target} was down for ${healAt - killAt} seconds. ${result}`
    : waiting ? "Your turn: break a gateway."
    : !target ? "Payments are flowing. Break any gateway."
    : down ? `${target} is down. Watch the traffic leave it.`
    : `${target} is back. Paisa-X tests it with a few payments first.`;

  return (
    <main>
      <header>
        <p className="brand">Paisa-X</p>
        <h1>Break a payment gateway</h1>
        <p>Each dot is one payment, sent to one of five gateways. When a gateway fails, Paisa-X sends payments elsewhere, and it never keeps a double charge.</p>
      </header>

      <p className={waiting ? "message call" : "message"} role="status">{message}</p>

      <ol className="lanes">
        {gateways.map((name, i) => (
          <Lane key={name} index={i} t={t} run={smart} broken={down && target === name} choosing={!target} onBreak={() => choose(name)} />
        ))}
      </ol>
      <p className="legend"><i className="dot accepted" /> accepted <i className="dot refused" /> refused <span>% = share of new payments</span> <span className="time">{clock(t)}</span></p>

      <section className="score" aria-label="Payments completed">
        <div className="saved"><b>{saved}</b><span>more payments completed than fixed routing</span></div>
        <div><b>{smartPaid}</b><span>completed with smart routing</span></div>
        <div><b>{fixedPaid}</b><span>completed with fixed routing</span></div>
        <div><b>{broken}</b><span>money errors in the audit of both runs</span></div>
      </section>

      {done && <button className="again" onClick={restart}>Break another gateway</button>}

      <footer>
        <p><b>What is real here:</b> a recording of the actual Paisa-X payment code, database and recovery worker. The gateways, banks and customers are simulated, and no real money moves.</p>
        <p><b>Fixed routing</b> always uses the first gateway on its list and tries once. Both runs get the same payments and the same luck. Some payments fail in both, because customers decline or give up. Payments count as soon as they land; the real customer approval time is skipped.</p>
        <p><a href="https://github.com/AlanChrist-A/Paisa-X">Code and full results on GitHub</a></p>
      </footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
