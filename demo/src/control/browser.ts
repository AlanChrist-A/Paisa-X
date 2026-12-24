// WHAT: Paisa-X in miniature, inside the browser. It answers the same requests as src/paisa/api/control.py.
// WHY: the public page has no server, so a visitor's own browser plays the API, the database, the gateways and the workers.
// HOW: the same rules as the Python code, on one clock. Each part names the file it copies.
// USED BY: api.ts, only in the public build. On your own computer the page talks to the real system instead.
// CAREFUL: change a rule in Python first, then here. demo/browser.test.ts checks the money rules.
import type { Answer, Fault, Money, Move, Options, Payment, Step, Story } from "./api"; // The shapes of the answers.
import saved from "./saved.json" with { type: "json" }; // Settings and results copied from the Python project by demo/export.py.

type Request = { amount_paise: number; method: string; bank: string; network: string | null }; // What the shop asks for.
type Outbox = { name: string; at: number; published_at: number | null }; // One event waiting for Kafka.
type Pay = Request & { // One payment.
  id: string; // Its number.
  state: string; // Where it is now.
  at: number; // When it was made. All times here are in milliseconds.
  tries: Try[]; // Every gateway we tried.
  events: Outbox[]; // Messages for other systems.
  answer?: { code: number; body: Answer["body"] }; // The first answer, kept for repeated requests.
  done?: () => void // Wakes up the shop that waits for the answer.
};
type Try = { // One attempt. The first part is our record, `gate` is what the gateway knows.
  // no = first, second or third try. check = when recovery looks again. mustVoid = cancel it. bad = the gateway was at fault.
  id: string; pay: Pay; no: number; gateway: string; state: string; failure: string | null; prompted: boolean; at: number; check: number; checks: number; mustVoid: boolean; bad: boolean;
  // The router's choice, the refund times and the history.
  options: string[]; scores: Record<string, number>; explored: boolean; refundAt?: number; refundedAt?: number; steps: (Omit<Step, "at" | "failure_class"> & {
    at: number
  })[];
  gate: { state: string; outcome: string | null } | null; luck: Record<string, number>; // luck = the dice that were already thrown for this attempt.
};
type Reply = { result: string; code?: string; processed?: boolean; latency: number }; // What the gateway answers, and after how long.
// A failure that is switched on, with its start, end and strength.
type Active = { kind: string; gateway: string; start: number; end: number; value: number };

// The same market as the Python simulator.
const MARKET = saved.catalog, GATEWAYS = Object.keys(MARKET.gateways); // In priority order.
// The settings of one gateway: success rates, speed, card networks and banks it does not support.
const gatewayOf = (name: string) => MARKET.gateways[name as keyof typeof MARKET.gateways] as unknown as {
    success: Record<string, number>;
    latency_ms: number;
    jitter: number;
    networks: string[];
    skip_banks: string[]
  };
const methodOf = (name: string) => MARKET.methods[name as keyof typeof MARKET.methods]; // The settings of one payment method.
const iso = (ms: number) => new Date(ms).toISOString(); // Milliseconds -> a date text.

// ---------- Rules from src/paisa/core ----------
const NEXT: Record<string, string[]> = { // states.py: where one attempt may go next.
  INITIATED: [ // The gateway was asked. Every result is possible.
    "AWAITING_CUSTOMER",
    "SUCCEEDED",
    "DECLINED",
    "FAILED_SAFE",
    "UNKNOWN"
  ],
  AWAITING_CUSTOMER: ["SUCCEEDED", "DECLINED", "FAILED_SAFE", "UNKNOWN"], // The customer sees the payment prompt.
  UNKNOWN: [ // No clear answer. Only proof ends this state.
    "SUCCEEDED",
    "DECLINED",
    "FAILED_SAFE"
  ],
  // Even a failed attempt can turn out to be paid. That late charge is returned.
  DECLINED: ["SUCCEEDED"], FAILED_SAFE: ["SUCCEEDED"], SUCCEEDED: ["REVERSED"], REVERSED: [],
};
const PAYMENT_FOR: Record<string, string> = { // The state of an attempt -> the state of its payment.
  AWAITING_CUSTOMER: "AWAITING_CUSTOMER",
  SUCCEEDED: "SUCCEEDED",
  DECLINED: "FAILED", // The customer said no, so another gateway would not help.
  FAILED_SAFE: "FAILED",
  UNKNOWN: "PENDING_CONFIRMATION" // CAREFUL: unknown is not failed.
};
// recovery.py: clear answers.
const RESOLVED: Record<string, string> = {
  SUCCEEDED: "SUCCEEDED", // The money was taken.
  DECLINED: "DECLINED", // The customer refused.
  FAILED: "FAILED_SAFE", // The gateway failed, and no money moved.
  VOIDED: "FAILED_SAFE" // Cancelled, so no money will move.
};
const WINDOW: Record<string, number> = { UPI: 60_000, CARD: 75_000, NETBANKING: 150_000 }; // How long a customer may take.
const ended = (state: string) => state === "SUCCEEDED" || state === "FAILED"; // Nothing more can happen to a payment in these states.
const GATEWAY_TIMEOUT = 3000, FIRST_CHECK = 5000, TRAFFIC_MINUTES = 15, WARM_UP = 120_000; // Milliseconds, except the minutes.

