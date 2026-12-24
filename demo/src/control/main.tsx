// WHAT: the Control Room shell: the 3D town behind everything, the panel of the open page, and the menu.
// HOW: asks the server for the live numbers and the newest payment steps once a second. The part after # in the address picks the page.
// SAFE TO CHANGE: the menu names.
// React's tools: state = memory of a component, effect = work after drawing, ref = a box that survives redraws.
import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client"; // Puts React into the page.
// The helper that talks to the server, and the shapes of its answers.
import { call, either, IN_BROWSER, type Live, type Move, type Options } from "./api";
import "@fontsource-variable/anek-latin/wdth.css"; // The typeface, stored with the page. It works offline.
import { GuidePage, makeTour } from "./guide"; // The Guide screen and the tour steps.
import { World, type Reel, type Say } from "./hall/world"; // The 3D town.
import { Icon } from "./parts"; // Small drawings for the menu.
import { BreakPage, ExperimentsPage, LivePage, MoneyPage, PayPage, PaymentsPage, StoryPage } from "./screens"; // The other screens.
import "./style.css"; // Colours and layout.
import { Tale } from "./tale"; // The scroll story.

const MENU = { live: "Live", pay: "Pay", break: "Break", money: "Money" }; // Always visible: what most visitors come for.
const MORE = { payments: "All payments", experiments: "Experiments", guide: "Guide", home: "In this town" }; // Behind "More".
const PAGES = { ...MENU, ...MORE }; // All pages in one list. The ... copies the entries.

function useHall() { // Creates the 3D scene once and listens to it.
  const host = useRef<HTMLDivElement>(null); // The box on the page that holds the 3D picture.
  const [hall, setHall] = useState<World | null>(null); // The town itself. null = not built, or this computer has no 3D.
  const [say, setSay] = useState<Say>(null); // What the camera is looking at.
  const [free, setFree] = useState(false); // The person moved the camera.
  const [reel, setReel] = useState<Reel | null>(null); // Progress of a replay.
  useEffect(() => { // Runs once, after the first drawing, because the list at the end is empty.
    let world: World | null = null; // Kept here so the clean-up below can find it.
    try { // Building 3D can fail on old computers.
      // Give it the box and the functions it may call.
      world = new World(host.current!, { say: setSay, free: setFree, reel: setReel, pick: (kind, id) => {
        // A click on a building opens Break. A click on a card opens its story.
        location.hash = kind === "gateway" ? `break/${id}` : `payments/${id}`;
      } }, matchMedia("(prefers-reduced-motion: reduce)").matches); // Honour the "less motion" setting of the computer.
      setHall(world); // Now the rest of the page may use it.
    } catch { /* No 3D on this computer. The panels show the same facts as text. */ }
    return () => { // React calls this when the page goes away.
      world?.dispose(); // Free the graphics memory.
      setHall(null); // Forget it.
    };
  }, []); // The empty list means: never run this again.
  return { host, hall, say, free, reel, setReel }; // Everything the page needs to know about the scene.
}

