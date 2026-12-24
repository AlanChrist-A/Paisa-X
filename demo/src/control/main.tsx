// WHAT: the Control Room shell: the 3D payment hall behind everything, the panel of the open page, and the control bar.
// HOW: asks the server for the live numbers and the newest payment steps once a second. The part after # in the address picks the page.
// SAFE TO CHANGE: the menu names and traffic speeds.
import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { call, either, IN_BROWSER, type Live, type Move, type Options } from "./api";
import "@fontsource-variable/anek-latin/wdth.css"; // The typeface, stored with the page. It works offline.
import { GuidePage, makeTour } from "./guide";
import { World, type Reel, type Say } from "./hall/world";
import { Choices, Icon } from "./parts";
import { BreakPage, ExperimentsPage, LivePage, MoneyPage, PayPage, PaymentsPage, StoryPage } from "./screens";
import "./style.css";

const PAGES = { guide: "Guide", live: "Live", pay: "Pay", payments: "Payments", break: "Break things", money: "Money check", experiments: "Experiments" };
const SPEEDS = [0, 1, 3, 5, 10]; // Payments per second.

function useHall() { // Creates the 3D scene once and listens to it.
  const host = useRef<HTMLDivElement>(null);
  const [hall, setHall] = useState<World | null>(null);
  const [say, setSay] = useState<Say>(null); // What the camera is looking at.
  const [free, setFree] = useState(false); // The person moved the camera.
  const [reel, setReel] = useState<Reel | null>(null); // Progress of a replay.
  useEffect(() => {
    let world: World | null = null;
    try {
      world = new World(host.current!, { say: setSay, free: setFree, reel: setReel, pick: (kind, id) => { location.hash = kind === "gateway" ? `break/${id}` : `payments/${id}`; } }, matchMedia("(prefers-reduced-motion: reduce)").matches);
      setHall(world);
    } catch { /* No 3D on this computer. The panels show the same facts as text. */ }
    return () => { world?.dispose(); setHall(null); };
  }, []);
  return { host, hall, say, free, reel, setReel };
}