class Breaker { // router.py: stops calling a failing gateway, then tests it carefully.
  recent: [number, boolean][] = []; // The last ten results: when, and good or bad.
  opened: number | null = null; // When it stopped using the gateway. null = in use.
  probe = 0; // When it may test the gateway once.
  record(ok: boolean, started: number, now: number) { // Hears about each result.
    if (this.opened !== null) { // While open, only a call started after opening counts.
      if (started < this.opened) return; // An older call says nothing about now.
      if (ok) { // The test worked:
        this.opened = null; // use the gateway again,
        this.recent = []; // with a clean memory.
      } else this.probe = now + 15_000; // It failed. Wait 15 seconds more.
      return;
    }
    this.recent = [...this.recent.slice(-9), [now, ok]]; // Keep the last nine and add this one.
    if (this.recent.filter(([at, good]) => !good && now - at <= 60_000).length >= 7) { // Seven failures within a minute are too many.
      this.opened = now; // Stop using it,
      this.probe = now + 15_000; // and test it in 15 seconds.
    }
  }
}

export class Miniature { // The whole system as one object.
  now: number; // Its own clock.
  since: number; // When it started.
  rate = 0; // New payments per second.
  until = 0; // When the traffic switches itself off.
  private rand: () => number; // Luck. Tests pass a repeatable one.
  private queue: { at: number; run: () => void }[] = []; // What happens next, earliest first.
  private pays: Pay[] = []; // All payments, oldest first.
  private byId = new Map<string, Pay>(); // The same payments, found quickly by their number.
  private tries: Try[] = []; // All attempts.
  private open = new Set<Try>(); // Attempts without a final result.
  private refunds = new Set<Try>(); // Charges that must be returned.
  private keys = new Map<string, Pay>(); // Idempotency key -> its payment.
  private moves: Move[] = []; // Every saved step, for the 3D scene.
  private inbox: { a: Try; status: string }[] = []; // Webhooks that arrived but were not handled yet.
  private unsent: Outbox[] = []; // Events that Kafka has not received.
  // The money that really moved.
  private faults: Active[] = []; // Failures that are switched on.
  private ledger: { kind: string; payment: string; gateway: string; amount_paise: number }[] = [];
  private breakers = new Map<string, Breaker>(); // One breaker for each gateway and method.
  private results = new Map<string, boolean[]>(); // The last 100 results for each gateway and method.
  private credits = 10_000; // The retry budget. It starts full.
  private seen: Record<string, number[]> = {}; // Requests per gateway in the last second.
  private services: Record<string, boolean> = { // Which programs are running.
    api: true,
    simulator: true,
    recovery: true,
    relay: true,
    features: true,
    kafka: true,
    redis: true
  };
  private traffic = 0; // Counts speed changes, so an old traffic loop stops.

  constructor(now: number, rand: () => number = Math.random) { // Math.random is real luck.
    this.now = this.since = now; // The clock starts here.
    this.rand = rand; // Remember the dice.
    this.every(500, () => this.round()); // The workers look around twice a second.
  }

  // ---------- The clock ----------
  private after(ms: number, run: () => void) { // Plans something. Equal times keep their order.
    const at = this.now + ms, i = this.queue.findLastIndex((e) => e.at <= at); // Find the last event that is not later than this one.
    this.queue.splice(i + 1, 0, { at, run }); // Put the new event right behind it.
  }
  private every(ms: number, run: () => void) { // Repeats something for ever.
    const again = () => { // Do it, then plan the next time.
      run();
      this.after(ms, again);
    };
    this.after(ms, again); // The first time.
  }
  advance(to: number) { // Runs everything that is due.
    while (this.queue.length && this.queue[0].at <= to) { // Is the next event due?
      const e = this.queue.shift()!; // Take it out of the list.
      this.now = e.at; // Move the clock to its time.
      e.run(); // Let it happen.
    }
    this.now = Math.max(this.now, to); // Then move on to the wanted time.
  }

