// WHAT: Paisa-X in miniature, inside the browser. It answers the same requests as src/paisa/api/control.py.
// WHY: the public page has no server, so a visitor's own browser plays the API, the database, the gateways and the workers.
// HOW: the same rules as the Python code, on one clock. Each part names the file it copies.
// USED BY: api.ts, only in the public build. On your own computer the page talks to the real system instead.
// CAREFUL: change a rule in Python first, then here. demo/browser.test.ts checks the money rules.
import type { Answer, Fault, Money, Move, Options, Payment, Step, Story } from "./api";
import saved from "./saved.json" with { type: "json" };

type Request = { amount_paise: number; method: string; bank: string; network: string | null };
type Outbox = { name: string; at: number; published_at: number | null }; // One event waiting for Kafka.
type Pay = Request & { id: string; state: string; at: number; tries: Try[]; events: Outbox[]; answer?: { code: number; body: Answer["body"] }; done?: () => void };
type Try = { // One attempt. The first part is our record, `gate` is what the gateway knows.
  id: string; pay: Pay; no: number; gateway: string; state: string; failure: string | null; prompted: boolean; at: number; check: number; checks: number; mustVoid: boolean; bad: boolean;
  options: string[]; scores: Record<string, number>; explored: boolean; refundAt?: number; refundedAt?: number; steps: (Omit<Step, "at" | "failure_class"> & { at: number })[];
  gate: { state: string; outcome: string | null } | null; luck: Record<string, number>;
};
type Reply = { result: string; code?: string; processed?: boolean; latency: number };
type Active = { kind: string; gateway: string; start: number; end: number; value: number };

const MARKET = saved.catalog, GATEWAYS = Object.keys(MARKET.gateways); // In priority order.
const gatewayOf = (name: string) => MARKET.gateways[name as keyof typeof MARKET.gateways] as unknown as { success: Record<string, number>; latency_ms: number; jitter: number; networks: string[]; skip_banks: string[] };
const methodOf = (name: string) => MARKET.methods[name as keyof typeof MARKET.methods];
const iso = (ms: number) => new Date(ms).toISOString();

// ---------- Rules from src/paisa/core ----------
const NEXT: Record<string, string[]> = { // states.py: where one attempt may go next.
  INITIATED: ["AWAITING_CUSTOMER", "SUCCEEDED", "DECLINED", "FAILED_SAFE", "UNKNOWN"], AWAITING_CUSTOMER: ["SUCCEEDED", "DECLINED", "FAILED_SAFE", "UNKNOWN"],
  UNKNOWN: ["SUCCEEDED", "DECLINED", "FAILED_SAFE"], DECLINED: ["SUCCEEDED"], FAILED_SAFE: ["SUCCEEDED"], SUCCEEDED: ["REVERSED"], REVERSED: [],
};
const PAYMENT_FOR: Record<string, string> = { AWAITING_CUSTOMER: "AWAITING_CUSTOMER", SUCCEEDED: "SUCCEEDED", DECLINED: "FAILED", FAILED_SAFE: "FAILED", UNKNOWN: "PENDING_CONFIRMATION" };
const RESOLVED: Record<string, string> = { SUCCEEDED: "SUCCEEDED", DECLINED: "DECLINED", FAILED: "FAILED_SAFE", VOIDED: "FAILED_SAFE" }; // recovery.py: clear answers.
const WINDOW: Record<string, number> = { UPI: 60_000, CARD: 75_000, NETBANKING: 150_000 }; // How long a customer may take.
const ended = (state: string) => state === "SUCCEEDED" || state === "FAILED";
const GATEWAY_TIMEOUT = 3000, FIRST_CHECK = 5000, TRAFFIC_MINUTES = 15, WARM_UP = 120_000; // Milliseconds, except the minutes.

