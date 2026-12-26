// WHAT: the user guide.
// WHY: a recruiter has five minutes and has never seen the project. The guided tour itself is in tour.tsx.
// SAFE TO CHANGE: all texts. Keep them true: every claim here can be checked on another screen.
import { either, IN_BROWSER } from "./api"; // either() picks the text for the real system or for the public page.
import { Fold, Head } from "./parts"; // Shared pieces.

const CODE = "https://github.com/AlanChrist-A/Paisa-X/blob/main/"; // Where the code can be read.

const SCREENS = [ // Address, name, and the question it answers.
  ["live", "Live", "Where are payments going right now?"],
  ["pay", "Pay", "What happens when I pay, or click Pay twice?"],
  ["payments", "All payments", "What happened to this one payment, step by step?"],
  ["break", "Break", "What if a gateway fails in a nasty way?"],
  ["money", "Money", "Is any money wrong?"],
  ["experiments", "Experiments", "Does smart routing help, and how much traffic can it take?"]
];
const KEY = [ // Colour name in style.css, and its meaning.
  ["move", "On its way"],
  ["wait", "Waiting for the customer"],
  ["money", "Paid"],
  ["fail", "Failed, no money moved"],
  ["doubt", "Result unknown, being checked"]
];
const WORDS = [ // Hard words in simple English.
  ["Gateway", "A company that takes the money from the customer's bank. Here there are five, all simulated."],
  ["Router", "The part that picks a gateway for each payment, based on which ones worked recently."],
  [
    "Circuit breaker",
    "A switch that stops sending payments to a failing gateway. It lets one test payment through every 15 seconds to see if the gateway is back."
  ],
  [
    "Idempotency key",
    "A unique ID the shop sends with each payment. The same key can never create a second payment."
  ],
  ["Webhook", "A signed message from a gateway that says how a payment ended. It can be late, repeated or lost."],
  [
    "Recovery worker",
    "A program that looks for payments with an unknown result, asks the gateway, and returns extra charges. In the 3D scene it is the drone."
  ],
];
const FILES = [ // A question, and the file that answers it.
  ["How does one payment run from start to end?", "src/paisa/services/payments.py"],
  ["What happens after a timeout?", "src/paisa/workers/recovery.py"],
  ["How are double charges found and returned?", "src/paisa/services/settlement.py"],
  ["How do events reach Kafka without getting lost?", "src/paisa/workers/relay.py"],
  ["How is the money checked?", "src/paisa/pipeline/audit.py"],
  ["How is the whole system put together?", "docs/ARCHITECTURE.md"],
];

export function GuidePage() { // The Guide screen.
  return (
    <>
      {/* The title and its sentence. */}
      <Head title="Break a payment system and see if the money stays right">Paisa-X sends each payment to one of five gateways. Gateways fail, and sometimes they take the money without saying so. Here you can {either(
        "watch the running system deal with it.",
        "cause it yourself and watch what happens."
      )}
      </Head>

      <a className="button main big" href="#tour">Start the guided tour</a>
      <p className="note">Six steps, from the first payment to the money check. Or explore by yourself: drag to look around, scroll to zoom, and click any card or bank building.</p>

      <h2>What the colours mean</h2>
      {/* One coloured dot and its meaning. */}
      <ul className="key">{KEY.map(([color, meaning]) => <li key={color}><i className={color} />{meaning}</li>)}</ul>

      <h2>What is real and what is not</h2>
      <div className="halves">
        {/* Two honest versions: one for the public page, one for the real system. */}
        {IN_BROWSER ? <div>
          <h3>Real</h3>
          <p>The rules: how a gateway is chosen, when it is avoided, what happens after a lost reply, and how extra charges are returned. They are copied from the Python project and tested. The Experiments screen shows measured results.</p>
        </div> : <div>
          <h3>Real</h3>
          <p>The payment API, the Postgres database, Kafka, Redis, the router and the workers. They run on this computer. Each card is one payment in the database, and each move is one saved step.</p>
        </div>}
        <div>
          <h3>Simulated</h3>
          <p>
            {either(
              "The gateways, banks, customers and money. The Experiments screen shows saved results, not live ones.",
              "Everything that moves. This public page has no server, so your browser plays the API, the database, Kafka, the gateways and the customers. The full system runs on a laptop with one command."
            )} No real payment is made, so never type a real card or bank number.</p>
        </div>
      </div>

      <Fold title="Which screen answers which question">
      <ul className="lines">
        {/* One link per screen. */}
        {SCREENS.map(([key, name, question]) => <li key={key}>
          <a href={`#${key}`}>{name}</a>
          <span>{question}</span>
        </li>)}
      </ul></Fold>

      <Fold title="Words used here">
        <dl className="words">
          {/* dl, dt and dd are the HTML tags for a list of words and meanings. */}
          {WORDS.map(([word, meaning]) => <div key={word}><dt>{word}</dt><dd>{meaning}</dd></div>)}
        </dl>
      </Fold>

      <Fold title="Read the code">
      <ul className="lines">
        {/* The last part of the path is the file name. noreferrer = the other site does not learn where we come from. */}
        {FILES.map(([question, file]) => <li key={file}>
          <a href={CODE + file} target="_blank" rel="noreferrer">{file.split("/").pop()}</a>
          <span>{question}</span>
        </li>)}
      </ul></Fold>

      <Fold title="If something looks wrong">
      <dl className="words">
        <div><dt>Payments keep failing</dt><dd>A failure may still be active. Press Repair all at the top.</dd></div>
        <div>
          <dt>Traffic stopped</dt>
          <dd>It switches itself off after 15 minutes. Choose a speed again on the Live screen.</dd>
        </div>
        {/* Help that fits where the page runs. */}
        {IN_BROWSER ? <div>
          <dt>A payment is gone</dt>
          <dd>Everything is kept in this browser tab only. Reloading the page starts a new world.</dd>
        </div> : <>
          <div>
            <dt>Kafka is slow to start</dt>
            <dd>It can need more than a minute on a busy laptop. Payments continue, and the waiting events are sent afterwards.</dd>
          </div>
        <div>
          <dt>The page lost contact</dt>
          <dd>Run <code>uv run paisa status</code> in the project folder. If programs are missing, run <code>uv run paisa down</code>, then <code>uv run paisa up</code>.</dd>
        </div></>}
      </dl></Fold>
    </>
  );
}