  // ---------- The gateways: simulator/engine.py ----------
  private active(kind: string, gateway: string) { // Failures of this kind that strike right now. A flapping gateway is up and down in turn.
    return this.faults.filter((f) =>
      f.kind === kind && f.gateway === gateway && f.start <= this.now && this.now < f.end
      && !(kind === "flap" && Math.floor((this.now - f.start) / f.value) % 2 === 1));
  }
  private hit(kind: string, a: Try, extra = "") { // Does a fault strike this attempt? The same question always gets the same luck.
    const luck = (a.luck[kind + extra] ??= this.rand()); // Throw the dice once and remember them. ??= means: only if empty.
    return this.active(kind, a.gateway).some((f) => luck < f.value); // A strength of 0.3 strikes 3 times in 10.
  }
  private emit(a: Try, status: string, finishIn?: number) { // Sends a webhook, unless a fault gets in the way.
    if (this.hit("webhook_lost", a, status)) return; // This message never arrives.
    let wait = MARKET.sim.webhook_ms; // The normal delay.
    if (finishIn !== undefined && this.hit("webhook_reorder", a)) wait = finishIn + MARKET.sim.reorder_ms; // It arrives after a newer message.
    if (this.hit("webhook_late", a, status)) wait += MARKET.sim.late_webhook_ms; // It arrives very late.
    // A repeated message has the same ID.
    const seen = () => this.inbox.some((w) => w.a === a && w.status === status) // Did we get this message before?
      || a.steps.some((s) => s.type === "webhook" && s.to_state === status);
    const deliver = () => { // The message arrives.
      if (!seen()) { // Only the first copy counts.
        this.inbox.push({ a, status }); // Leave it for the worker,
        a.steps.push({ type: "webhook", gateway: a.gateway, to_state: status, at: this.now }); // and write it into the history.
      }
    };
    this.after(wait, deliver); // Plan its arrival.
    if (this.hit("webhook_duplicate", a, status)) this.after(wait + 1, deliver); // The same message once more.
  }
  private gatewayPay(a: Try): Reply { // A new request reaches the gateway.
    // Requests in the last second.
    const seen = (this.seen[a.gateway] = [ // Keep the newer ones and add this one.
      ...(this.seen[a.gateway] ?? []).filter((t) => t > this.now - 1000),
      this.now
    ]);
    if (this.active("outage", a.gateway).length || this.active("flap", a.gateway).length) // The gateway is switched off.
      return { result: "FAILED", code: "GATEWAY_DOWN", processed: false, latency: 0 }; // A clear "no": it never started, so no money moved.
    if (this.active("overload", a.gateway).some((f) => seen.length > f.value)) // More requests than it can take.
      return { result: "FAILED", code: "OVERLOADED", processed: false, latency: 0 };
    a.gate = { state: "IN_FLIGHT", outcome: null }; // From here on the gateway knows this attempt.
    if (this.hit("timeout_in_flight", a)) { // Stuck on the way. It lands later, unless it was cancelled.
      // It is still there, so it is worked on now.
      this.after(MARKET.sim.in_flight_ms, () => { if (a.gate!.state === "IN_FLIGHT") this.process(a); });
      return { result: "TIMEOUT", latency: 0 }; // We hear nothing.
    }
    const latency = this.process(a); // It works on the payment.
    // The money moves, but the reply is lost.
    if (a.gate.outcome === "SUCCEEDED" && this.hit("timeout_after_charge", a)) {
      this.finish(a); // The customer has paid,
      return { result: "TIMEOUT", latency }; // but we only see silence.
    }
    return { result: a.gate.state, processed: a.gate.state !== "FAILED", latency }; // A normal answer.
  }
  private process(a: Try) { // The gateway decides what will happen. Returns its response time.
    const g = gatewayOf(a.gateway), m = methodOf(a.pay.method); // The settings of the gateway and of the method.
    // Speed with a little luck, and the normal chance of success.
    let latency = g.latency_ms * (1 + g.jitter * this.rand()), health = g.success[a.pay.method];
    for (const f of this.active("decay", a.gateway)) // decay: it slowly gets worse.
      health *= 1 - ((1 - f.value) * (this.now - f.start)) / (f.end - f.start); // The chance falls in a straight line until the end.
    for (const f of this.active("brownout", a.gateway)) latency *= f.value; // brownout: it still works, but slowly.
    if (this.rand() >= health) { // The gateway's own fault. Half fail before the customer is asked.
      if (this.rand() < 0.5) { // It fails before the customer sees anything.
        a.gate!.state = "FAILED"; // Remember it.
        this.emit(a, "FAILED"); // Tell us.
        return latency; // Finished early.
      }
      a.gate!.outcome = "FAILED"; // It will fail after the customer answers.
    } else if (this.rand() < m.business_decline) a.gate!.outcome = "DECLINED"; // The customer will say no.
    else if (this.rand() >= m.abandon) a.gate!.outcome = "SUCCEEDED"; // Otherwise the customer never answers.
    const [low, high] = m.customer_ms, finishIn = latency + low + (high - low) * this.rand(); // When the customer will answer.
    a.gate!.state = "AWAITING_CUSTOMER"; // The customer sees the prompt.
    this.emit(a, "PENDING", finishIn); // Tell us that it is waiting.
    if (a.gate!.outcome) this.after(finishIn, () => this.finish(a)); // Plan the customer's answer.
    return latency; // The time until the first reply.
  }
  private finish(a: Try) { // The customer has answered.
    const g = a.gate!; // What the gateway knows.
    if (g.state !== "AWAITING_CUSTOMER" || !g.outcome) return; // Cancelled meanwhile, or a person is playing the customer.
    g.state = g.outcome; // The answer is now a fact.
    if (g.state === "SUCCEEDED") this.money("CHARGE", a, a.pay.amount_paise); // Money moved, so write it into the ledger.
    this.emit(a, g.state); // Tell us the result.
  }
  private money(kind: string, a: Try, amount_paise: number) { // Writes one line into the ledger, the book of money that really moved.
    this.ledger.push({ kind, payment: a.pay.id, gateway: a.gateway, amount_paise }); // Lines are added and never changed.
  }
  private ask(a: Try) { return !a.gate || a.gate.state === "IN_FLIGHT" ? "NOT_FOUND" : a.gate.state; } // CAREFUL: "not found" does not mean "safe".
  private cancel(a: Try) { // void() in the simulator, then void_attempt() in the worker: trust, but verify.
    // It never heard of this attempt, so block it.
    if (!a.gate) a.gate = { state: "VOIDED", outcome: null }; // A later arrival will be refused.
    // Only something open can be cancelled, unless the gateway lies.
    else if (["IN_FLIGHT", "AWAITING_CUSTOMER"].includes(a.gate.state) && !this.hit("void_bug", a))
      a.gate.state = "VOIDED";
    return RESOLVED[this.ask(a)] ?? null; // A lie shows up here, because the gateway still has it open.
  }
  private customer(a: Try, action: string) { // A person plays the customer, or a gateway with a bug.
    const g = a.gate; // What the gateway knows.
    if (action === "charge_anyway" && g && ["VOIDED", "DECLINED", "FAILED"].includes(g.state)) { // The buggy gateway charges after the end.
      g.state = "SUCCEEDED"; // It says paid.
      this.money("CHARGE", a, a.pay.amount_paise); // The money moves.
      this.emit(a, "SUCCEEDED"); // It tells us about it.
    }
    else if (g?.state === "AWAITING_CUSTOMER" && action !== "charge_anyway") { // The customer can still answer.
      g.outcome = action === "hold" ? null : action === "approve" ? "SUCCEEDED" : "DECLINED"; // hold = no automatic answer.
      this.finish(a); // Answer now, unless we are holding.
    }
  }