class Breaker { // router.py: stops calling a failing gateway, then tests it carefully.
  recent: [number, boolean][] = []; opened: number | null = null; probe = 0;
  record(ok: boolean, started: number, now: number) {
    if (this.opened !== null) { // While open, only a call started after opening counts.
      if (started < this.opened) return;
      if (ok) { this.opened = null; this.recent = []; } else this.probe = now + 15_000;
      return;
    }
    this.recent = [...this.recent.slice(-9), [now, ok]];
    if (this.recent.filter(([at, good]) => !good && now - at <= 60_000).length >= 7) { this.opened = now; this.probe = now + 15_000; }
  }
}

export class Miniature {
  now: number; since: number; rate = 0; until = 0;
  private rand: () => number; // Luck. Tests pass a repeatable one.
  private queue: { at: number; run: () => void }[] = []; // What happens next, earliest first.
  private pays: Pay[] = []; private byId = new Map<string, Pay>(); private tries: Try[] = []; private open = new Set<Try>(); private refunds = new Set<Try>();
  private keys = new Map<string, Pay>(); private moves: Move[] = []; private inbox: { a: Try; status: string }[] = []; private unsent: Outbox[] = [];
  private faults: Active[] = []; private ledger: { kind: string; payment: string; gateway: string; amount_paise: number }[] = []; // The money that really moved.
  private breakers = new Map<string, Breaker>(); private results = new Map<string, boolean[]>(); private credits = 10_000; private seen: Record<string, number[]> = {};
  private services: Record<string, boolean> = { api: true, simulator: true, recovery: true, relay: true, features: true, kafka: true, redis: true };
  private traffic = 0; // Counts speed changes, so an old traffic loop stops.

  constructor(now: number, rand: () => number = Math.random) {
    this.now = this.since = now; this.rand = rand;
    this.every(500, () => this.round());
  }

  // ---------- The clock ----------
  private after(ms: number, run: () => void) { // Plans something. Equal times keep their order.
    const at = this.now + ms, i = this.queue.findLastIndex((e) => e.at <= at);
    this.queue.splice(i + 1, 0, { at, run });
  }
  private every(ms: number, run: () => void) { const again = () => { run(); this.after(ms, again); }; this.after(ms, again); }
  advance(to: number) { // Runs everything that is due.
    while (this.queue.length && this.queue[0].at <= to) { const e = this.queue.shift()!; this.now = e.at; e.run(); }
    this.now = Math.max(this.now, to);
  }

