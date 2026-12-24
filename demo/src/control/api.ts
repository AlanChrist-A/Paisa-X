// WHAT: the shapes of the server's answers, one helper to call it, and shared texts.
// SAFE TO CHANGE: the plain-English texts.
export type Fault = { kind: string; gateway: string; value: number; seconds_left: number };
export type FaultInfo = { name: string; about: string; unit: string | null; value: number; min: number; max: number };
export type Options = { gateways: Record<string, string[]>; banks: string[]; networks: string[]; methods: string[]; max_rate: number; faults: Record<string, FaultInfo> };
export type Bar = { paid: number; failed: number; open: number };
export type Gateway = { bars: number[]; minute: number; bad: number; paused: string[] };
export type Live = {
  bars: Bar[]; gateways: Record<string, Gateway>; faults: Fault[]; rate: number; services: Record<string, boolean>; bucket_seconds: number;
  waiting: number; checking: number; refunding: number; events_waiting: number;
};
export type Payment = { id: string; amount_paise: number; method: string; bank: string; network?: string; state: string; created_at: string; gateways: string[] | null; refund: boolean };
export type Move = { id: number; payment: string; amount_paise: number; method: string; gateway: string; attempt_no: number; from_state: string | null; to_state: string }; // One saved step, for the 3D scene.
export type Attempt = {
  id: string; attempt_no: number; gateway: string; state: string; failure_class: string | null; really: string;
  options: string[] | null; scores: Record<string, number> | null; explored: boolean; fallback: boolean; policy_version: string; refund_at: string | null; refunded_at: string | null;
};
export type Step = { type: "step" | "webhook"; gateway: string; from_state?: string | null; to_state: string; at: string; failure_class?: string | null };
export type Story = { payment: Payment; attempts: Attempt[]; steps: Step[]; events: { name: string; at: string; published_at: string | null }[]; ledger: { kind: string; gateway: string; amount_paise: number }[] };
export type Answer = { code: number; replayed: boolean; ms: number; body: { id?: string; state?: string; error?: string } };
export type Money = {
  payments: number; unresolved: number; since: string; refunding: number; refunded: number; ours_paise: number; gateways_paise: number; unconfirmed_paise: number;
  violations: Record<string, number>; wrong: string[];
};
export type LoadRow = { rate: number; done: number; median: number; p95: number; failed: number; ok: boolean };
export type Experiments = { replay: { summary: Record<string, Record<string, { success_pct: number; regret: number }>> } | null; load: Record<string, LoadRow[]> };

export const IN_BROWSER = import.meta.env.MODE !== "control"; // The public page has no server. `npm run build:control` makes the page that talks to the real system.
export const either = (real: string, browser: string) => (IN_BROWSER ? browser : real); // CAREFUL: never let the public page claim that something real is running.

export async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  if (IN_BROWSER) return (await import("./browser")).ask(path, method, body) as Promise<T>;
  const r = await fetch(`/api/${path}`, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "The server refused that input."); // Shown to the user as is.
  return data as T;
}

export const rupees = (paise: number) => (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour12: false });

export const STATE: Record<string, string> = { // Payment states in plain words.
  CREATED: "Saved", PROCESSING: "Calling a gateway", AWAITING_CUSTOMER: "Waiting for customer", PENDING_CONFIRMATION: "Result unknown, checking", SUCCEEDED: "Paid", FAILED: "Failed",
};
export const REALLY: Record<string, string> = { // The gateway's own record.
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
