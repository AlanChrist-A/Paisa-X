// WHAT: the user guide, and the first page a visitor sees.
// WHY: a recruiter has five minutes and has never seen the project. Each tour button does the real thing.
// SAFE TO CHANGE: all texts. Keep them true: every claim here can be checked on another screen.
import { either, IN_BROWSER, type Live, type Options } from "./api";
import { Fold, Head } from "./parts";
import type { Run } from "./screens";

const CODE = "https://github.com/AlanChrist-A/Paisa-X/blob/main/";

const SCREENS = [["live", "Live", "Where are payments going right now?"], ["pay", "Pay", "What happens when I pay, or click Pay twice?"], ["payments", "All payments", "What happened to this one payment, step by step?"], ["break", "Break", "What if a gateway fails in a nasty way?"], ["money", "Money", "Is any money wrong?"], ["experiments", "Experiments", "Does smart routing help, and how much traffic can it take?"]];
const KEY = [["move", "On its way"], ["wait", "Waiting for the customer"], ["money", "Paid"], ["fail", "Failed, no money moved"], ["doubt", "Result unknown, being checked"]];
const WORDS = [
  ["Gateway", "A company that takes the money from the customer's bank. Here there are five, all simulated."],
  ["Router", "The part that picks a gateway for each payment, based on which ones worked recently."],
  ["Circuit breaker", "A switch that stops sending payments to a failing gateway. It lets one test payment through every 15 seconds to see if the gateway is back."],
  ["Idempotency key", "A unique ID the shop sends with each payment. The same key can never create a second payment."],
  ["Webhook", "A signed message from a gateway that says how a payment ended. It can be late, repeated or lost."],
  ["Recovery worker", "A program that looks for payments with an unknown result, asks the gateway, and returns extra charges. In the 3D scene it is the drone."],
];
const FILES = [
  ["How does one payment run from start to end?", "src/paisa/services/payments.py"],
  ["What happens after a timeout?", "src/paisa/workers/recovery.py"],
  ["How are double charges found and returned?", "src/paisa/services/settlement.py"],
  ["How do events reach Kafka without getting lost?", "src/paisa/workers/relay.py"],
  ["How is the money checked?", "src/paisa/pipeline/audit.py"],
  ["How is the whole system put together?", "docs/ARCHITECTURE.md"],
];

export type Tour = { name: string; button: string; act: () => void | Promise<void>; see: string; why: string }[];

export function makeTour({ live, options, run }: { live: Live; options: Options; run: Run }): Tour { // The six steps. Each button does the real thing.
  const names = Object.keys(options.gateways);
  const busiest = names.reduce((a, b) => (live.gateways[b].minute > live.gateways[a].minute ? b : a)); // The best one to break in a demo.
  const go = (page: string) => { location.hash = page; };
  const fault = (kind: string, gateway: string, seconds: number) => run("faults", "POST", { kind, gateway, seconds, value: options.faults[kind].value });

  return [
    { name: "Send traffic", button: "Start 3 payments per second", act: async () => { await run("traffic", "POST", { per_second: 3 }); go("live"); },
      see: "Each card is one payment. It leaves the shop, is saved in the database, and the router sends it to a gateway. Brown is moving, yellow is waiting for the customer, green is paid, red is failed.", why: either("The customers are simulated. The API, the database, Kafka and Redis behind the screen are real and running.", "Everything here is simulated in your browser, with the rules of the real system. Its code is linked in the Guide.") },
    { name: "Break the busiest gateway", button: `Break ${busiest} for 60 seconds`, act: async () => { await fault("outage", busiest, 60); go("live"); },
      see: `${busiest} collapses. In about 20 seconds its barrier closes and the cards take the other rails. After 60 seconds it rebuilds itself.`, why: "The router notices failures by itself. Nobody has to switch anything." },
    { name: "Click Pay twice", button: "Open the double-click test", act: () => go("pay/double"),
      see: "Press Pay. Three requests arrive at the database. One becomes a payment and two bounce off.", why: "Impatient customers and bad networks repeat requests. That must not cost them money." },
    { name: "Lose the gateway's reply", button: "Lose all replies and open the form", act: async () => { for (const g of names) for (const k of ["timeout_after_charge", "webhook_lost"]) await fault(k, g, 120); go("pay/once"); },
      see: "Press Pay. The card turns pink and hangs over the gateway, because nobody knows if the money moved. The recovery drone flies up, asks, and gets the answer.", why: "This is the dangerous case. Trying another gateway here would charge the customer twice." },
    { name: "Catch a gateway's mistake", button: "Repair all and open the form", act: async () => { await run("faults", "DELETE"); go("pay/once"); },
      see: "Press Pay, then Decline, then “Charge the customer anyway”. The charge is found, and the money flies back to the customer.", why: "Paisa-X cannot stop a gateway's own bug. It can notice the charge and give the money back." },
    { name: "Check the money", button: "Open the money check", act: () => go("money"),
      see: "Press the button and coins pour onto a scale: our records against the money the gateways really hold. It should come to rest level, at ₹0.00.", why: "This is the proof that the failures above did not leave a wrong charge." },
  ];
}

