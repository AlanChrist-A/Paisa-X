// WHAT: the Control Room shell: menu, live traffic switch, active failures, and the page you are on.
// HOW: asks the server for the live numbers once a second. The part after # in the address picks the page.
// SAFE TO CHANGE: the menu names and traffic speeds.
import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { call, type Live, type Options } from "./api";
import { BreakPage, ExperimentsPage, LivePage, MoneyPage, PayPage, PaymentsPage, StoryPage } from "./screens";
import "./style.css";

const PAGES = { live: "Live", pay: "Make a payment", payments: "Payments", break: "Break things", money: "Money check", experiments: "Experiments" };
const SPEEDS = [0, 1, 3, 5, 10]; // Payments per second.

function App() {
  const [hash, setHash] = useState(location.hash.slice(1) || "live");
  const [live, setLive] = useState<Live | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState(""); // The last button that failed.
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setLive(await call<Live>("live"));
      setOffline(false);
    } catch { setOffline(true); }
  }, []);

  useEffect(() => { // Runs once: load the form choices, follow the address, and keep refreshing.
    const load = () => call<Options>("options").then(setOptions).catch(() => setTimeout(load, 2000));
    load();
    const follow = () => { setHash(location.hash.slice(1) || "live"); window.scrollTo(0, 0); };
    addEventListener("hashchange", follow);
    let timer = 0;
    const loop = async () => { await refresh(); timer = window.setTimeout(loop, 1000); }; // Waits for each answer, so slow answers never pile up.
    loop();
    return () => { clearTimeout(timer); removeEventListener("hashchange", follow); };
  }, [refresh]);

  const run = async (path: string, method = "POST", body?: unknown) => { // Every button uses this.
    setError("");
    try { await call(path, method, body); } catch (e) { setError((e as Error).message); }
    await refresh();
  };

  const [page, id] = hash.split("/");
  if (!live || !options) return <main className="loading"><h1>Paisa-X Control Room</h1><p role="status">{offline ? "Cannot reach the server. Is `uv run paisa up` still running?" : "Connecting to the running system"}</p></main>;
  const shared = { live, options, run };

  return (
    <div className="shell">
      <nav aria-label="Pages">
        <p className="brand">Paisa-X</p>
        {Object.entries(PAGES).map(([key, name]) => <a key={key} href={`#${key}`} aria-current={page === key ? "page" : undefined}>{name}</a>)}
      </nav>
      <main>
        <div className="bar">
          <fieldset className="speeds">
            <legend>Live traffic, payments per second</legend>
            {SPEEDS.map((s) => <button key={s} aria-pressed={live.rate === s} onClick={() => run("traffic", "POST", { per_second: s })}>{s || "Off"}</button>)}
          </fieldset>
          <div className="faults" aria-live="polite">
            {live.faults.length ? <>
              <ul>{[...new Set(live.faults.map((f) => f.kind))].map((kind) => { // One line per kind of failure.
                const hit = live.faults.filter((f) => f.kind === kind), names = [...new Set(hit.map((f) => f.gateway))];
                return <li key={kind}><b>{names.length === Object.keys(live.gateways).length ? "All gateways" : names.join(", ")}</b>: {options.faults[kind]?.name.toLowerCase() ?? kind}, {Math.max(...hit.map((f) => f.seconds_left))}s left</li>;
              })}</ul>
              <button onClick={() => run("faults", "DELETE")}>Repair all</button>
            </> : <span>All gateways are working normally</span>}
          </div>
        </div>
        {offline && <p className="alert" role="alert">Lost contact with the server. The numbers below are old. Trying again.</p>}
        {error && <p className="alert" role="alert">{error} <button onClick={() => setError("")}>Dismiss</button></p>}
        {page === "pay" ? <PayPage {...shared} />
          : page === "payments" ? (id ? <StoryPage key={id} id={id} run={run} /> : <PaymentsPage />)
          : page === "break" ? <BreakPage {...shared} />
          : page === "money" ? <MoneyPage />
          : page === "experiments" ? <ExperimentsPage />
          : <LivePage {...shared} />}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
