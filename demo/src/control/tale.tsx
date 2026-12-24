// WHAT: the front page: "In this town", a short film that you scroll, or play with sound.
// HOW: the film has one clock, in seconds. Scrolling moves it, or the sound does. The 3D scene (hall/film.ts) and the words follow that clock.
// SAFE TO CHANGE: the texts in CHAPTERS. What the voice says is in demo/story/voice.py, because a new sentence also needs a new recording.
import { useEffect, useRef, useState } from "react"; // React's tools for memory, work after drawing, and boxes that survive redraws.
import { clamp } from "./hall/kit"; // clamp keeps a number between two limits.
import type { World } from "./hall/world"; // Only the shape of the 3D town, not its code.
import { Icon } from "./parts"; // Small drawings.
import story from "./story.json"; // Every sentence with the second it starts, and every word too.
import sound from "./story.mp3"; // The recorded voice.

const CHAPTERS: [string, string][] = [ // For each chapter: its title, and what the real system does there.
  ["Every payment gets a reply, except this one", ""],
  [
    "Written down first",
    "Postgres saves the payment and its unique key before any gateway is called. A second click finds the same key, so no second payment is made."
  ],
  [
    "The router picks a gateway",
    "The router compares how many payments each gateway accepted recently. One that keeps failing gets nothing until it recovers."
  ],
  [
    "The reply gets lost",
    "The gateway charged the customer, but its answer never arrived. Paisa-X marks the payment as unknown."
  ],
  [
    "What a careless system does",
    "Trying a second gateway now could charge the customer twice. Paisa-X never retries while the result is unknown."
  ],
  [
    "Ask before acting",
    "A recovery worker asks the gateway what happened to this payment. Until it knows, nothing else is sent."
  ],
  [
    "Paid once",
    "The gateway confirms the charge, and the payment is marked as paid. The customer paid ₹499 one time."
  ],
  ["Every rupee is counted", "The money check compares our records with the money the gateways really hold."],
  ["Your turn", ""],
];
// PACE = screens to scroll for one second of film.
// All sentences in one list. Each one remembers its chapter.
const LINES = story.chapters.flatMap((c, chapter) => c.lines.map((l) => ({ ...l, chapter }))),
  PACE = 0.2;
const HUSS = "Huss,"; // The breaths are a sound, so screen readers skip them.
const still = matchMedia("(prefers-reduced-motion: reduce)").matches; // Did the person ask their computer for less motion?