export function GuidePage({ start }: { start: () => void }) {
  return (
    <>
      <Head title="Break a payment system and see if the money stays right">Paisa-X sends each payment to one of five gateways. Gateways fail, and sometimes they take the money without saying so. Here you can {either("watch the running system deal with it.", "cause it yourself and watch what happens.")}</Head>

      <button className="main big" onClick={start}>Start the five-minute tour</button>
      <p className="note">Six steps, from the first payment to the money check. Or explore by yourself: drag to look around, scroll to zoom, and click any card or bank building.</p>

      <h2>What the colours mean</h2>
      <ul className="key">{KEY.map(([color, meaning]) => <li key={color}><i className={color} />{meaning}</li>)}</ul>

      <h2>What is real and what is not</h2>
      <div className="halves">
        {IN_BROWSER ? <div><h3>Real</h3><p>The rules: how a gateway is chosen, when it is avoided, what happens after a lost reply, and how extra charges are returned. They are copied from the Python project and tested. The Experiments screen shows measured results.</p></div> : <div><h3>Real</h3><p>The payment API, the Postgres database, Kafka, Redis, the router and the workers. They run on this computer. Each card is one payment in the database, and each move is one saved step.</p></div>}
        <div><h3>Simulated</h3><p>{either("The gateways, banks, customers and money. The Experiments screen shows saved results, not live ones.", "Everything that moves. This public page has no server, so your browser plays the API, the database, Kafka, the gateways and the customers. The full system runs on a laptop with one command.")} No real payment is made, so never type a real card or bank number.</p></div>
      </div>

      <h2>Which screen answers which question</h2>
      <ul className="lines">{SCREENS.map(([key, name, question]) => <li key={key}><a href={`#${key}`}>{name}</a><span>{question}</span></li>)}</ul>

      <Fold title="Words used here"><dl className="words">{WORDS.map(([word, meaning]) => <div key={word}><dt>{word}</dt><dd>{meaning}</dd></div>)}</dl></Fold>

      <Fold title="Read the code">
      <ul className="lines">{FILES.map(([question, file]) => <li key={file}><a href={CODE + file} target="_blank" rel="noreferrer">{file.split("/").pop()}</a><span>{question}</span></li>)}</ul></Fold>

      <Fold title="If something looks wrong">
      <dl className="words">
        <div><dt>Payments keep failing</dt><dd>A failure may still be active. Press Repair all at the top.</dd></div>
        <div><dt>Traffic stopped</dt><dd>It switches itself off after 15 minutes. Choose a speed again on the Live screen.</dd></div>
        {IN_BROWSER ? <div><dt>A payment is gone</dt><dd>Everything is kept in this browser tab only. Reloading the page starts a new world.</dd></div> : <><div><dt>Kafka is slow to start</dt><dd>It can need more than a minute on a busy laptop. Payments continue, and the waiting events are sent afterwards.</dd></div>
        <div><dt>The page lost contact</dt><dd>Run <code>uv run paisa status</code> in the project folder. If programs are missing, run <code>uv run paisa down</code>, then <code>uv run paisa up</code>.</dd></div></>}
      </dl></Fold>
    </>
  );
}