  // ---------- The router: core/routing/router.py with the default policy ----------
  private breaker(g: string, method: string) { // Finds the breaker, or makes a new one.
    const k = `${g} ${method}`; // One gateway can be good for UPI and bad for cards.
    if (!this.breakers.has(k)) this.breakers.set(k, new Breaker()); // The first time: a new breaker.
    return this.breakers.get(k)!;
  }
  private decide(method: string, options: string[]) { // Puts the gateways in order, best first.
    const scores = Object.fromEntries(options.map((g) => { // The score of each gateway.
      const r = this.results.get(`${g} ${method}`) ?? []; // Its last results.
      return [g, r.length ? r.filter(Boolean).length / r.length : 1]; // The share of good ones. Unknown gateways get a chance and start at 1.
    }));
    const closed = options.filter((g) => this.breaker(g, method).opened === null); // Gateways that are not switched off by their breaker.
    // Sort by score. If all are switched off, use them anyway.
    let ranked = [...(closed.length ? closed : options)].sort((a, b) => scores[b] - scores[a]);
    const first = (g: string) => { ranked = [g, ...ranked.filter((x) => x !== g)]; }; // Moves one gateway to the front.
    const explored = ranked.length > 1 && this.rand() < 0.05; // A small share tests another gateway.
    if (explored) first(ranked[1 + Math.floor(this.rand() * (ranked.length - 1))]); // Take any one except the best.
    // Is a broken gateway due for its one test?
    const probe = options.find((g) => { // The first one whose waiting time is over.
      const b = this.breaker(g, method); // Its breaker.
      return b.opened !== null && this.now >= b.probe; // Switched off, and the time has come.
    });
    if (probe) {
      this.breaker(probe, method).probe = this.now + 15_000; // Only one test. The next one is 15 seconds later.
      first(probe); // This payment is the test.
    }
    return { ranked, scores, explored }; // The order, the reasons, and whether it was a planned test.
  }
  private learn(g: string, method: string, ok: boolean, started: number) { // Remembers one result.
    const b = this.breaker(g, method), k = `${g} ${method}`, was = b.opened !== null; // Was the gateway switched off before?
    b.record(ok, started, this.now); // Tell the breaker.
    if (!was) this.results.set(k, [...(this.results.get(k) ?? []).slice(-99), ok]); // Keep the last 100 results.
    else if (b.opened === null) this.results.set(k, []); // It has just recovered, so its score starts fresh.
  }