  // ---------- The gateways: simulator/engine.py ----------
  private active(kind: string, gateway: string) {
    return this.faults.filter((f) => f.kind === kind && f.gateway === gateway && f.start <= this.now && this.now < f.end && !(kind === "flap" && Math.floor((this.now - f.start) / f.value) % 2 === 1));
  }
  private hit(kind: string, a: Try, extra = "") { // Does a fault strike this attempt? The same question always gets the same luck.
    const luck = (a.luck[kind + extra] ??= this.rand());
    return this.active(kind, a.gateway).some((f) => luck < f.value);
  }
  private emit(a: Try, status: string, finishIn?: number) { // Sends a webhook, unless a fault gets in the way.
    if (this.hit("webhook_lost", a, status)) return;
    let wait = MARKET.sim.webhook_ms;
    if (finishIn !== undefined && this.hit("webhook_reorder", a)) wait = finishIn + MARKET.sim.reorder_ms;
    if (this.hit("webhook_late", a, status)) wait += MARKET.sim.late_webhook_ms;
    const seen = () => this.inbox.some((w) => w.a === a && w.status === status) || a.steps.some((s) => s.type === "webhook" && s.to_state === status); // A repeated message has the same ID.
    const deliver = () => { if (!seen()) { this.inbox.push({ a, status }); a.steps.push({ type: "webhook", gateway: a.gateway, to_state: status, at: this.now }); } };
    this.after(wait, deliver);
    if (this.hit("webhook_duplicate", a, status)) this.after(wait + 1, deliver);
  }
  private gatewayPay(a: Try): Reply { // A new request reaches the gateway.
    const seen = (this.seen[a.gateway] = [...(this.seen[a.gateway] ?? []).filter((t) => t > this.now - 1000), this.now]); // Requests in the last second.
    if (this.active("outage", a.gateway).length || this.active("flap", a.gateway).length) return { result: "FAILED", code: "GATEWAY_DOWN", processed: false, latency: 0 };
    if (this.active("overload", a.gateway).some((f) => seen.length > f.value)) return { result: "FAILED", code: "OVERLOADED", processed: false, latency: 0 };
    a.gate = { state: "IN_FLIGHT", outcome: null };
    if (this.hit("timeout_in_flight", a)) { // Stuck on the way. It lands later, unless it was cancelled.
      this.after(MARKET.sim.in_flight_ms, () => { if (a.gate!.state === "IN_FLIGHT") this.process(a); });
      return { result: "TIMEOUT", latency: 0 };
    }
    const latency = this.process(a);
    if (a.gate.outcome === "SUCCEEDED" && this.hit("timeout_after_charge", a)) { this.finish(a); return { result: "TIMEOUT", latency }; } // The money moves, but the reply is lost.
    return { result: a.gate.state, processed: a.gate.state !== "FAILED", latency };
  }
  private process(a: Try) { // The gateway decides what will happen. Returns its response time.
    const g = gatewayOf(a.gateway), m = methodOf(a.pay.method);
    let latency = g.latency_ms * (1 + g.jitter * this.rand()), health = g.success[a.pay.method];
    for (const f of this.active("decay", a.gateway)) health *= 1 - ((1 - f.value) * (this.now - f.start)) / (f.end - f.start);
    for (const f of this.active("brownout", a.gateway)) latency *= f.value;
    if (this.rand() >= health) { // The gateway's own fault. Half fail before the customer is asked.
      if (this.rand() < 0.5) { a.gate!.state = "FAILED"; this.emit(a, "FAILED"); return latency; }
      a.gate!.outcome = "FAILED";
    } else if (this.rand() < m.business_decline) a.gate!.outcome = "DECLINED";
    else if (this.rand() >= m.abandon) a.gate!.outcome = "SUCCEEDED"; // Otherwise the customer never answers.
    const [low, high] = m.customer_ms, finishIn = latency + low + (high - low) * this.rand();
    a.gate!.state = "AWAITING_CUSTOMER";
    this.emit(a, "PENDING", finishIn);
    if (a.gate!.outcome) this.after(finishIn, () => this.finish(a));
    return latency;
  }
  private finish(a: Try) { // The customer has answered.
    const g = a.gate!;
    if (g.state !== "AWAITING_CUSTOMER" || !g.outcome) return; // Cancelled meanwhile, or a person is playing the customer.
    g.state = g.outcome;
    if (g.state === "SUCCEEDED") this.money("CHARGE", a, a.pay.amount_paise);
    this.emit(a, g.state);
  }
  private money(kind: string, a: Try, amount_paise: number) { this.ledger.push({ kind, payment: a.pay.id, gateway: a.gateway, amount_paise }); }
  private ask(a: Try) { return !a.gate || a.gate.state === "IN_FLIGHT" ? "NOT_FOUND" : a.gate.state; } // CAREFUL: "not found" does not mean "safe".
  private cancel(a: Try) { // void() in the simulator, then void_attempt() in the worker: trust, but verify.
    if (!a.gate) a.gate = { state: "VOIDED", outcome: null }; // A later arrival will be refused.
    else if (["IN_FLIGHT", "AWAITING_CUSTOMER"].includes(a.gate.state) && !this.hit("void_bug", a)) a.gate.state = "VOIDED";
    return RESOLVED[this.ask(a)] ?? null; // A lie shows up here, because the gateway still has it open.
  }
  private customer(a: Try, action: string) { // A person plays the customer, or a gateway with a bug.
    const g = a.gate;
    if (action === "charge_anyway" && g && ["VOIDED", "DECLINED", "FAILED"].includes(g.state)) { g.state = "SUCCEEDED"; this.money("CHARGE", a, a.pay.amount_paise); this.emit(a, "SUCCEEDED"); }
    else if (g?.state === "AWAITING_CUSTOMER" && action !== "charge_anyway") {
      g.outcome = action === "hold" ? null : action === "approve" ? "SUCCEEDED" : "DECLINED";
      this.finish(a);
    }
  }

