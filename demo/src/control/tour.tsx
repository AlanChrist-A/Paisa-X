// WHAT: the guided tour: six steps that you scroll through, over the full town. Each button does the real thing, right there.
// HOW: the page is as many screens tall as there are steps. The scroll position picks the step, and the camera flies to its place.
// SAFE TO CHANGE: the texts in `steps`. Keep them true: the town shows what really happens.
import { useEffect, useRef, useState } from "react"; // React's tools for memory, work after drawing, and values that survive redraws.
import { call, either, rupees, type Answer, type Money } from "./api"; // The helper that talks to the server, and the shapes of its answers.
import { Tag } from "./parts"; // The small label with a payment's state.
import { Ask, useStory, type Shared } from "./screens"; // The questions to you as the customer, and the shape of what every screen gets.

type Done = { text: string; id?: string; you?: boolean }; // What a step shows after its button: what to look for, the payment it made, and whether you play the customer.
type Step = { place: string; name: string; why: string; button: string; act: () => Promise<Done> }; // place = where the camera goes, act = what the button does.

const still = matchMedia("(prefers-reduced-motion: reduce)").matches; // Did the person ask their computer for less motion?

function Yours({ id, you, run, sync }: Done & { id: string } & Pick<Shared, "run" | "sync">) { // Your payment: its state, and the question for you.
  const { data, act } = useStory(id, run, sync); // The payment, refreshed, and the action for the buttons.
  return data && <div className="yours"><p>Your payment: <Tag state={data.payment.state} /></p>{you && <Ask data={data} act={act} />}</div>; // Nothing until the first answer.
}