export function Tale({ hall, begin }: { hall: World | null; begin: () => void }) { // hall = the 3D town, begin = starts the guided tour.
  const audio = useRef<HTMLAudioElement>(null); // The hidden sound player.
  const [now, setNow] = useState({ line: 0, word: 0 }); // What is being said.
  const [playing, setPlaying] = useState(false); // The sound is running.
  const [failed, setFailed] = useState(false); // The sound did not load.

  useEffect(() => { // Starts the film's clock once the town exists.
    const deep = () => Math.max(1, document.documentElement.scrollHeight - innerHeight), // How far the page can be scrolled, in pixels.
      wanted = () => clamp(scrollY / deep()) * story.length; // The film second that belongs to the scroll position.
    // t = the film's clock in seconds.
    let t = wanted(), speed = 0, last = performance.now(), put = -1, frame = 0; // put = where we scrolled to ourselves.
    const tick = (time: number) => { // Runs before each new picture, about 60 times a second.
      frame = requestAnimationFrame(tick); // Ask for the next one.
      const dt = clamp((time - last) / 1000, 0, 0.1), a = audio.current!; // Seconds since the last picture. At most 0.1, so a pause makes no jump.
      last = time; // Remember the time.
      if (!a.paused) { // The sound leads, and the page scrolls along.
        // The person scrolled: they lead now.
        if (put >= 0 && Math.abs(scrollY - put) > 4) {
          a.pause(); // Stop the sound,
          put = -1; // and forget our own position.
          return;
        }
        // Some browsers report the time in steps.
        t += dt; // Move on by the time that passed.
        t += (a.currentTime - t) * (Math.abs(a.currentTime - t) > 0.4 ? 1 : 0.1); // Then lean towards the sound's own clock. Far away: jump there.
        speed = 1; // The film runs at normal speed now.
        scrollTo({ top: (t / story.length) * deep(), behavior: "instant" }); // Move the page to match.
        put = scrollY; // Remember where we put it.
      } else { // The scroll position leads. A wheel jumps in steps, so the film follows like something heavy: soft start, soft stop.
        put = -1;
        const w = 2 / 0.38, // A spring without swinging, called a critically damped spring. 0.38 = how lazy it is.
          x = w * dt,
          k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), // A quick formula for how much of the gap is still left after this step.
          goal = wanted(), // Where the film should be,
          gap = t - goal, // how far away it is,
          turn = (speed + w * gap) * dt; // and how much it wants to turn.
        speed = (speed - w * turn) * k; // The new speed.
        t = goal + (gap + turn) * k; // The new place, a little closer.
        if (Math.abs(t - goal) < 0.002) t = goal; // Close enough: stop.
      }
      t = clamp(t, 0, story.length); // Never before the start or after the end.
      const line = Math.max(0, LINES.findLastIndex((l) => l.start <= t)), // The last sentence that has begun.
        word = Math.max(0, LINES[line].words.findLastIndex(([, from]) => (from as number) <= t)); // The last word that has begun.
      hall?.tell(still ? LINES[line].end : t); // Less motion: one picture per sentence.
      // Tell React only when the word changes. 60 updates a second would be slow.
      setNow((old) => (old.line === line && old.word === word ? old : { line, word }));
      document.documentElement.style.setProperty("--at", String(t / story.length)); // For the line at the edge.
    };
    frame = requestAnimationFrame(tick); // Start the clock.
    const hide = () => { if (document.hidden) audio.current?.pause(); }; // No sound from a hidden tab.
    document.addEventListener("visibilitychange", hide); // The browser reports when the tab is hidden or shown.
    return () => { // Clean-up when the page goes away.
      cancelAnimationFrame(frame); // Stop the clock.
      document.removeEventListener("visibilitychange", hide); // Stop listening.
      hall?.tell(null); // Give the town back to the control room.
    };
  }, [hall]);

  const play = async () => { // The big button.
    const a = audio.current!;
    if (!a.paused) return a.pause(); // It runs already, so stop it.
    // Start where the person has scrolled to.
    const at = clamp(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)) * story.length;
    a.currentTime = at > story.length - 1.5 ? 0 : at; // At the end: from the start again.
    try { // The browser may refuse to play.
      await a.play(); // Start the sound.
      setFailed(false); // It works, so remove an old message.
    } catch { setFailed(true); }
  };
  const line = LINES[now.line], // The sentence now.
    [, note] = CHAPTERS[line.chapter], // The note below it.
    ended = now.line >= LINES.length - 2, // The last two sentences: show the end.
    opening = now.line < 3; // The first three: show the title.
  const chapter = (i: number) => // A whole chapter as plain text, for screen readers.
    story.chapters[i].lines.map((l) => l.words.map(([w]) => w).join(" ")).filter((s) => !s.startsWith(HUSS))
    .join(" ");
  return <>
    {/* The thin line at the edge that shows how far you are. */}
    <i className="along" />
    <audio // It has no buttons of its own. Ours are below.
      ref={audio}
      src={sound}
      preload="none" // Load it only when somebody presses play.
      onPlay={() => setPlaying(true)} // Keep the button's words in step with the sound.
      onPause={() => setPlaying(false)}
      onError={() => setFailed(true)} />
    {/* The two buttons that stay on the screen. */}
    <div className="remote">
      {failed && <span role="status">The sound did not load. Scrolling still works.</span>}
      <button className="main" onClick={play}>
        <Icon name={playing ? "pause" : "play"} />
        {/* Three texts for three situations. */}
        {playing ? "Pause" : opening ? "Play with sound" : "Keep playing"}
      </button>
      <a className="button" href="#live">Control room</a>
    </div>
    {/* A very tall page. Its height gives the film its scroll length. svh = the height of the screen. */}
    <main className="tale" style={{ height: `${story.length * PACE * 100 + 100}svh` }}>
      {/* The opening words. */}
      <header className={opening ? "talk on" : "talk"} inert={!opening}>
        <h1>In this town, every payment gets a reply. Except mine.</h1>
        <p>Paisa-X is a payment system you can break. Scroll, or press play, and follow ₹499 through a lost reply.</p>
      </header>
      {/* The full story as hidden text, for screen readers and search engines. */}
      {CHAPTERS.slice(1, -1).map(([title, text], i) => <section className="hidden" key={title}>
        <h2>{title}</h2>
        <p>{chapter(i + 1)}</p>
        <p>{text}</p>
      </section>)}
      {/* The big words. Hidden from screen readers, which get the text above. */}
      {!opening && !ended && <div className="caption" aria-hidden="true">
        {/* A new key restarts the small animation of each sentence. */}
        <p key={now.line} className={line.words[0][0] === HUSS ? "huss" : ""}>
          {/* Words are marked as said, or still to come. */}
          {line.words.map(([w], i) => <span key={i} className={i === now.word ? "said" : i > now.word ? "later" : ""}>
            {w} </span>)}
        </p>
        {/* What the real system does here. */}
        {note && <small key={note}>{note}</small>}
      </div>}
      {/* The end: three ways to go on. */}
      <footer className={ended ? "talk on" : "talk"} inert={!ended}>
        <h2>In this town, the money still adds up.</h2>
        <p>Do not take our word for it. Break something, then check the money yourself.</p>
        <p className="acts">
          <a className="button main" href="#break">Break a gateway</a>
          <a className="button" href="#pay">Make a payment</a>
          <button onClick={begin}>Take the guided tour</button>
        </p>
        <small>The payment in this story is an example. In the control room, every card follows its own payment.</small>
      </footer>
    </main>
  </>;
}