  // ---------- The router: core/routing/router.py with the default policy ----------
  private breaker(g: string, method: string) { const k = `${g} ${method}`; if (!this.breakers.has(k)) this.breakers.set(k, new Breaker()); return this.breakers.get(k)!; }
  private decide(method: string, options: string[]) {
    const scores = Object.fromEntries(options.map((g) => { const r = this.results.get(`${g} ${method}`) ?? []; return [g, r.length ? r.filter(Boolean).length / r.length : 1]; }));
    const closed = options.filter((g) => this.breaker(g, method).opened === null);
    let ranked = [...(closed.length ? closed : options)].sort((a, b) => scores[b] - scores[a]);
    const first = (g: string) => { ranked = [g, ...ranked.filter((x) => x !== g)]; };
    const explored = ranked.length > 1 && this.rand() < 0.05; // A small share tests another gateway.
    if (explored) first(ranked[1 + Math.floor(this.rand() * (ranked.length - 1))]);
    const probe = options.find((g) => { const b = this.breaker(g, method); return b.opened !== null && this.now >= b.probe; }); // Is a broken gateway due for its one test?
    if (probe) { this.breaker(probe, method).probe = this.now + 15_000; first(probe); }
    return { ranked, scores, explored };
  }
  private learn(g: string, method: string, ok: boolean, started: number) {
    const b = this.breaker(g, method), k = `${g} ${method}`, was = b.opened !== null;
    b.record(ok, started, this.now);
    if (!was) this.results.set(k, [...(this.results.get(k) ?? []).slice(-99), ok]);
    else if (b.opened === null) this.results.set(k, []); // It has just recovered, so its score starts fresh.
  }