  // ---------- Payments: services/payments.py and settlement.py ----------
  private event(p: Pay, name: string) { // Saves a message for other systems.
    const e = { name, at: this.now, published_at: null }; // It has not been sent yet.
    p.events.push(e); // For the story of this payment.
    this.unsent.push(e); // For the relay.
  }
  private setPay(p: Pay, state: string) { // Changes the state of a payment.
    if (p.state === state) return; // Nothing new.
    p.state = state; // The new state.
    this.event(p, "payment.state_changed"); // Tell other systems.
    if (ended(state)) this.reply(p); // The end is also the answer for the shop.
  }
  private reply(p: Pay) { p.answer ??= { code: ended(p.state) ? 201 : 202, body: { id: p.id, state: p.state } }; } // The first answer is kept.
  private step(a: Try, from: string | null, to: string) { // Saves one step of an attempt.
    a.steps.push({ type: "step", gateway: a.gateway, from_state: from, to_state: to, at: this.now }); // For its history.
    this.moves.push({ // For the 3D scene.
      id: this.moves.length + 1, // Counts up.
      payment: a.pay.id,
      amount_paise: a.pay.amount_paise,
      method: a.pay.method,
      gateway: a.gateway,
      attempt_no: a.no,
      from_state: from,
      to_state: to
    });
    this.event(a.pay, "attempt.state_changed"); // For other systems.
  }
  private left(p: Pay) { // Gateways that support this payment and were not tried yet.
    return GATEWAYS.filter((name) => {
      const g = gatewayOf(name); // The settings of this gateway.
      return p.method in g.success && !g.skip_banks.includes(p.bank) // It offers this method, for this bank,
        && (p.method !== "CARD" || g.networks.includes(p.network!)) // for this card network,
        && !p.tries.some((a) => a.gateway === name); // and we have not tried it yet.
    });
  }
  private admit(first: boolean) { // The retry budget: about one retry per ten payments.
    if (first) { // A first try is always allowed.
      this.credits = Math.min(10_000, this.credits + 100); // It earns 100 credits, up to a limit.
      return true;
    }
    if (this.credits < 1000) return false; // Too many retries lately. This stops a retry storm.
    this.credits -= 1000; // A retry costs 1000 credits.
    return true;
  }
  private drive(p: Pay) { // Saves an attempt, then calls the gateway.
    const options = this.left(p); // Which gateways are left?
    if (p.tries.length >= 3 || !options.length || !this.admit(!p.tries.length)) { // Three tries, nobody left, or no budget:
      this.setPay(p, "FAILED"); // give up safely.
      p.done?.(); // Tell the shop.
      return;
    }
    const { ranked, scores, explored } = this.decide(p.method, options), started = this.now; // Ask the router.
    this.setPay(p, "PROCESSING"); // The payment is on its way.
    const a: Try = { // The new attempt.
      id: crypto.randomUUID(), // Its number. The gateway gets it too.
      pay: p, // Which payment it belongs to.
      no: p.tries.length + 1, // First, second or third.
      gateway: ranked[0], // The router's first choice.
      state: "INITIATED", // Saved before the call. If we crash now, recovery will find it.
      failure: null,
      prompted: false, // The customer has seen nothing yet.
      at: started,
      check: started + FIRST_CHECK, // If nothing happens, recovery looks in 5 seconds.
      checks: 0,
      mustVoid: false,
      bad: false,
      options: ranked,
      scores,
      explored,
      steps: [],
      gate: null, // The gateway knows nothing yet.
      luck: {}
    };
    p.tries.push(a); // Add it to the payment, the list and the open ones.
    this.tries.push(a);
    this.open.add(a);
    this.step(a, null, "INITIATED"); // Its first step.
    this.event(p, "router.decision"); // Why this gateway was chosen.
    const r = this.gatewayPay(a), late = r.latency > GATEWAY_TIMEOUT || r.result === "TIMEOUT"; // Call the gateway. Too slow counts as no answer.
    this.after(5 + Math.min(r.latency, GATEWAY_TIMEOUT), () => { // The reply arrives, or we stop waiting.
      const target = late ? "UNKNOWN" : r.result === "FAILED" ? "FAILED_SAFE" : r.result; // CAREFUL: no clear reply is never called "failed".
      this.apply(a, target, r.code, r.result === "AWAITING_CUSTOMER" && !late); // Save the result.
      this.learn(a.gateway, p.method, target === "AWAITING_CUSTOMER" || target === "SUCCEEDED", started); // Teach the router.
      if (p.state === "PROCESSING") this.drive(p); else p.done?.(); // Proven safe: try the next gateway. Otherwise answer the shop.
    });
  }
  private apply(a: Try, target: string, code: string | null = null, prompted = false) { // The one place where a result changes a payment.
    const p = a.pay, from = a.state; // The payment, and the state before.
    a.prompted ||= prompted; // Once the customer has seen a prompt, that stays true.
    if (!NEXT[from].includes(target)) return; // A stale or repeated result.
    const over = ended(p.state); // Was the payment already finished?
    a.state = target; // The new state.
    a.failure = code ?? a.failure; // Why it failed.
    // The gateway's own fault. The customer has not answered yet.
    if (from === "INITIATED" && (target === "FAILED_SAFE" || target === "UNKNOWN")) a.bad = true;
    this.step(a, from, target); // Save the step.
    if (!["INITIATED", "AWAITING_CUSTOMER", "UNKNOWN"].includes(target)) this.open.delete(a); // A final result: recovery can forget it.
    if (over) { // CAREFUL: money moved on a payment that already finished. Send it back.
      if (target === "SUCCEEDED") {
        a.refundAt = this.now; // Note the time,
        this.refunds.add(a); // and let the worker return it.
      }
      return;
    }
    // Paid. Any other open attempt must be cancelled,
    if (target === "SUCCEEDED") for (const other of p.tries) if (other !== a && this.open.has(other)) {
      other.mustVoid = true; // so the customer cannot pay twice.
      other.check = this.now; // Do it now.
    }
    const again = target === "FAILED_SAFE" && !a.prompted && a.no < 3 && this.left(p).length > 0; // Proven safe, and the customer was never asked.
    this.setPay(p, again ? "PROCESSING" : PAYMENT_FOR[target]); // Move the payment along.
  }

  // ---------- The workers: workers/recovery.py and relay.py ----------
  private round() { // One round of all workers.
    for (const { a, status } of this.inbox.splice(0)) { // Webhooks first.
      this.apply( // Webhook words -> our own states.
        a,
        { PENDING: "AWAITING_CUSTOMER", FAILED: "FAILED_SAFE" }[status] ?? status,
        null,
        status !== "FAILED"
      );
      this.resume(a.pay); // Maybe another gateway may be tried now.
    }
    for (const a of [...this.open]) if (a.check <= this.now) this.check(a); // Look at every attempt that is due.
    for (const a of [...this.refunds]) { // Return extra charges.
      if (a.gate!.state === "SUCCEEDED") { // The gateway still has the money.
        a.gate!.state = "REVERSED"; // It gives it back.
        this.money("REVERSAL", a, -a.pay.amount_paise); // A minus line in the ledger.
      }
      this.apply(a, "REVERSED"); // Our record follows.
      a.refundedAt = this.now; // Note the time.
      this.refunds.delete(a); // Done.
    }
    if (this.services.kafka) for (const e of this.unsent.splice(0)) e.published_at = this.now; // The relay empties the outbox.
  }
  private resume(p: Pay) { if (p.state === "PROCESSING" && !p.tries.some((a) => this.open.has(a))) this.drive(p); } // Another gateway is proven safe.
  private check(a: Try) { // Finds out what happened to one unresolved attempt.
    a.check = this.now + Math.min(2 ** Math.min(a.checks++, 10), 30) * 1000; // Waits 1, 2, 4, 8... seconds between checks.
    const status = this.ask(a), // Ask the gateway.
      prompted = ["AWAITING_CUSTOMER", "SUCCEEDED", "DECLINED"].includes(status); // These answers prove that the customer saw the prompt.
    let result: string | null = RESOLVED[status] ?? null; // Is it a clear answer?
    if (!result) { // No, it is still open.
      // Too early to act.
      if (!a.mustVoid && this.now - a.at <= (status === "NOT_FOUND" ? 10_000 : WINDOW[a.pay.method])) { // Still inside the waiting time.
        if (prompted) this.apply(a, "AWAITING_CUSTOMER", null, true); // The customer is being asked.
        return; // Look again later.
      }
      this.apply(a, "UNKNOWN", null, prompted); // Time is up and we do not know the result.
      result = this.cancel(a); // Cancel it and ask again.
      if (!result) return; // Not proven, so it stays unknown.
    }
    this.apply(a, result, null, prompted); // Clear: save it,
    this.resume(a.pay); // and try another gateway if that is safe.
  }

