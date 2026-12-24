// WHAT: the front page: "In this town", a short film that you scroll, or play with sound.
// HOW: the film has one clock, in seconds. Scrolling moves it, or the sound does. The 3D scene (hall/film.ts) and the words follow that clock.
// SAFE TO CHANGE: the texts in CHAPTERS. What the voice says is in demo/story/voice.py, because a new sentence also needs a new recording.
import { useEffect, useRef, useState } from "react";
import { clamp } from "./hall/kit";
import type { World } from "./hall/world";
import { Icon } from "./parts";
import story from "./story.json";
import sound from "./story.mp3";

const CHAPTERS: [string, string][] = [ // For each chapter: its title, and what the real system does there.
  ["Every payment gets a reply, except this one", ""],
  ["Written down first", "Postgres saves the payment and its unique key before any gateway is called. A second click finds the same key, so no second payment is made."],
  ["The router picks a gateway", "The router compares how many payments each gateway accepted recently. One that keeps failing gets nothing until it recovers."],
  ["The reply gets lost", "The gateway charged the customer, but its answer never arrived. Paisa-X marks the payment as unknown."],
  ["What a careless system does", "Trying a second gateway now could charge the customer twice. Paisa-X never retries while the result is unknown."],
  ["Ask before acting", "A recovery worker asks the gateway what happened to this payment. Until it knows, nothing else is sent."],
  ["Paid once", "The gateway confirms the charge, and the payment is marked as paid. The customer paid ₹499 one time."],
  ["Every rupee is counted", "The money check compares our records with the money the gateways really hold."],
  ["Your turn", ""],
];
const LINES = story.chapters.flatMap((c, chapter) => c.lines.map((l) => ({ ...l, chapter }))), PACE = 0.2; // PACE = screens to scroll for one second of film.
const HUSS = "Huss,"; // The breaths are a sound, so screen readers skip them.
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Tale({ hall, begin }: { hall: World | null; begin: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [now, setNow] = useState({ line: 0, word: 0 }); // What is being said.
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false); // The sound did not load.

  useEffect(() => {
    const deep = () => Math.max(1, document.documentElement.scrollHeight - innerHeight), wanted = () => clamp(scrollY / deep()) * story.length;
    let t = wanted(), speed = 0, last = performance.now(), put = -1, frame = 0; // put = where we scrolled to ourselves.
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      const dt = clamp((time - last) / 1000, 0, 0.1), a = audio.current!;
      last = time;
      if (!a.paused) { // The sound leads, and the page scrolls along.
        if (put >= 0 && Math.abs(scrollY - put) > 4) { a.pause(); put = -1; return; } // The person scrolled: they lead now.
        t += dt; t += (a.currentTime - t) * (Math.abs(a.currentTime - t) > 0.4 ? 1 : 0.1); // Some browsers report the time in steps.
        speed = 1;
        scrollTo({ top: (t / story.length) * deep(), behavior: "instant" });
        put = scrollY;
      } else { // The scroll position leads. A wheel jumps in steps, so the film follows like something heavy: soft start, soft stop.
        put = -1;
        const w = 2 / 0.38, x = w * dt, k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), goal = wanted(), gap = t - goal, turn = (speed + w * gap) * dt;
        speed = (speed - w * turn) * k; t = goal + (gap + turn) * k;
        if (Math.abs(t - goal) < 0.002) t = goal;
      }
      t = clamp(t, 0, story.length);
      const line = Math.max(0, LINES.findLastIndex((l) => l.start <= t)), word = Math.max(0, LINES[line].words.findLastIndex(([, from]) => (from as number) <= t));
      hall?.tell(still ? LINES[line].end : t); // Less motion: one picture per sentence.
      setNow((old) => (old.line === line && old.word === word ? old : { line, word }));
      document.documentElement.style.setProperty("--at", String(t / story.length)); // For the line at the edge.
    };
    frame = requestAnimationFrame(tick);
    const hide = () => { if (document.hidden) audio.current?.pause(); };
    document.addEventListener("visibilitychange", hide);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("visibilitychange", hide); hall?.tell(null); };
  }, [hall]);

  const play = async () => {
    const a = audio.current!;
    if (!a.paused) return a.pause();
    const at = clamp(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)) * story.length;
    a.currentTime = at > story.length - 1.5 ? 0 : at; // At the end: from the start again.
    try { await a.play(); setFailed(false); } catch { setFailed(true); }
  };
  const line = LINES[now.line], [, note] = CHAPTERS[line.chapter], ended = now.line >= LINES.length - 2, opening = now.line < 3;
  const chapter = (i: number) => story.chapters[i].lines.map((l) => l.words.map(([w]) => w).join(" ")).filter((s) => !s.startsWith(HUSS)).join(" ");
  return <>
    <i className="along" />
    <audio ref={audio} src={sound} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)} />
    <div className="remote">
      {failed && <span role="status">The sound did not load. Scrolling still works.</span>}
      <button className="main" onClick={play}><Icon name={playing ? "pause" : "play"} />{playing ? "Pause" : opening ? "Play with sound" : "Keep playing"}</button>
      <a className="button" href="#live">Control room</a>
    </div>
    <main className="tale" style={{ height: `${story.length * PACE * 100 + 100}svh` }}>
      <header className={opening ? "talk on" : "talk"} inert={!opening}>
        <h1>In this town, every payment gets a reply. Except mine.</h1>
        <p>Paisa-X is a payment system you can break. Scroll, or press play, and follow ₹499 through a lost reply.</p>
      </header>
      {CHAPTERS.slice(1, -1).map(([title, text], i) => <section className="hidden" key={title}><h2>{title}</h2><p>{chapter(i + 1)}</p><p>{text}</p></section>)}
      {!opening && !ended && <div className="caption" aria-hidden="true">
        <p key={now.line} className={line.words[0][0] === HUSS ? "huss" : ""}>{line.words.map(([w], i) => <span key={i} className={i === now.word ? "said" : i > now.word ? "later" : ""}>{w} </span>)}</p>
        {note && <small key={note}>{note}</small>}
      </div>}
      <footer className={ended ? "talk on" : "talk"} inert={!ended}>
        <h2>In this town, the money still adds up.</h2>
        <p>Do not take our word for it. Break something, then check the money yourself.</p>
        <p className="acts"><a className="button main" href="#break">Break a gateway</a><a className="button" href="#pay">Make a payment</a><button onClick={begin}>Take the guided tour</button></p>
        <small>The payment in this story is an example. In the control room, every card follows its own payment.</small>
      </footer>
    </main>
  </>;
}