  // ---------- Payments: services/payments.py and settlement.py ----------
  private event(p: Pay, name: string) { const e = { name, at: this.now, published_at: null }; p.events.push(e); this.unsent.push(e); }
  private setPay(p: Pay, state: string) {
    if (p.state === state) return;
    p.state = state; this.event(p, "payment.state_changed");
    if (ended(state)) this.reply(p);
  }
  private reply(p: Pay) { p.answer ??= { code: ended(p.state) ? 201 : 202, body: { id: p.id, state: p.state } }; } // The first answer is kept.
  private step(a: Try, from: string | null, to: string) {
    a.steps.push({ type: "step", gateway: a.gateway, from_state: from, to_state: to, at: this.now });
    this.moves.push({ id: this.moves.length + 1, payment: a.pay.id, amount_paise: a.pay.amount_paise, method: a.pay.method, gateway: a.gateway, attempt_no: a.no, from_state: from, to_state: to });
    this.event(a.pay, "attempt.state_changed");
  }
  private left(p: Pay) { // Gateways that support this payment and were not tried yet.
    return GATEWAYS.filter((name) => { const g = gatewayOf(name); return p.method in g.success && !g.skip_banks.includes(p.bank) && (p.method !== "CARD" || g.networks.includes(p.network!)) && !p.tries.some((a) => a.gateway === name); });
  }
  private admit(first: boolean) { // The retry budget: about one retry per ten payments.
    if (first) { this.credits = Math.min(10_000, this.credits + 100); return true; }
    if (this.credits < 1000) return false;
    this.credits -= 1000; return true;
  }
  private drive(p: Pay) { // Saves an attempt, then calls the gateway.
    const options = this.left(p);
    if (p.tries.length >= 3 || !options.length || !this.admit(!p.tries.length)) { this.setPay(p, "FAILED"); p.done?.(); return; }
    const { ranked, scores, explored } = this.decide(p.method, options), started = this.now;
    this.setPay(p, "PROCESSING");
    const a: Try = { id: crypto.randomUUID(), pay: p, no: p.tries.length + 1, gateway: ranked[0], state: "INITIATED", failure: null, prompted: false, at: started, check: started + FIRST_CHECK, checks: 0, mustVoid: false, bad: false, options: ranked, scores, explored, steps: [], gate: null, luck: {} };
    p.tries.push(a); this.tries.push(a); this.open.add(a);
    this.step(a, null, "INITIATED"); this.event(p, "router.decision");
    const r = this.gatewayPay(a), late = r.latency > GATEWAY_TIMEOUT || r.result === "TIMEOUT";
    this.after(5 + Math.min(r.latency, GATEWAY_TIMEOUT), () => { // The reply arrives, or we stop waiting.
      const target = late ? "UNKNOWN" : r.result === "FAILED" ? "FAILED_SAFE" : r.result; // CAREFUL: no clear reply is never called "failed".
      this.apply(a, target, r.code, r.result === "AWAITING_CUSTOMER" && !late);
      this.learn(a.gateway, p.method, target === "AWAITING_CUSTOMER" || target === "SUCCEEDED", started);
      if (p.state === "PROCESSING") this.drive(p); else p.done?.();
    });
  }
  private apply(a: Try, target: string, code: string | null = null, prompted = false) { // The one place where a result changes a payment.
    const p = a.pay, from = a.state;
    a.prompted ||= prompted;
    if (!NEXT[from].includes(target)) return; // A stale or repeated result.
    const over = ended(p.state);
    a.state = target; a.failure = code ?? a.failure;
    if (from === "INITIATED" && (target === "FAILED_SAFE" || target === "UNKNOWN")) a.bad = true;
    this.step(a, from, target);
    if (!["INITIATED", "AWAITING_CUSTOMER", "UNKNOWN"].includes(target)) this.open.delete(a);
    if (over) { // CAREFUL: money moved on a payment that already finished. Send it back.
      if (target === "SUCCEEDED") { a.refundAt = this.now; this.refunds.add(a); }
      return;
    }
    if (target === "SUCCEEDED") for (const other of p.tries) if (other !== a && this.open.has(other)) { other.mustVoid = true; other.check = this.now; }
    const again = target === "FAILED_SAFE" && !a.prompted && a.no < 3 && this.left(p).length > 0; // Proven safe, and the customer was never asked.
    this.setPay(p, again ? "PROCESSING" : PAYMENT_FOR[target]);
  }

  // ---------- The workers: workers/recovery.py and relay.py ----------
  private round() {
    for (const { a, status } of this.inbox.splice(0)) { // Webhooks first.
      this.apply(a, { PENDING: "AWAITING_CUSTOMER", FAILED: "FAILED_SAFE" }[status] ?? status, null, status !== "FAILED");
      this.resume(a.pay);
    }
    for (const a of [...this.open]) if (a.check <= this.now) this.check(a);
    for (const a of [...this.refunds]) { // Return extra charges.
      if (a.gate!.state === "SUCCEEDED") { a.gate!.state = "REVERSED"; this.money("REVERSAL", a, -a.pay.amount_paise); }
      this.apply(a, "REVERSED"); a.refundedAt = this.now; this.refunds.delete(a);
    }
    if (this.services.kafka) for (const e of this.unsent.splice(0)) e.published_at = this.now; // The relay empties the outbox.
  }
  private resume(p: Pay) { if (p.state === "PROCESSING" && !p.tries.some((a) => this.open.has(a))) this.drive(p); } // Another gateway is proven safe.
  private check(a: Try) { // Finds out what happened to one unresolved attempt.
    a.check = this.now + Math.min(2 ** Math.min(a.checks++, 10), 30) * 1000; // Waits 1, 2, 4, 8... seconds between checks.
    const status = this.ask(a), prompted = ["AWAITING_CUSTOMER", "SUCCEEDED", "DECLINED"].includes(status);
    let result: string | null = RESOLVED[status] ?? null;
    if (!result) {
      if (!a.mustVoid && this.now - a.at <= (status === "NOT_FOUND" ? 10_000 : WINDOW[a.pay.method])) { if (prompted) this.apply(a, "AWAITING_CUSTOMER", null, true); return; } // Too early to act.
      this.apply(a, "UNKNOWN", null, prompted);
      result = this.cancel(a);
      if (!result) return; // Not proven, so it stays unknown.
    }
    this.apply(a, result, null, prompted);
    this.resume(a.pay);
  }