  // ---------- What the page can ask: api/control.py ----------
  private send(body: Request, key: string): Promise<Answer> { // POST /v1/payments.
    const started = this.now, old = this.keys.get(key); // Did we see this key before?
    return new Promise((done) => { // The answer comes later. A Promise is a box for it.
      const answer = (code: number, b: Answer["body"], replayed = false) => // Puts the answer into the box, with the time it took.
        done({ code, replayed, ms: Math.round(this.now - started), body: b });
      if (old) { // This key was used before. Never start a second payment.
        this.after( // The database needs a few milliseconds.
          4 + 8 * this.rand(),
          () => old.amount_paise !== body.amount_paise // The same key for another amount is a mistake.
            ? answer(422, { error: "idempotency_key_reused" })
            : old.answer // Finished before: repeat the first answer.
              ? answer(old.answer.code, old.answer.body, true)
              : answer(409, { error: "request_in_progress" }) // Still running: ask again later.
        );
        return;
      }
      const p: Pay = { ...body, id: crypto.randomUUID(), state: "CREATED", at: this.now, tries: [], events: [] }; // A new payment.
      this.keys.set(key, p); // Remember the key.
      this.pays.push(p); // Keep the payment.
      this.byId.set(p.id, p); // And make it easy to find.
      this.event(p, "payment.created"); // Tell other systems.
      p.done = () => { // What happens when the shop can be answered.
        p.done = undefined; // Only once.
        this.reply(p); // Save the answer.
        answer(p.answer!.code, p.answer!.body); // Send it.
      };
      this.drive(p); // Go.
    });
  }
  private async pay(body: Request & { test: string; hold: boolean }) { // The form on the Pay screen.
    const { test, hold, ...request } = body, key = crypto.randomUUID(); // Take the test settings away. The rest is the request. Make one new key.
    // Never trust input: only whole, positive amounts up to a limit.
    if (!Number.isInteger(request.amount_paise) || request.amount_paise <= 0 || request.amount_paise > 100_000_000)
      throw new Error("The server refused that input.");
    const answers = await Promise.all( // Two clicks at the same moment share one key.
      test === "double" ? [this.send(request, key), this.send(request, key)] : [this.send(request, key)]
    );
    const p = this.byId.get(answers[0].body.id!)!; // The payment that was made.
    if (hold) for (const a of p.tries) this.customer(a, "hold"); // The person will answer.
    if (test === "double") answers.push(await this.send(request, key)); // And a third click later.
    if (test === "changed") // The same key with another amount must be refused.
      answers.push(await this.send({ ...request, amount_paise: request.amount_paise - 1 || 2 }, key)); // One paisa less.
    return { payment_id: p.id, answers }; // Everything the screen shows.
  }
  setRate(rate: number) { // Live traffic, with the same mix as the simulator's.
    const mine = ++this.traffic; // This speed gets a number.
    this.rate = rate; // The new speed.
    this.until = this.now + TRAFFIC_MINUTES * 60_000; // It stops by itself later.
    const loop = () => { // One new customer.
      if (mine !== this.traffic) return; // The speed was changed.
      if (this.now > this.until) { // The time is over.
        this.rate = 0;
        return;
      }
      let pick = this.rand(), method = ""; // Throw the dice for the payment method.
      for (const [name, m] of Object.entries(MARKET.methods)) { // A larger share is hit more often.
        method = name; // This one, unless the dice go on.
        if ((pick -= m.share) < 0) break; // Found it.
      }
      const any = (list: string[]) => list[Math.floor(this.rand() * list.length)]; // Any entry of a list.
      this.send( // Send the payment.
        {
          amount_paise: 100 + Math.floor(this.rand() ** 3 * 4_999_900), // ** 3 makes small amounts common and large ones rare.
          method,
          bank: any(MARKET.banks),
          network: method === "CARD" ? any(MARKET.networks) : null // Only cards have a network.
        },
        crypto.randomUUID() // Every customer has their own key.
      );
      this.after(1000 / rate, loop); // The next customer.
    };
    if (rate) this.after(1000 / rate, loop); // The first customer.
    return { rate };
  }
  private live() { // The numbers for the Live screen.
    const ago = (at: number) => Math.floor((this.now - at) / 10_000), // How many ten-second steps ago.
      newest = <T extends { at: number }>(list: T[], ms: number) => // The newest entries of a list, without reading the old ones.
        list.slice(list.findLastIndex((x) => x.at <= this.now - ms) + 1);
    const bars = Array.from({ length: 30 }, () => ({ paid: 0, failed: 0, open: 0 })); // 30 columns of 10 seconds are 5 minutes.
    for (const p of newest(this.pays, 300_000)) { // Payments of the last 5 minutes.
      const b = bars[29 - ago(p.at)]; // Its column.
      if (b) b[p.state === "SUCCEEDED" ? "paid" : p.state === "FAILED" ? "failed" : "open"]++; // Count it in the right part.
    }
    const gateways = Object.fromEntries( // Every gateway starts at zero.
      GATEWAYS.map((g) => [g, { bars: Array<number>(30).fill(0), minute: 0, bad: 0, paused: [] as string[] }])
    );
    for (const a of newest(this.tries, 300_000)) { // Attempts of the last 5 minutes.
      const g = gateways[a.gateway], i = ago(a.at);
      if (i < 30) g.bars[29 - i]++; // One more in its column.
      if (i < 6) { // In the last minute:
        g.minute++; // count it,
        g.bad += Number(a.bad); // and count it again if the gateway failed.
      }
    }
    const skipped = new Map<string, boolean[]>(); // Scored but not ranked = the router is avoiding it.
    // The last 100 decisions, newest first.
    for (const a of newest(this.tries, 60_000).slice(-100).reverse()) for (const g of Object.keys(a.scores)) {
      const k = `${g} ${a.pay.method}`; // One gateway and method.
      skipped.set(k, [...(skipped.get(k) ?? []), !a.options.includes(g)]); // true = it was left out.
    }
    // Left out in two of its last three decisions: it is being avoided.
    for (const [k, list] of [...skipped].sort()) if (list.slice(0, 3).filter(Boolean).length >= 2) {
      const [g, method] = k.split(" "); // Split the name again.
      gateways[g].paused.push(method); // Show the method on its sign.
    }
    const count = (state: string) => this.pays.filter((p) => p.state === state).length; // Counts payments in one state.
    return {
      bars,
      gateways,
      waiting: count("AWAITING_CUSTOMER"),
      checking: count("PENDING_CONFIRMATION"),
      refunding: this.refunds.size,
      events_waiting: this.unsent.length,
      faults: this.broken(),
      rate: this.rate,
      services: { ...this.services },
      bucket_seconds: 10
    };
  }
  private broken(): Fault[] { // Failures that are still running.
    return this.faults.filter((f) => this.now < f.end)
      .map((f) =>
        // Only what the page needs to know.
        ({ kind: f.kind, gateway: f.gateway, value: f.value, seconds_left: Math.ceil((f.end - this.now) / 1000) }));
  }
  private row(p: Pay): Payment { // One line of the payments list.
    return {
      id: p.id,
      amount_paise: p.amount_paise,
      method: p.method,
      bank: p.bank,
      network: p.network ?? undefined,
      state: p.state,
      created_at: iso(p.at),
      gateways: p.tries.length ? p.tries.map((a) => a.gateway) : null,
      refund: p.tries.some((a) => a.refundAt) // Did any attempt need a refund?
    };
  }
  private story(p: Pay): Story { // Everything about one payment.
    return {
      payment: this.row(p),
      attempts: p.tries.map((a) => ({
          id: a.id,
          attempt_no: a.no,
          gateway: a.gateway,
          state: a.state,
          failure_class: a.failure,
          really: this.ask(a), // The gateway's own view.
          options: a.options,
          scores: a.scores,
          explored: a.explored,
          fallback: false,
          policy_version: "rolling-v1",
          refund_at: a.refundAt ? iso(a.refundAt) : null,
          refunded_at: a.refundedAt ? iso(a.refundedAt) : null
        })),
      steps: p.tries.flatMap((a) => a.steps.map((s) => ({ ...s, failure_class: a.failure }))) // The steps of all attempts together,
        .sort((x, y) => x.at - y.at) // in the order they happened.
        .map((s) => ({ ...s, at: iso(s.at) })),
      events: p.events.map((e) =>
        ({ name: e.name, at: iso(e.at), published_at: e.published_at ? iso(e.published_at) : null })),
      ledger: this.ledger.filter((r) => r.payment === p.id) // Its money records.
        .map(({ kind, gateway, amount_paise }) => ({ kind, gateway, amount_paise })),
    };
  }
  compare(): Money { // pipeline/audit.py: our records against the money that really moved.
    const held = new Map<string, number>(); // How much each payment really took.
    for (const r of this.ledger) held.set(r.payment, (held.get(r.payment) ?? 0) + r.amount_paise); // Add up the ledger. Refunds are minus.
    const refunding = new Set([...this.refunds].map((a) => a.pay)), // Refunds that are on their way.
      judged = this.pays.filter((p) => !refunding.has(p)), // Leave those payments out until they are done.
      net = (p: Pay) => held.get(p.id) ?? 0; // The money of one payment.
    const sum = (list: Pay[], of: (p: Pay) => number) => list.reduce((n, p) => n + of(p), 0), // Adds up one number for a list of payments.
      paid = judged.filter((p) => p.state === "SUCCEEDED"); // Payments we call paid.
    return {
      payments: this.pays.length, unresolved: judged.filter((p) => !ended(p.state)).length, since: iso(
        this.since
      ),
      refunding: refunding.size, refunded: this.ledger.filter((r) => r.kind === "REVERSAL").length,
      ours_paise: sum( // What our records say.
        paid,
        (p) => p.amount_paise
      ),
      // What the gateways hold. unconfirmed = money whose payment is still open.
      gateways_paise: sum(paid, net), unconfirmed_paise: sum(judged.filter((p) => !ended(p.state)), net),
      violations: { // Each of these must be zero.
        overcharged: judged.filter((p) => net(p) > p.amount_paise).length,
        success_without_charge: paid.filter((p) =>
          net(p) < p.amount_paise).length,
        failed_with_money: judged.filter((p) => p.state === "FAILED"
          && net(p) !== 0).length,
        charge_without_payment: [
          ...held.keys()
        ].filter((id) => !this.byId.has(id)).length,
        illegal_transitions: this.moves.filter((m) => m.from_state === null
          ? m.to_state !== "INITIATED"
          : !NEXT[m.from_state].includes(m.to_state)).length,
      },
      // Where the state and the money do not fit.
      wrong: judged.filter((p) => ended(p.state) && net(p) !== (p.state === "SUCCEEDED" ? p.amount_paise : 0))
        .slice(0, 20) // The first 20 are enough.
        .map((p) => p.id),
    };
  }
  // Waits on our own clock, so tests do not really have to wait.
  private wait(ms: number) { return new Promise<void>((done) => this.after(ms, done)); }

