// WHAT: the shapes of the server's answers, one helper to call it, and shared texts.
// SAFE TO CHANGE: the plain-English texts.
export type Fault = { kind: string; gateway: string; value: number; seconds_left: number }; // A failure that is switched on right now.
// What the Break screen needs to know about one kind of failure: its name, its help text and its allowed numbers.
export type FaultInfo = { name: string; about: string; unit: string | null; value: number; min: number; max: number };
export type Options = { // Everything the page can offer in its menus.
  gateways: Record<string, string[]>; // Gateway name -> the payment methods it accepts.
  banks: string[]; // Test banks to choose from.
  networks: string[]; // Card networks, such as Visa.
  methods: string[]; // UPI, card and so on.
  max_rate: number; // The most payments per second the traffic slider allows.
  faults: Record<string, FaultInfo> // Every failure that can be injected.
};
export type Bar = { paid: number; failed: number; open: number }; // One bar of the live chart: how many payments ended each way.
// One gateway: its recent results, payments in the last minute, bad ones, and the methods the breaker paused.
export type Gateway = { bars: number[]; minute: number; bad: number; paused: string[] };
export type Live = { // The answer that refreshes every second.
  // Chart, gateways, active failures, traffic speed and which parts of the system are up.
  bars: Bar[]; gateways: Record<string, Gateway>; faults: Fault[]; rate: number; services: Record<string, boolean>; bucket_seconds: number;
  waiting: number; checking: number; refunding: number; events_waiting: number; // Counts for the small number boxes.
};
export type Payment = { // One payment, as the list and the story show it.
  id: string; // Its unique number, made by us.
  amount_paise: number; // Money is a whole number of paise. Decimals would cause rounding mistakes.
  method: string; // How the customer pays.
  bank: string; // The customer's bank.
  network?: string; // Card network. The ? means it can be missing, because only cards have one.
  state: string; // Where the payment is now, such as PROCESSING.
  created_at: string; // When it was saved.
  gateways: string[] | null; // The gateways it was sent to. null = none yet.
  refund: boolean // true when an extra charge had to be returned.
};
// One saved step, for the 3D scene.
export type Move = {
  id: number; // Counts up, so the page can ask for "everything after number X".
  payment: string; // Which payment moved.
  amount_paise: number; // How much money it carries.
  method: string; // How the customer pays.
  gateway: string; // The gateway that has it.
  attempt_no: number; // First try, second try and so on.
  from_state: string | null; // The state before. null = it is brand new.
  to_state: string // The state after.
};
export type Attempt = { // One try at one gateway. A payment can have several.
  // Our state for it, why it failed, and what the gateway itself says really happened.
  id: string; attempt_no: number; gateway: string; state: string; failure_class: string | null; really: string;
  // How the router chose: the options, their scores, whether it was a test choice, and any refund times.
  options: string[] | null; scores: Record<string, number> | null; explored: boolean; fallback: boolean; policy_version: string; refund_at: string | null; refunded_at: string | null;
};
export type Step = { // One line in a payment's history.
  type: "step" | "webhook"; // step = we moved it. webhook = the gateway sent us a message about it.
  gateway: string; // Which gateway it is about.
  from_state?: string | null; // The state before.
  to_state: string; // The state after.
  at: string; // When it happened.
  failure_class?: string | null // What kind of failure it was, if any.
};
export type Story = { // Everything the page shows about one payment.
  payment: Payment; // The payment itself.
  attempts: Attempt[]; // Its tries.
  steps: Step[]; // Its history, oldest first.
  // Messages for other programs, saved in the outbox table and then sent to Kafka.
  events: { name: string; at: string; published_at: string | null }[];
  ledger: { kind: string; gateway: string; amount_paise: number }[] // The money records it made. The ledger is our own book of who holds what.
};
export type Answer = { // What came back after pressing Pay.
  code: number; // HTTP status, for example 201 = created.
  replayed: boolean; // true = this key was used before, so the first answer was repeated and nobody paid twice.
  ms: number; // How long the server took, in milliseconds.
  body: { id?: string; state?: string; error?: string } // The payment, or the reason it was refused.
};
export type Money = { // The money check: our books against the gateways' books.
  // Totals in paise. unconfirmed = money that still waits for a clear answer.
  payments: number; unresolved: number; since: string; refunding: number; refunded: number; ours_paise: number; gateways_paise: number; unconfirmed_paise: number;
  violations: Record<string, number>; wrong: string[]; // Each rule and how often it was broken. wrong lists the broken ones. Empty is good.
};
// One row of the speed test: median and p95 are waiting times in milliseconds.
export type LoadRow = { rate: number; done: number; median: number; p95: number; failed: number; ok: boolean };
export type Experiments = { // Saved results for the Experiments screen.
  // Router comparison. regret = how much worse than the perfect choice.
  replay: { summary: Record<string, Record<string, { success_pct: number; regret: number }>> } | null;
  load: Record<string, LoadRow[]> // Speed test rows, by the computer they ran on.
};

export const IN_BROWSER = import.meta.env.MODE !== "control"; // The public page has no server. `npm run build:control` makes the page that talks to the real system.
export const either = (real: string, browser: string) => (IN_BROWSER ? browser : real); // CAREFUL: never let the public page claim that something real is running.

// The one door to the server. <T> = the kind of answer the caller expects.
export async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  // On the public page the "server" is code in this browser. It is only loaded when needed.
  if (IN_BROWSER) return (await import("./browser")).ask(path, method, body) as Promise<T>;
  const r = await fetch( // Otherwise ask the real server.
    `/api/${path}`, // Every address starts with /api.
    {
      method, // GET reads, POST changes something.
      headers: body ? { "Content-Type": "application/json" } : {}, // Tell the server that we send JSON.
      body: body ? JSON.stringify(body) : undefined // Turn the object into JSON text.
    }
  );
  const data = await r.json().catch(() => null); // Read the answer. If it is not JSON, use null instead of crashing.
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "The server refused that input."); // Shown to the user as is.
  return data as T; // All good: hand over the answer.
}

export const rupees = (paise: number) => // 49900 paise -> ₹499.00.
  (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" }); // Divide by 100 to get rupees, then write it the Indian way.
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour12: false }); // A long date text -> just the time, in 24 hours.

export const STATE: Record<string, string> = { // Payment states in plain words.
  // The left word is what the database stores. The right one is what people read.
  CREATED: "Saved", PROCESSING: "Calling a gateway", AWAITING_CUSTOMER: "Waiting for customer", PENDING_CONFIRMATION: "Result unknown, checking", SUCCEEDED: "Paid", FAILED: "Failed",
};
export const REALLY: Record<string, string> = { // The gateway's own record.
  // This is asked from the gateway, so it can differ from what we know at that moment.
  NOT_FOUND: "No record of it", AWAITING_CUSTOMER: "Waiting for the customer", SUCCEEDED: "Money taken", DECLINED: "Customer declined", FAILED: "Failed, no money taken", VOIDED: "Cancelled, no money taken", REVERSED: "Money returned",
};
export const STEP: Record<string, string> = { // What each attempt step means.
  INITIATED: "Attempt saved in the database, then the gateway is called",
  AWAITING_CUSTOMER: "The gateway accepted it and asked the customer to approve",
  UNKNOWN: "No clear reply. The money may have moved, so no other gateway is tried until we know",
  SUCCEEDED: "The gateway confirmed the money was taken",
  DECLINED: "The customer or bank refused. No money moved",
  FAILED_SAFE: "Proof that no money moved, so trying another gateway would be safe",
  REVERSED: "The extra charge was returned to the customer",
};