function App() { // The whole page.
  const [hash, setHash] = useState(location.hash.slice(1) || "home"); // The page name from the address. No name = the scroll story.
  const [live, setLive] = useState<Live | null>(null); // The newest live numbers.
  const [options, setOptions] = useState<Options | null>(null); // Gateways, banks and failures for the menus.
  const [error, setError] = useState(""); // The last button that failed.
  const [offline, setOffline] = useState(false); // The server does not answer.
  const [open, setOpen] = useState(true); // The panel is visible.
  const [tour, setTour] = useState<{ step: number; done: boolean } | null>(null); // The guided tour: which step, and whether its button was pressed.
  const { host, hall, say, free, reel, setReel } = useHall(); // Build the 3D scene.
  const panel = useRef<HTMLElement>(null); // The panel with the open screen.
  const last = useRef<number | null>(null); // The newest payment step we know.
  const asking = useRef(false); // True while a question is on its way, so we never ask twice at once.

  const sync = useCallback(async () => { // Gets the newest steps and moves the cards.
    if (!hall || asking.current) return; // No scene, or still waiting for the last answer.
    asking.current = true; // Close the door.
    try {
      const fresh = last.current === null, // The first time we have no number yet.
        // The first time ask for the newest steps. After that only for what is new.
        r = await call<{ last: number; moves: Move[] }>(fresh ? "moves" : `moves?after=${last.current}`);
      last.current = r.last; // Remember where we are.
      hall.feed(r.moves, r.last, fresh); // Give the steps to the scene, which moves the cards.
    } catch { /* The live numbers already show that the server is gone. */ }
    asking.current = false; // Open the door again.
  }, [hall]); // React makes this function again only when the scene changes.

  const refresh = useCallback(async () => { // Gets the live numbers.
    try { // The server may be gone.
      setLive(await call<Live>("live")); // Ask and remember.
      setOffline(false); // It answered.
    } catch { setOffline(true); } // It did not. The page says so and keeps trying.
  }, []);

  useEffect(() => { // Load the form choices and follow the address.
    // Fails while the server starts, so try again after two seconds.
    const load = () => call<Options>("options").then(setOptions).catch(() => setTimeout(load, 2000));
    load(); // First try.
    const follow = () => { // Runs when the part after # changes.
      setHash(location.hash.slice(1) || "home"); // Open that page.
      setOpen(true); // Show the panel again if it was hidden.
    };
    addEventListener("hashchange", follow); // The browser tells us about each change.
    return () => removeEventListener("hashchange", follow); // Stop listening when the page goes away.
  }, []);

  useEffect(() => { // Keep refreshing.
    let timer = 0, on = true; // The waiting timer, and whether we should go on.
    last.current = null; // Start fresh with a new scene.
    // Waits for each answer, so slow answers never pile up.
    const loop = async () => { // One round.
      await Promise.all([refresh(), sync()]); // Both questions at the same time.
      if (on) timer = window.setTimeout(loop, 1000); // The next round starts one second after the answers.
    };
    loop(); // Go.
    const back = () => { if (!document.hidden) last.current = null; }; // A hidden page stands still. Start again from now, not from an hour ago.
    document.addEventListener("visibilitychange", back); // The browser reports when the tab is hidden or shown.
    return () => { // Clean-up.
      on = false; // No new round.
      clearTimeout(timer); // Cancel the waiting one.
      document.removeEventListener("visibilitychange", back); // Stop listening.
    };
  }, [refresh, sync]); // Start again if one of these changes.

  // path = what to do, body = the details.
  const run = useCallback(async (path: string, method = "POST", body?: unknown) => { // Every button uses this.
    setError(""); // Forget the old error.
    try { await call(path, method, body); } catch (e) { setError((e as Error).message); } // Do it. If the server refuses, show its reason.
    await refresh(); // Show the result at once instead of waiting a second.
  }, [refresh]);

  const [page, id = ""] = hash.split("/"); // "payments/abc" becomes page = payments and id = abc.
  const ready = live && options, story = !(page in PAGES) || page === "home"; // The scroll story is the front page.
  useEffect(() => { if (hall && live) hall.update(live); }, [hall, live]); // New numbers: let the buildings and signs show them.
  useEffect(() => { // The page changed.
    hall?.show(page === "payments" && id ? "story" : page in PAGES ? page : "home", id); // Move the camera to the right place in the town.
    hall?.movie(page === "live"); // On Live the camera wanders by itself.
    setReel(null); // Forget the old replay.
    panel.current?.scrollTo(0, 0); // Start at the top of the panel.
    scrollTo(0, 0); // And at the top of the page.
  }, [hall, page, id, setReel]);
  useLayoutEffect(() => { // Tells the camera how much of the scene the panel covers.
    const measure = () => { // Layout effects run before the picture is shown, so nothing jumps.
      const wide = matchMedia("(min-width: 60rem)").matches; // On a wide screen the panel stands beside the scene. rem = the size of normal text.
      hall?.panel(wide && !story && open && ready ? panel.current?.offsetWidth ?? 0 : 0); // The width in pixels, or 0 when nothing is covered.
    };
    measure(); // Measure now,
    addEventListener("resize", measure); // and again when the window changes.
    return () => removeEventListener("resize", measure); // Clean-up.
  }, [hall, open, story, ready]);

  const steps = ready ? makeTour({ live, options, run }) : [], step = tour && steps[tour.step]; // The tour steps, and the one we are in.
  const shared = ready && { live, options, run, hall, sync }; // What every screen gets.
  const names = live ? [...new Set(live.faults.map((f) => f.gateway))] : [], // Gateways that are broken now. A Set removes doubles.
    kinds = live ? [...new Set(live.faults.map((f) => f.kind))] : []; // And in which ways.
  const begin = () => { // Starts the tour.
    setTour({ step: 0, done: false }); // At the first step.
    location.hash = "guide"; // Next to the Guide.
  };
  const link = ([key, name]: [string, string]) => <a // One menu entry.
    key={key} // For React's bookkeeping.
    href={`#${key}`} // A link inside this page.
    // Tells screen readers which page is open.
    aria-current={page === key ? "page" : undefined}>
    <Icon name={key} />
    {name}
  </a>;

  return (
    // The class names switch the layout in style.css.
    <div className={story ? "shell telling" : open ? "shell" : "shell wide"}>
      {/* The 3D picture is drawn in here. */}
      <div className="stage" ref={host} />
      {/* The logo. A click goes back to the start. */}
      <a className="brand" href="#home" aria-label="Paisa-X, start">
        {/* One line that splits into three: one payment, many roads. */}
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path d="M3 16h7c7 0 6-9 13-9h6M10 16c7 0 6 9 13 9h6M10 16h19" />
        </svg>
        {/* Never let a visitor think that the public page is the real system. */}
        <span>Paisa-X{IN_BROWSER && <small>Simulation in your browser</small>}</span>
      </a>
      {/* The scroll story has the whole screen. */}
      {story && <Tale hall={hall} begin={begin} />}
      {/* Still waiting for the first answer. */}
      {!story && !shared && <main className="loading">
        <h1>Paisa-X Control Room</h1>
        {/* role="status" lets screen readers read a change out loud. */}
        <p role="status">
          {offline // Say what is wrong and how to fix it.
            ? "Cannot reach the server. Is `uv run paisa up` still running?"
            : either("Connecting to the running system", "Opening")}
        </p>
      </main>}
      {/* The control room: everything below lies over the scene. */}
      {!story && shared && <>
        <div className="over">
          {/* Messages at the top. */}
          <div className="status" aria-live="polite">
            {/* Something is broken now. */}
            {names.length > 0 && <p className="alarm">
              <a href="#break">
                {names.length > 1 // One name, or how many.
                  ? `${names.length} gateways`
                  : names[0]}: {kinds.length > 1
                    ? `${kinds.length} failures`
                    : options.faults[kinds[0]]?.name.toLowerCase() ?? kinds[0]}
              </a>
              {/* Ends all failures at once. */}
              <button onClick={() => run("faults", "DELETE")}>Repair all</button>
            </p>}
            {/* After dragging, the camera stays where the person left it. */}
            {free && <button className="main" onClick={() => hall?.release()}>Give the camera back</button>}
          </div>
          {/* The box of the guided tour. */}
          {step && <section className="tour" aria-label="Guided tour" aria-live="polite">
            <p>Step {tour.step + 1} of {steps.length}</p>
            {/* What this step is about. */}
            <h2>{step.name}</h2>
            {/* Before the button: why. After it: what to look for. */}
            <p>{tour.done ? step.see : step.why}</p>
            <div>
              {tour.done // Was the button of this step pressed?
                ? tour.step + 1 < steps.length ? <button // Is there another step?
                  className="main"
                  onClick={() => setTour({ step: tour.step + 1, done: false })}>Next step</button> : <button
                    className="main"
                    onClick={() => {
                  setTour(null); // The last one closes the tour,
                  location.hash = "guide"; // and goes back to the Guide.
                }}>Finish</button>
                : <button className="main" onClick={async () => { // Not yet: show the button that does the real thing.
                  await step.act(); // Wait until it is done.
                  setTour({ ...tour, done: true }); // Then show what to look for.
                }}>{step.button}</button>}
              {/* Leave at any time. */}
              <button onClick={() => setTour(null)}>End tour</button>
            </div>
          </section>}
          {/* What the camera is looking at. */}
          {say && <p className="say">
            <b>{say.title}</b>
            <span>{say.text}</span>
            {/* A way to read more about this payment. */}
            {page !== "payments" && <a href={`#payments/${say.id}`}>Open its story</a>}
          </p>}
        </div>
        {/* The panel. inert = a hidden panel cannot be reached with the Tab key. */}
        <main className="dock" ref={panel} inert={!open} tabIndex={-1}>
          {offline && <p // Old numbers must never look like new ones.
            className="alert"
            role="alert">Lost contact with the server. The numbers below are old. Trying again.</p>}
          {/* The reason why the last button failed. */}
          {error && <p className="alert" role="alert">
            {error} <button onClick={() => setError("")}>Dismiss</button>
          </p>}
          {/* A new key makes React build the screen again, so it starts clean. */}
          <div className="page" key={page + (page === "payments" ? id : "")}>
            {page === "pay" ? <PayPage key={id} test={id || undefined} {...shared} /> // One screen for each page name.
              : page === "payments" ? (id ? <StoryPage key={id} id={id} reel={reel} {...shared} /> : <PaymentsPage />)
              : page === "break" ? <BreakPage aim={id} {...shared} />
              : page === "money" ? <MoneyPage {...shared} />
              : page === "experiments" ? <ExperimentsPage {...shared} />
              : page === "live" ? <LivePage {...shared} />
              // Anything else: the Guide.
              : <GuidePage start={begin} />}
          </div>
        </main>
        <button // The small handle at the edge of the panel.
          className="toggle"
          onClick={() => setOpen(!open)} // Open becomes closed, and the other way round.
          aria-expanded={open} // For screen readers.
          aria-label={open ? "Hide the panel" : "Show the panel"} // The icon alone says nothing, so give it words.
          title={open ? "Hide the panel" : "Show the panel"}>
          <Icon name="side" />
        </button>
        {/* The menu. */}
        <nav aria-label="Pages">
          {/* The four main pages. */}
          {Object.entries(MENU).map(link)}
          {/* popoverTarget is built into the browser: it opens the box below. */}
          <button popoverTarget="more" className={page in MORE ? "here" : ""}><Icon name="more" />More</button>
          {/* Closes after a choice. */}
          <div id="more" popover="auto" onClick={(e) => e.currentTarget.hidePopover()}>
            {/* The other pages. */}
            {Object.entries(MORE).map(link)}
          </div>
        </nav>
      </>}
    </div>
  );
}

// Start: find the empty box in index.html and fill it. StrictMode finds mistakes while we develop.
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