function App() {
  const [hash, setHash] = useState(location.hash.slice(1) || "guide");
  const [live, setLive] = useState<Live | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState(""); // The last button that failed.
  const [offline, setOffline] = useState(false);
  const [open, setOpen] = useState(true); // The panel is visible.
  const [tour, setTour] = useState<{ step: number; done: boolean } | null>(null);
  const { host, hall, say, free, reel, setReel } = useHall();
  const panel = useRef<HTMLElement>(null);
  const last = useRef<number | null>(null); // The newest payment step we know.
  const asking = useRef(false);

  const sync = useCallback(async () => { // Gets the newest steps and moves the parcels.
    if (!hall || asking.current) return;
    asking.current = true;
    try {
      const fresh = last.current === null, r = await call<{ last: number; moves: Move[] }>(fresh ? "moves" : `moves?after=${last.current}`);
      last.current = r.last;
      hall.feed(r.moves, r.last, fresh);
    } catch { /* The live numbers already show that the server is gone. */ }
    asking.current = false;
  }, [hall]);

  const refresh = useCallback(async () => {
    try { setLive(await call<Live>("live")); setOffline(false); } catch { setOffline(true); }
  }, []);

  useEffect(() => { // Load the form choices and follow the address.
    const load = () => call<Options>("options").then(setOptions).catch(() => setTimeout(load, 2000));
    load();
    const follow = () => { setHash(location.hash.slice(1) || "guide"); setOpen(true); };
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);

  useEffect(() => { // Keep refreshing.
    let timer = 0, on = true;
    last.current = null;
    const loop = async () => { await Promise.all([refresh(), sync()]); if (on) timer = window.setTimeout(loop, 1000); }; // Waits for each answer, so slow answers never pile up.
    loop();
    const back = () => { if (!document.hidden) last.current = null; }; // A hidden page stands still. Start again from now, not from an hour ago.
    document.addEventListener("visibilitychange", back);
    return () => { on = false; clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [refresh, sync]);

  const run = useCallback(async (path: string, method = "POST", body?: unknown) => { // Every button uses this.
    setError("");
    try { await call(path, method, body); } catch (e) { setError((e as Error).message); }
    await refresh();
  }, [refresh]);

  const [page, id = ""] = hash.split("/");
  const ready = live && options;
  useEffect(() => { if (hall && live) hall.update(live); }, [hall, live]);
  useEffect(() => { hall?.show(page === "payments" && id ? "story" : page in PAGES ? page : "guide", id); hall?.movie(page === "live"); setReel(null); panel.current?.scrollTo(0, 0); document.querySelector("nav [aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [hall, page, id, setReel]);
  useLayoutEffect(() => { // Tells the camera how much of the scene the panel covers.
    const measure = () => hall?.panel(open && ready && matchMedia("(min-width: 60rem)").matches ? panel.current?.offsetWidth ?? 0 : 0);
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [hall, open, page, ready]);

  const steps = ready ? makeTour({ live, options, run }) : [], step = tour && steps[tour.step];
  const shared = ready && { live, options, run, hall, sync };
  const broken = live ? [...new Set(live.faults.map((f) => f.kind))] : [];

  return (
    <div className={open ? "shell" : "shell wide"}>
      <div className="stage" ref={host} />
      <a className="brand" href="#guide" aria-label="Paisa-X guide"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 16h7c7 0 6-9 13-9h6M10 16c7 0 6 9 13 9h6M10 16h19" /></svg>Paisa-X{IN_BROWSER && <small>Simulation in your browser</small>}</a>
      {!shared && <main className="loading"><h1>Paisa-X Control Room</h1><p role="status">{offline ? "Cannot reach the server. Is `uv run paisa up` still running?" : either("Connecting to the running system", "Opening the hall")}</p></main>}
      {shared && <>
        <div className="over">
          {hall && <div className="tools">
            {free ? <button className="main" onClick={() => hall.release()}>Give the camera back</button> : !say && live.rate > 0 && ["live", "guide"].includes(page) && <button onClick={() => hall.next()}>Follow a payment</button>}
            <button onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Hide the panel" : "Show the panel"}</button>
          </div>}
          {step && <section className="tour" aria-label="Guided tour" aria-live="polite">
            <p>Step {tour.step + 1} of {steps.length}</p>
            <h2>{step.name}</h2>
            <p>{tour.done ? step.see : step.why}</p>
            <div>
              {tour.done
                ? tour.step + 1 < steps.length ? <button className="main" onClick={() => setTour({ step: tour.step + 1, done: false })}>Next step</button> : <button className="main" onClick={() => { setTour(null); location.hash = "guide"; }}>Finish</button>
                : <button className="main" onClick={async () => { await step.act(); setTour({ ...tour, done: true }); }}>{step.button}</button>}
              <button onClick={() => setTour(null)}>End tour</button>
            </div>
          </section>}
          {say && <p className="say"><b>{say.title}</b><span>{say.text}</span>{page !== "payments" && <a href={`#payments/${say.id}`}>Open its story</a>}</p>}
        </div>
        <main className="dock" ref={panel} inert={!open} tabIndex={-1}>
          {offline && <p className="alert" role="alert">Lost contact with the server. The numbers below are old. Trying again.</p>}
          {error && <p className="alert" role="alert">{error} <button onClick={() => setError("")}>Dismiss</button></p>}
          <div className="page" key={page + (page === "payments" ? id : "")}>
            {page === "pay" ? <PayPage key={id} test={id || undefined} {...shared} />
              : page === "payments" ? (id ? <StoryPage key={id} id={id} reel={reel} {...shared} /> : <PaymentsPage />)
              : page === "break" ? <BreakPage aim={id} {...shared} />
              : page === "money" ? <MoneyPage {...shared} />
              : page === "experiments" ? <ExperimentsPage {...shared} />
              : page === "live" ? <LivePage {...shared} />
              : <GuidePage start={() => setTour({ step: 0, done: false })} />}
          </div>
        </main>
        <div className="bar">
          <nav aria-label="Pages">{Object.entries(PAGES).map(([key, name]) => <a key={key} href={`#${key}`} aria-current={page === key ? "page" : undefined}><Icon name={key} />{name}</a>)}</nav>
          <div className="faults" aria-live="polite">
            {broken.length > 0 && <><span>{broken.map((kind) => { // One entry per kind of failure.
              const hit = live.faults.filter((f) => f.kind === kind), names = [...new Set(hit.map((f) => f.gateway))];
              return `${names.length === Object.keys(live.gateways).length ? "All gateways" : names.join(", ")}: ${options.faults[kind]?.name.toLowerCase() ?? kind}`;
            }).join(". ")}</span><button onClick={() => run("faults", "DELETE")}>Repair all</button></>}
          </div>
          <Choices label="Payments per second" items={SPEEDS.map((s) => [s, s ? String(s) : "Off"])} value={live.rate} onPick={(s) => run("traffic", "POST", { per_second: s })} />
        </div>
      </>}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