  // ---------- What the page can ask: api/control.py ----------
  private send(body: Request, key: string): Promise<Answer> { // POST /v1/payments.
    const started = this.now, old = this.keys.get(key);
    return new Promise((done) => {
      const answer = (code: number, b: Answer["body"], replayed = false) => done({ code, replayed, ms: Math.round(this.now - started), body: b });
      if (old) { // This key was used before. Never start a second payment.
        this.after(4 + 8 * this.rand(), () => old.amount_paise !== body.amount_paise ? answer(422, { error: "idempotency_key_reused" }) : old.answer ? answer(old.answer.code, old.answer.body, true) : answer(409, { error: "request_in_progress" }));
        return;
      }
      const p: Pay = { ...body, id: crypto.randomUUID(), state: "CREATED", at: this.now, tries: [], events: [] };
      this.keys.set(key, p); this.pays.push(p); this.byId.set(p.id, p); this.event(p, "payment.created");
      p.done = () => { p.done = undefined; this.reply(p); answer(p.answer!.code, p.answer!.body); };
      this.drive(p);
    });
  }
  private async pay(body: Request & { test: string; hold: boolean }) {
    const { test, hold, ...request } = body, key = crypto.randomUUID();
    if (!Number.isInteger(request.amount_paise) || request.amount_paise <= 0 || request.amount_paise > 100_000_000) throw new Error("The server refused that input.");
    const answers = await Promise.all(test === "double" ? [this.send(request, key), this.send(request, key)] : [this.send(request, key)]);
    const p = this.byId.get(answers[0].body.id!)!;
    if (hold) for (const a of p.tries) this.customer(a, "hold"); // The person will answer.
    if (test === "double") answers.push(await this.send(request, key));
    if (test === "changed") answers.push(await this.send({ ...request, amount_paise: request.amount_paise - 1 || 2 }, key));
    return { payment_id: p.id, answers };
  }
  setRate(rate: number) { // Live traffic, with the same mix as the simulator's.
    const mine = ++this.traffic;
    this.rate = rate; this.until = this.now + TRAFFIC_MINUTES * 60_000;
    const loop = () => {
      if (mine !== this.traffic) return; // The speed was changed.
      if (this.now > this.until) { this.rate = 0; return; }
      let pick = this.rand(), method = "";
      for (const [name, m] of Object.entries(MARKET.methods)) { method = name; if ((pick -= m.share) < 0) break; }
      const any = (list: string[]) => list[Math.floor(this.rand() * list.length)];
      this.send({ amount_paise: 100 + Math.floor(this.rand() ** 3 * 4_999_900), method, bank: any(MARKET.banks), network: method === "CARD" ? any(MARKET.networks) : null }, crypto.randomUUID());
      this.after(1000 / rate, loop);
    };
    if (rate) this.after(1000 / rate, loop);
    return { rate };
  }
  private live() {
    const ago = (at: number) => Math.floor((this.now - at) / 10_000), newest = <T extends { at: number }>(list: T[], ms: number) => list.slice(list.findLastIndex((x) => x.at <= this.now - ms) + 1);
    const bars = Array.from({ length: 30 }, () => ({ paid: 0, failed: 0, open: 0 }));
    for (const p of newest(this.pays, 300_000)) { const b = bars[29 - ago(p.at)]; if (b) b[p.state === "SUCCEEDED" ? "paid" : p.state === "FAILED" ? "failed" : "open"]++; }
    const gateways = Object.fromEntries(GATEWAYS.map((g) => [g, { bars: Array<number>(30).fill(0), minute: 0, bad: 0, paused: [] as string[] }]));
    for (const a of newest(this.tries, 300_000)) { const g = gateways[a.gateway], i = ago(a.at); if (i < 30) g.bars[29 - i]++; if (i < 6) { g.minute++; g.bad += Number(a.bad); } }
    const skipped = new Map<string, boolean[]>(); // Scored but not ranked = the router is avoiding it.
    for (const a of newest(this.tries, 60_000).slice(-100).reverse()) for (const g of Object.keys(a.scores)) { const k = `${g} ${a.pay.method}`; skipped.set(k, [...(skipped.get(k) ?? []), !a.options.includes(g)]); }
    for (const [k, list] of [...skipped].sort()) if (list.slice(0, 3).filter(Boolean).length >= 2) { const [g, method] = k.split(" "); gateways[g].paused.push(method); }
    const count = (state: string) => this.pays.filter((p) => p.state === state).length;
    return { bars, gateways, waiting: count("AWAITING_CUSTOMER"), checking: count("PENDING_CONFIRMATION"), refunding: this.refunds.size, events_waiting: this.unsent.length, faults: this.broken(), rate: this.rate, services: { ...this.services }, bucket_seconds: 10 };
  }
  private broken(): Fault[] { return this.faults.filter((f) => this.now < f.end).map((f) => ({ kind: f.kind, gateway: f.gateway, value: f.value, seconds_left: Math.ceil((f.end - this.now) / 1000) })); }
  private row(p: Pay): Payment {
    return { id: p.id, amount_paise: p.amount_paise, method: p.method, bank: p.bank, network: p.network ?? undefined, state: p.state, created_at: iso(p.at), gateways: p.tries.length ? p.tries.map((a) => a.gateway) : null, refund: p.tries.some((a) => a.refundAt) };
  }
  private story(p: Pay): Story {
    return {
      payment: this.row(p),
      attempts: p.tries.map((a) => ({ id: a.id, attempt_no: a.no, gateway: a.gateway, state: a.state, failure_class: a.failure, really: this.ask(a), options: a.options, scores: a.scores, explored: a.explored, fallback: false, policy_version: "rolling-v1", refund_at: a.refundAt ? iso(a.refundAt) : null, refunded_at: a.refundedAt ? iso(a.refundedAt) : null })),
      steps: p.tries.flatMap((a) => a.steps.map((s) => ({ ...s, failure_class: a.failure }))).sort((x, y) => x.at - y.at).map((s) => ({ ...s, at: iso(s.at) })),
      events: p.events.map((e) => ({ name: e.name, at: iso(e.at), published_at: e.published_at ? iso(e.published_at) : null })),
      ledger: this.ledger.filter((r) => r.payment === p.id).map(({ kind, gateway, amount_paise }) => ({ kind, gateway, amount_paise })),
    };
  }
  compare(): Money { // pipeline/audit.py: our records against the money that really moved.
    const held = new Map<string, number>(); for (const r of this.ledger) held.set(r.payment, (held.get(r.payment) ?? 0) + r.amount_paise);
    const refunding = new Set([...this.refunds].map((a) => a.pay)), judged = this.pays.filter((p) => !refunding.has(p)), net = (p: Pay) => held.get(p.id) ?? 0;
    const sum = (list: Pay[], of: (p: Pay) => number) => list.reduce((n, p) => n + of(p), 0), paid = judged.filter((p) => p.state === "SUCCEEDED");
    return {
      payments: this.pays.length, unresolved: judged.filter((p) => !ended(p.state)).length, since: iso(this.since), refunding: refunding.size, refunded: this.ledger.filter((r) => r.kind === "REVERSAL").length,
      ours_paise: sum(paid, (p) => p.amount_paise), gateways_paise: sum(paid, net), unconfirmed_paise: sum(judged.filter((p) => !ended(p.state)), net),
      violations: {
        overcharged: judged.filter((p) => net(p) > p.amount_paise).length, success_without_charge: paid.filter((p) => net(p) < p.amount_paise).length, failed_with_money: judged.filter((p) => p.state === "FAILED" && net(p) !== 0).length,
        charge_without_payment: [...held.keys()].filter((id) => !this.byId.has(id)).length, illegal_transitions: this.moves.filter((m) => m.from_state === null ? m.to_state !== "INITIATED" : !NEXT[m.from_state].includes(m.to_state)).length,
      },
      wrong: judged.filter((p) => ended(p.state) && net(p) !== (p.state === "SUCCEEDED" ? p.amount_paise : 0)).slice(0, 20).map((p) => p.id),
    };
  }
  private wait(ms: number) { return new Promise<void>((done) => this.after(ms, done)); }