export function Tour({ live, options, run, hall, sync, error }: Shared & { error: string }) { // error = why the last action failed.
  const [at, setAt] = useState(0); // Which step is on the screen.
  const [done, setDone] = useState<Record<number, Done>>({}); // The results, by step number.
  const [busy, setBusy] = useState(false); // An action is running.
  const [failed, setFailed] = useState(""); // Why a payment or the money check failed.
  const jumped = useRef(false); // True after the Next button, so the keyboard focus moves along.
  const box = useRef<HTMLElement>(null); // The step on the screen.

  const names = Object.keys(options.gateways); // The five gateways.
  // reduce walks through the list and keeps the winner.
  const busiest = names.reduce((a, b) => (live.gateways[b].minute > live.gateways[a].minute ? b : a)); // The best one to break.
  const nice = busiest[0].toUpperCase() + busiest.slice(1); // alpha becomes Alpha.
  const fault = (kind: string, gateway: string, seconds: number) => // Switches one failure on, for some seconds.
    run("faults", "POST", { kind, gateway, seconds, value: options.faults[kind].value }); // The strength comes from the server's own default.
  const pay = async (test: string, hold: boolean) => { // Makes one payment of ₹499. hold = you play the customer.
    const r = await call<{ payment_id: string; answers: Answer[] }>("pay", "POST", {
      amount_paise: 49900, method: "UPI", bank: options.banks[0], network: null, test, hold // Money always travels in paise.
    });
    hall?.follow(r.payment_id); // The camera goes with it.
    hall?.copies(r.answers.length - 1); // Repeated requests bounce off the database.
    sync(); // Move the card now instead of waiting a second.
    return r; // For the text of the step.
  };

  const steps: Step[] = [ // The steps, in order.
    {
      place: "live", name: "Let customers in", button: "Start 3 payments a second",
      why: either(
        "The customers are simulated. The API, the database, Kafka and Redis behind this town are real and running.",
        "Everything here is simulated in your browser, with the rules of the real system."
      ),
      act: async () => {
        await run("traffic", "POST", { per_second: 3 }); // Three simulated customers per second.
        return { text: "Each card is one payment. Brown is moving, yellow waits for the customer, green is paid, red has failed." };
      }
    },
    {
      place: "break", name: "Break the busiest bank", button: `Break ${nice} for a minute`,
      why: "The router should notice by itself. Nobody has to flip a switch.",
      act: async () => {
        if (!live.rate) await run("traffic", "POST", { per_second: 3 }); // Without payments there is nothing to notice.
        await fault("outage", busiest, 60); // The gateway stops answering.
        return { text: `${nice} is down. In about 20 seconds its barrier closes, and the cards take the other roads.` };
      }
    },
    {
      place: "pay", name: "Click Pay twice", button: "Pay ₹499, twice",
      why: "Impatient customers and bad networks repeat requests. That must not cost them money.",
      act: async () => {
        const r = await pay("double", false); // Two clicks at once, and one more later.
        return { id: r.payment_id, text: `${r.answers.length} requests arrived with the same key. One became a payment, and the others bounced off the database.` };
      }
    },
    {
      place: "pay", name: "Lose the bank's reply", button: "Pay, and lose the reply",
      why: "This is the dangerous case. Trying another bank now could charge the customer twice.",
      act: async () => {
        // Two failures together, on every gateway: the money is taken, and no message tells us.
        for (const g of names) for (const k of ["timeout_after_charge", "webhook_lost"]) await fault(k, g, 120);
        const r = await pay("once", false); // One normal payment. The simulated customer answers.
        return { id: r.payment_id, text: "If the bank took the money, the card turns pink: nobody knows it yet. Then the drone flies up and asks the bank." };
      }
    },
    {
      place: "pay", name: "Catch a bank's mistake", button: "Repair everything and pay",
      why: "A bank can have a bug and charge a customer who said no. Paisa-X has to notice.",
      act: async () => {
        await run("faults", "DELETE"); // First put everything back in order.
        const r = await pay("once", true); // This time you are the customer.
        return { id: r.payment_id, you: true, text: "Decline it. Then let the bank charge you anyway, and watch the money come back." };
      }
    },
    {
      place: "money", name: "Check the money", button: "Weigh both sides",
      why: "Our records on one side, the money the banks really hold on the other.",
      act: async () => {
        hall?.weigh(true, null); // Coins pour.
        try {
          const m = await call<Money>("money-check", "POST"); // The server does the counting.
          hall?.weigh(false, [m.ours_paise, m.gateways_paise]); // The scale shows both sums.
          const wrong = Object.values(m.violations).reduce((a, b) => a + b, 0); // All broken rules together.
          return { text: `${rupees(m.gateways_paise - m.ours_paise)} difference in ${m.payments.toLocaleString("en-IN")} payments, and ${wrong || "no"} money errors.` };
        } catch (e) {
          hall?.weigh(false, null); // Stop the coins,
          throw e; // and let the page show the reason.
        }
      }
    }
  ];
  const count = steps.length; // How many there are.

  useEffect(() => { // Follows the scroll position.
    const follow = () => { // Runs while the page scrolls.
      const deep = Math.max(1, document.documentElement.scrollHeight - innerHeight), part = Math.min(1, Math.max(0, scrollY / deep)); // How far, from 0 to 1.
      document.documentElement.style.setProperty("--at", String(part)); // For the yellow line at the top.
      setAt(Math.round(part * (count - 1))); // The nearest step. React only redraws when it changes.
    };
    follow(); // Once now.
    addEventListener("scroll", follow, { passive: true }); // passive = we never stop the scrolling, so it stays smooth.
    return () => removeEventListener("scroll", follow); // Stop listening when the tour closes.
  }, [count]);

  const place = steps[at].place; // Where this step happens.
  useEffect(() => { // A new step: fly there.
    hall?.show(place, `step ${at}`); // The step in the name makes the camera let go of the last payment, even in the same place.
    setFailed(""); // Forget the old error.
    if (jumped.current) box.current?.focus({ preventScroll: true }); // People who use the keyboard continue in the new step.
    jumped.current = false; // Only once.
    return () => hall?.weigh(false, null); // Empty the scale when leaving.
  }, [hall, place, at]);

  const next = () => { // Scrolls to the next step.
    jumped.current = true; // Take the keyboard focus along.
    const deep = document.documentElement.scrollHeight - innerHeight; // The whole way.
    scrollTo({ top: ((at + 1) / (count - 1)) * deep, behavior: still ? "instant" : "smooth" }); // One step further.
  };
  const press = async (i: number) => { // The yellow button of a step.
    setBusy(true); // One action at a time.
    setFailed("");
    try {
      const result = await steps[i].act(); // Do it,
      setDone((old) => ({ ...old, [i]: result })); // and show what to look for.
    } catch (e) { setFailed((e as Error).message); }
    setBusy(false); // Ready again.
  };

  return <>
    {/* The thin line at the edge that shows how far you are. */}
    <i className="along" />
    {/* The way out, always in the same corner. */}
    <div className="remote"><a className="button" href="#live">Leave the tour</a></div>
    {/* One screen of height per step. The words themselves stay in place. */}
    <main className="tale" style={{ height: `${count * 100}svh` }}>
      <h1 className="hidden">Guided tour</h1>
      {steps.map((s, i) => { // Every step is here, but only one can be seen and reached.
        const result = done[i]; // Its result, if its button was pressed.
        return <section key={s.name} className={i === at ? "talk on" : "talk"} inert={i !== at} ref={i === at ? box : undefined} tabIndex={-1} aria-label={`Step ${i + 1} of ${count}: ${s.name}`}>
          <h2>{s.name}</h2>
          {/* Before the button: why it matters. After it: what to look for. */}
          <p aria-live="polite">{result?.text ?? s.why}</p>
          {result?.id && i === at && <Yours key={result.id} {...result} id={result.id} run={run} sync={sync} />}
          {i === at && (failed || error) && <p role="alert" className="oops">{failed || error}</p>}
          <div className="acts">
            {/* One yellow button at a time: first the action, then the way on. */}
            {!result && <button className="main" disabled={busy} onClick={() => press(i)}>{busy ? "Working" : s.button}</button>}
            {i < count - 1
              ? <button className={result ? "main" : ""} onClick={next}>{result ? `Next: ${steps[i + 1].name}` : "Skip"}</button>
              : result && <a className="button main" href="#live">Open the control room</a>}
            {result && <button disabled={busy} onClick={() => press(i)}>Do it again</button>}
          </div>
        </section>;
      })}
    </main>
  </>;
}