  async answer(path: string, method: string, body: unknown): Promise<unknown> { // Same addresses as the real server.
    const [what, id = "", action = "", last = ""] = path.split("?")[0].split("/"), // Cut the address into its parts.
      query = new URLSearchParams(path.split("?")[1]); // The part after the question mark.
    if (what === "options") return saved.options;
    if (what === "experiments") return saved.experiments;
    if (what === "live") return this.live();
    if (what === "traffic") return this.setRate((body as { per_second: number }).per_second);
    if (what === "pay") return this.pay(body as Request & { test: string; hold: boolean });
    if (what === "moves") { // Steps for the 3D scene.
      const after = query.get("after"), end = this.moves.length; // The last number we know.
      // Only new steps. A little overlap, because the scene skips what it has seen.
      if (after !== null) return { last: end, moves: this.moves.slice(Math.max(0, Number(after) - 100, end - 500)) };
      // Only the payments that are waiting now.
      const now = new Map( // Their last attempt.
        this.pays.slice(-1000).filter((p) => ["AWAITING_CUSTOMER", "PENDING_CONFIRMATION"].includes(p.state))
        .map((p) => [p.id, p.tries.at(-1)!]));
      return { last: end, moves: this.moves.filter((m) => { // Only the step that shows where each one is now.
        const a = now.get(m.payment); // Is this payment still waiting?
        return a && a.gateway === m.gateway && a.state === m.to_state; // And is this its newest step?
      }).slice(-150) };
    }
    if (what === "payments" && id) { // One payment.
      const p = this.byId.get(id); // Find it.
      if (!p) throw new Error("Payment not found. This page forgets its payments when it is reloaded.");
      return this.story(p);
    }
    if (what === "payments") { // The list.
      const state = query.get("state"); // The filter.
      return this.pays.filter((p) => !state || p.state === state).slice(-50).reverse().map((p) => this.row(p)); // The newest 50, newest first.
    }
    if (what === "customer") { // A person presses Approve or Decline.
      const a = this.tries.find((t) => t.id === action && t.gateway === id); // Find the attempt.
      if (a) this.customer(a, last); // Do it.
      return { result: a ? this.ask(a) : "NOT_FOUND" }; // What the gateway says now.
    }
    if (what === "faults" && method === "DELETE") { // Repair all.
      this.faults = [];
      return { active: [] };
    }
    if (what === "faults") { // Switch a failure on.
      const f = body as { kind: string; gateway: string; seconds: number; value: number },
        limit = (saved.options as Options).faults[f.kind]; // Its limits.
      // Never trust input: only known gateways and allowed strengths.
      if (!limit || !GATEWAYS.includes(f.gateway) || !(f.value >= limit.min && f.value <= limit.max))
        throw new Error(`Choose a known gateway and a strength from ${limit?.min} to ${limit?.max}`);
      this.faults = [
        ...this.faults.filter((x) => this.now < x.end), // Forget the old ones.
        { kind: f.kind, gateway: f.gateway, start: this.now, end: this.now + f.seconds * 1000, value: f.value } // It starts now and ends by itself.
      ];
      return {};
    }
    if (what === "services") { // Kafka or Redis on and off.
      await this.wait(action === "start" ? 3000 : 1000); // Starting takes longer than stopping.
      this.services[id] = action === "start"; // The new state.
      return { running: this.services[id] };
    }
    if (what === "money-check") { // A charge can land a moment before its message, so look again before calling it an error.
      await this.wait(700); // Time to see the scale empty itself.
      for (let left = 2; ; left--) { // Three looks at most.
        const report = this.compare(); // Compare everything.
        if (!left || !Object.values(report.violations).some(Boolean)) return report; // All good, or no look left.
        await this.wait(2000); // Wait two seconds and look again.
      }
    }
    throw new Error("Unknown request");
  }
}

let world: Miniature | null = null;
export function ask(path: string, method: string, body?: unknown) { // The page's only way in.
  if (!world) { // The first question starts the world, two minutes in the past, so the roads are already busy.
    const w = world = new Miniature(Date.now() - WARM_UP); // A new world.
    w.setRate(3); // Three customers per second.
    w.advance(Date.now()); // Play the two minutes at once.
    setInterval(() => w.advance(Date.now()), 50); // From now on it follows the real clock, 20 times a second.
  }
  world.advance(Date.now()); // Catch up first.
  return world.answer(path, method, body); // Then answer.
}