  async answer(path: string, method: string, body: unknown): Promise<unknown> { // Same addresses as the real server.
    const [what, id = "", action = "", last = ""] = path.split("?")[0].split("/"), query = new URLSearchParams(path.split("?")[1]);
    if (what === "options") return saved.options;
    if (what === "experiments") return saved.experiments;
    if (what === "live") return this.live();
    if (what === "traffic") return this.setRate((body as { per_second: number }).per_second);
    if (what === "pay") return this.pay(body as Request & { test: string; hold: boolean });
    if (what === "moves") {
      const after = query.get("after"), end = this.moves.length;
      if (after !== null) return { last: end, moves: this.moves.slice(Math.max(0, Number(after) - 100, end - 500)) };
      const now = new Map(this.pays.slice(-1000).filter((p) => ["AWAITING_CUSTOMER", "PENDING_CONFIRMATION"].includes(p.state)).map((p) => [p.id, p.tries.at(-1)!])); // Only the payments that are waiting now.
      return { last: end, moves: this.moves.filter((m) => { const a = now.get(m.payment); return a && a.gateway === m.gateway && a.state === m.to_state; }).slice(-150) };
    }
    if (what === "payments" && id) { const p = this.byId.get(id); if (!p) throw new Error("Payment not found. This page forgets its payments when it is reloaded."); return this.story(p); }
    if (what === "payments") { const state = query.get("state"); return this.pays.filter((p) => !state || p.state === state).slice(-50).reverse().map((p) => this.row(p)); }
    if (what === "customer") { const a = this.tries.find((t) => t.id === action && t.gateway === id); if (a) this.customer(a, last); return { result: a ? this.ask(a) : "NOT_FOUND" }; }
    if (what === "faults" && method === "DELETE") { this.faults = []; return { active: [] }; }
    if (what === "faults") {
      const f = body as { kind: string; gateway: string; seconds: number; value: number }, limit = (saved.options as Options).faults[f.kind];
      if (!limit || !GATEWAYS.includes(f.gateway) || !(f.value >= limit.min && f.value <= limit.max)) throw new Error(`Choose a known gateway and a strength from ${limit?.min} to ${limit?.max}`);
      this.faults = [...this.faults.filter((x) => this.now < x.end), { kind: f.kind, gateway: f.gateway, start: this.now, end: this.now + f.seconds * 1000, value: f.value }];
      return {};
    }
    if (what === "services") { await this.wait(action === "start" ? 3000 : 1000); this.services[id] = action === "start"; return { running: this.services[id] }; }
    if (what === "money-check") { // A charge can land a moment before its message, so look again before calling it an error.
      await this.wait(700); // Time to see the scale empty itself.
      for (let left = 2; ; left--) { const report = this.compare(); if (!left || !Object.values(report.violations).some(Boolean)) return report; await this.wait(2000); }
    }
    throw new Error("Unknown request");
  }
}

let world: Miniature | null = null;
export function ask(path: string, method: string, body?: unknown) { // The page's only way in.
  if (!world) { // The first question starts the world, two minutes in the past, so the rails are already busy.
    const w = world = new Miniature(Date.now() - WARM_UP);
    w.setRate(3);
    w.advance(Date.now());
    setInterval(() => w.advance(Date.now()), 50);
  }
  world.advance(Date.now());
  return world.answer(path, method, body);
}
