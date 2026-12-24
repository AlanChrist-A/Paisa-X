// WHAT: the front page: a story you scroll. It follows one example payment through a lost reply, up to the money check.
// HOW: each chapter is a tall block of the page. The scroll position goes to the 3D scene, which moves the card and the camera.
// SAFE TO CHANGE: the texts. The camera of each chapter is in TALE in hall/world.ts, in the same order.
import { useEffect, useRef, useState } from "react";
import type { World } from "./hall/world";

const CHAPTERS: [string, string][] = [
  ["Break a payment system and see if the money stays right", "Paisa-X sends each payment to one of five gateways. Gateways fail, and sometimes they take the money without saying so. Scroll down to follow one payment of ₹499 through exactly that."],
  ["First, it is written down", "The payment and its unique ID are saved in Postgres before any gateway is called. If the customer clicks Pay twice, the second click finds the same ID, and no second payment is made."],
  ["The router picks a gateway", "It looks at which gateways worked best recently. Today that is bravo. A gateway that keeps failing gets no payments until it recovers."],
  ["Then the reply gets lost", "Bravo took the ₹499, but its answer never arrived. The card turns pink: nobody knows if the money moved. Trying a second gateway now could charge the customer twice."],
  ["Paisa-X asks before it acts", "The payment stays open and no other gateway is called. The recovery worker, shown as a drone, asks bravo what really happened."],
  ["Paid, exactly once", "Bravo confirms the charge, and the payment moves on to the vault. The customer paid ₹499 one time, although the reply was lost."],
  ["Then every rupee is checked", "The money check adds up our records and compares them with the money the gateways really hold. The scale has to rest level, with ₹0.00 difference."],
  ["Your turn to break it", "Switch a gateway off, lose its replies, or click Pay twice. Then check the money yourself."],
];

export function Tale({ hall, begin }: { hall: World | null; begin: () => void }) {
  const root = useRef<HTMLElement>(null);
  const [now, setNow] = useState(0); // The open chapter.
  useEffect(() => {
    const read = () => { // Where are we? 2.5 is the middle of chapter 2.
      const parts = [...root.current!.children] as HTMLElement[], middle = scrollY + innerHeight / 2;
      const i = Math.max(0, parts.findLastIndex((p) => p.offsetTop <= middle)), at = Math.min(i + 0.999, i + (middle - parts[i].offsetTop) / parts[i].offsetHeight);
      hall?.tell(at);
      setNow(i);
      document.documentElement.style.setProperty("--at", String(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight))); // For the line at the edge.
    };
    read();
    addEventListener("scroll", read, { passive: true });
    addEventListener("resize", read);
    return () => { removeEventListener("scroll", read); removeEventListener("resize", read); hall?.tell(null); };
  }, [hall]);
  return <>
    <div className={now === 0 || now === CHAPTERS.length - 1 ? "veil on" : "veil"} />
    <i className="along" />
    <main className="tale" ref={root}>
      {CHAPTERS.map(([title, text], i) => (
        <section key={title}>
          <article className={i === now ? "on" : ""}>
            {i ? <h2>{title}</h2> : <h1>{title}</h1>}
            <p>{text}</p>
            {i === 0 && <p className="acts"><a className="button main" href="#live">Skip to the control room</a></p>}
            {i === CHAPTERS.length - 1 && <>
              <p className="acts"><a className="button main" href="#break">Break a gateway</a><a className="button" href="#pay">Make a payment</a><button onClick={begin}>Take the guided tour</button></p>
              <small>The payment in this story is an example. In the control room, every card follows its own payment.</small>
            </>}
          </article>
        </section>
      ))}
    </main>
  </>;
}
