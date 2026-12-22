// WHAT: the user guide, and the first page a visitor sees.
// WHY: a recruiter has five minutes and has never seen the project. Each tour button does the real thing.
// SAFE TO CHANGE: all texts. Keep them true: every claim here can be checked on another screen.
import type { Live, Options } from "./api";
import { Head } from "./parts";

const CODE = "https://github.com/AlanChrist-A/Paisa-X/blob/main/";

const SCREENS = [["live", "Live", "Where are payments going right now?"], ["pay", "Make a payment", "What happens when I pay, or click Pay twice?"], ["payments", "Payments", "What happened to this one payment, step by step?"], ["break", "Break things", "What if a gateway fails in a nasty way?"], ["money", "Money check", "Is any money wrong?"], ["experiments", "Experiments", "Does smart routing help, and how much traffic can it take?"]];
const WORDS = [
  ["Gateway", "A company that takes the money from the customer's bank. Here there are five, all simulated."],
  ["Router", "The part that picks a gateway for each payment, based on which ones worked recently."],
  ["Circuit breaker", "A switch that stops sending payments to a failing gateway. It lets one test payment through every 15 seconds to see if the gateway is back."],
  ["Idempotency key", "A unique ID the shop sends with each payment. The same key can never create a second payment."],
  ["Webhook", "A signed message from a gateway that says how a payment ended. It can be late, repeated or lost."],
  ["Recovery worker", "A program that looks for payments with an unknown result, asks the gateway, and returns extra charges."],
];
const FILES = [
  ["How does one payment run from start to end?", "src/paisa/services/payments.py"],
  ["What happens after a timeout?", "src/paisa/workers/recovery.py"],
  ["How are double charges found and returned?", "src/paisa/services/settlement.py"],
  ["How do events reach Kafka without getting lost?", "src/paisa/workers/relay.py"],
  ["How is the money checked?", "src/paisa/pipeline/audit.py"],
  ["How is the whole system put together?", "docs/ARCHITECTURE.md"],
];

export function GuidePage({ live, options, run }: { live: Live; options: Options; run: (path: string, method?: string, body?: unknown) => Promise<void> }) {
  const names = Object.keys(options.gateways);
  const busiest = names.reduce((a, b) => (live.gateways[b].minute > live.gateways[a].minute ? b : a)); // The best one to break in a demo.
  const go = (page: string) => { location.hash = page; };
  const fault = (kind: string, gateway: string, seconds: number) => run("faults", "POST", { kind, gateway, seconds, value: options.faults[kind].value });

  const TOUR: { name: string; button: string; act: () => void | Promise<void>; see: string; why: string }[] = [
    { name: "Send traffic", button: "Start 3 payments per second", act: async () => { await run("traffic", "POST", { per_second: 3 }); go("live"); },
      see: "Lines run from the router to the gateways. A thicker line carries more payments. Give it a minute to fill.", why: "The customers are simulated. The API, the database, Kafka and Redis behind the screen are real and running." },
    { name: "Break the busiest gateway", button: `Break ${busiest} for 60 seconds`, act: async () => { await fault("outage", busiest, 60); go("live"); },
      see: `In about 20 seconds the line to ${busiest} turns red and shrinks, and the other lines get thicker.`, why: "The router notices failures by itself. Nobody has to switch anything." },
    { name: "Click Pay twice", button: "Open the double-click test", act: () => go("pay/double"),
      see: "Press Pay. Three requests are sent and one payment exists.", why: "Impatient customers and bad networks repeat requests. That must not cost them money." },
    { name: "Lose the gateway's reply", button: "Lose all replies and open the form", act: async () => { for (const g of names) for (const k of ["timeout_after_charge", "webhook_lost"]) await fault(k, g, 120); go("pay/once"); },
      see: "Pay and open the payment. It says the result is unknown, although the money was taken. A few seconds later it changes to Paid.", why: "This is the dangerous case. Trying another gateway here would charge the customer twice." },
    { name: "Catch a gateway's mistake", button: "Repair all and open the form", act: async () => { await run("faults", "DELETE"); go("pay/once"); },
      see: "Pay, open the payment and decline it. Then press “Charge the customer anyway”. The charge is found and returned.", why: "Paisa-X cannot stop a gateway's own bug. It can notice the charge and give the money back." },
    { name: "Check the money", button: "Open the money check", act: () => go("money"),
      see: "Every payment is compared with the simulator's own record of the money. The difference should be ₹0.00.", why: "This is the proof that the failures above did not leave a wrong charge." },
  ];

  return (
    <>
      <Head title="Break a payment system and see if the money stays right">Paisa-X sends each payment to one of five gateways. Gateways fail, and sometimes they take the money without saying so. Here you can cause those failures yourself and watch what the system does.</Head>

      <h2>A five-minute tour</h2>
      <p className="lead">Go from top to bottom. Each button does the real thing and opens the right screen. Come back here for the next step.</p>
      <ol className="tour">{TOUR.map((t, i) => (
        <li key={t.name}>
          <div><h3>{t.name}</h3><button className={i ? "" : "main"} onClick={t.act}>{t.button}</button></div>
          <dl><div><dt>What you will see</dt><dd>{t.see}</dd></div><div><dt>Why it matters</dt><dd>{t.why}</dd></div></dl>
        </li>
      ))}</ol>

      <h2>What is real and what is not</h2>
      <div className="halves">
        <div><h3>Real</h3><p>The payment API, the Postgres database, Kafka, Redis, the router and the workers. They run on this computer, and every number on the Live screen comes from them.</p></div>
        <div><h3>Simulated</h3><p>The gateways, banks, customers and money. No real payment is made, so never type a real card or bank number. The Experiments screen shows saved results, not live ones.</p></div>
      </div>

      <h2>Which screen answers which question</h2>
      <ul className="lines">{SCREENS.map(([key, name, question]) => <li key={key}><a href={`#${key}`}>{name}</a><span>{question}</span></li>)}</ul>

      <h2>Words used here</h2>
      <dl className="words">{WORDS.map(([word, meaning]) => <div key={word}><dt>{word}</dt><dd>{meaning}</dd></div>)}</dl>

      <h2>Read the code</h2>
      <ul className="lines">{FILES.map(([question, file]) => <li key={file}><a href={CODE + file} target="_blank" rel="noreferrer">{file.split("/").pop()}</a><span>{question}</span></li>)}</ul>

      <h2>If something looks wrong</h2>
      <dl className="words">
        <div><dt>Payments keep failing</dt><dd>A failure may still be active. Press Repair all in the menu.</dd></div>
        <div><dt>Traffic stopped</dt><dd>It switches itself off after 15 minutes. Choose a speed again.</dd></div>
        <div><dt>Kafka is slow to start</dt><dd>It can need more than a minute on a busy laptop. Payments continue, and the waiting events are sent afterwards.</dd></div>
        <div><dt>The page lost contact</dt><dd>Run <code>uv run paisa status</code> in the project folder. If programs are missing, run <code>uv run paisa down</code>, then <code>uv run paisa up</code>.</dd></div>
      </dl>
    </>
  );
}
