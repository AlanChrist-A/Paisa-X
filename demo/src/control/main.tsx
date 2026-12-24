// WHAT: the Control Room shell: the 3D bank district behind everything, the panel of the open page, and the menu.
// HOW: asks the server for the live numbers and the newest payment steps once a second. The part after # in the address picks the page.
// SAFE TO CHANGE: the menu names.
import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { call, either, IN_BROWSER, type Live, type Move, type Options } from "./api";
import "@fontsource-variable/anek-latin/wdth.css"; // The typeface, stored with the page. It works offline.
import { GuidePage, makeTour } from "./guide";
import { World, type Reel, type Say } from "./hall/world";
import { Icon } from "./parts";
import { BreakPage, ExperimentsPage, LivePage, MoneyPage, PayPage, PaymentsPage, StoryPage } from "./screens";
import "./style.css";
import { Tale } from "./tale";

const MENU = { live: "Live", pay: "Pay", break: "Break", money: "Money" }; // Always visible: what most visitors come for.
const MORE = { payments: "All payments", experiments: "Experiments", guide: "Guide", home: "The scroll story" }; // Behind "More".
const PAGES = { ...MENU, ...MORE };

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
  const [hash, setHash] = useState(location.hash.slice(1) || "home");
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

  const sync = useCallback(async () => { // Gets the newest steps and moves the cards.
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
    const follow = () => { setHash(location.hash.slice(1) || "home"); setOpen(true); };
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
  const ready = live && options, story = !(page in PAGES) || page === "home"; // The scroll story is the front page.
  useEffect(() => { if (hall && live) hall.update(live); }, [hall, live]);
  useEffect(() => { hall?.show(page === "payments" && id ? "story" : page in PAGES ? page : "home", id); hall?.movie(page === "live"); setReel(null); panel.current?.scrollTo(0, 0); scrollTo(0, 0); }, [hall, page, id, setReel]);
  useLayoutEffect(() => { // Tells the camera how much of the scene the panel covers.
    const measure = () => { const wide = matchMedia("(min-width: 60rem)").matches; hall?.panel(!wide ? 0 : story ? -innerWidth * 0.4 : open && ready ? panel.current?.offsetWidth ?? 0 : 0); };
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [hall, open, story, ready]);

  const steps = ready ? makeTour({ live, options, run }) : [], step = tour && steps[tour.step];
  const shared = ready && { live, options, run, hall, sync };
  const names = live ? [...new Set(live.faults.map((f) => f.gateway))] : [], kinds = live ? [...new Set(live.faults.map((f) => f.kind))] : [];
  const begin = () => { setTour({ step: 0, done: false }); location.hash = "guide"; };
  const link = ([key, name]: [string, string]) => <a key={key} href={`#${key}`} aria-current={page === key ? "page" : undefined}><Icon name={key} />{name}</a>;

  return (
    <div className={story ? "shell telling" : open ? "shell" : "shell wide"}>
      <div className="stage" ref={host} />
      <a className="brand" href="#home" aria-label="Paisa-X, start"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 16h7c7 0 6-9 13-9h6M10 16c7 0 6 9 13 9h6M10 16h19" /></svg><span>Paisa-X{IN_BROWSER && <small>Simulation in your browser</small>}</span></a>
      {story && <Tale hall={hall} begin={begin} />}
      {!story && !shared && <main className="loading"><h1>Paisa-X Control Room</h1><p role="status">{offline ? "Cannot reach the server. Is `uv run paisa up` still running?" : either("Connecting to the running system", "Opening")}</p></main>}
      {!story && shared && <>
        <div className="over">
          <div className="status" aria-live="polite">
            {names.length > 0 && <p className="alarm"><a href="#break">{names.length > 1 ? `${names.length} gateways` : names[0]}: {kinds.length > 1 ? `${kinds.length} failures` : options.faults[kinds[0]]?.name.toLowerCase() ?? kinds[0]}</a><button onClick={() => run("faults", "DELETE")}>Repair all</button></p>}
            {free && <button className="main" onClick={() => hall?.release()}>Give the camera back</button>}
          </div>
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
              : <GuidePage start={begin} />}
          </div>
        </main>
        <button className="toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Hide the panel" : "Show the panel"} title={open ? "Hide the panel" : "Show the panel"}><Icon name="side" /></button>
        <nav aria-label="Pages">
          {Object.entries(MENU).map(link)}
          <button popoverTarget="more" className={page in MORE ? "here" : ""}><Icon name="more" />More</button>
          <div id="more" popover="auto" onClick={(e) => e.currentTarget.hidePopover()}>{Object.entries(MORE).map(link)}</div>
        </nav>
      </>}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
