// WHAT: checks the in-browser Paisa-X (src/control/browser.ts): the money must stay right under every failure.
// RUN: npm --prefix demo test
import assert from "node:assert/strict"; // assert stops the test when something is not true.
import { test } from "node:test"; // The test runner that comes with Node.js.
import { Miniature } from "./src/control/browser.ts"; // The part we test.
import saved from "./src/control/saved.json" with { type: "json" }; // The same settings as the page.

// Repeatable random numbers.
function luck(seed: number) { // The same seed always gives the same numbers, so a failing test fails again.
  return () => { // Hands out the next number each time.
    seed = (seed + 0x6d2b79f5) | 0; // Mix the bits. This recipe is called mulberry32.
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; // A number from 0 up to 1.
  };
}
// All five money rules must be broken zero times.
const clean = (w: Miniature) => assert.deepEqual(Object.values(w.compare().violations), [0, 0, 0, 0, 0]);
async function run<T>(w: Miniature, path: string, body: unknown = undefined, method = "POST") { // Asks, and lets time pass until the answer is there.
  let done = false; // Not answered yet.
  const answer = w.answer(path, method, body).finally(() => { done = true; }) as Promise<T>; // Ask, and note when the answer is there.
  for (let i = 0; i < 200 && !done; i++) { // Never wait for ever.
    w.advance(w.now + 100); // A tenth of a second passes in the small world.
    await new Promise(setImmediate); // Let waiting code run.
  }
  return answer;
}
// A normal UPI payment of ₹499. hold = the customer waits for us.
const upi = { amount_paise: 49_900, method: "UPI", bank: "BANK_A", network: null, test: "once", hold: true };
const all = async (w: Miniature, kind: string, seconds = 600) => { // Switches a failure on at every gateway.
  for (const gateway of Object.keys(saved.options.gateways))
    await w.answer("faults", "POST", { kind, gateway, seconds, value: saved.options.faults[kind as "outage"].value });
};

test("money stays right under every kind of failure", async () => { // The most important test.
  for (const [i, kind] of Object.keys(saved.options.faults).entries()) { // Each kind of failure once.
    const w = new Miniature(0, luck(i + 1)); // A new world with its own luck.
    w.setRate(5); // Five customers per second.
    await all(w, kind, 120); // The failure lasts for 2 minutes.
    for (let s = 0; s < 120; s++) { w.advance(w.now + 1000); } // Play those 2 minutes.
    // Everyone gets an answer.
    w.setRate(0); // No new customers.
    w.advance(w.now + 400_000); // Time for all the repairs.
    const report = w.compare(); // Compare the money.
    clean(w); // No rule was broken.
    assert.equal(report.unresolved, 0, `${kind}: unresolved`); // No payment is left without a result.
    assert.equal(report.ours_paise, report.gateways_paise); // Both sides have the same sum.
    assert.ok(report.payments > 500); // Make sure that the test really tested something.
  }
});

test("the normal success rate is close to the real system's (84%)", () => {
  const w = new Miniature(0, luck(7));
  w.setRate(10); // Ten customers per second,
  w.advance(600_000); // for ten minutes.
  w.setRate(0);
  w.advance(1_000_000); // Let the last ones finish.
  const paid = (w as unknown as { pays: { state: string }[] }).pays, // Look inside. A test may do that.
    share = paid.filter((p) => p.state === "SUCCEEDED").length / paid.length; // The share of paid ones.
  assert.ok(share > 0.8 && share < 0.88, `${share}`); // Close to 84 in 100.
});

test("a dead gateway is avoided, then used again", async () => {
  const w = new Miniature(0, luck(3));
  w.setRate(5); // Normal traffic,
  w.advance(60_000); // for one minute.
  const live = async () => // Asks for the live numbers.
    (await w.answer("live", "GET", undefined)) as { gateways: Record<string, { minute: number; paused: string[] }> };
  const busiest = Object.entries((await live()).gateways).sort((a, b) => b[1].minute - a[1].minute)[0][0]; // The gateway with the most payments.
  await w.answer("faults", "POST", { kind: "outage", gateway: busiest, seconds: 60, value: 1 }); // Break it for a minute.
  w.advance(w.now + 45_000); // 45 seconds later
  assert.ok((await live()).gateways[busiest].paused.length); // the router avoids it.
  w.advance(w.now + 180_000); // Three minutes later
  assert.deepEqual((await live()).gateways[busiest].paused, []); // it is used again.
});

test("three clicks make one payment, and a changed amount is refused", async () => {
  const w = new Miniature(0, luck(4));
  type Paid = { payment_id: string; answers: { code: number; replayed: boolean }[] };
  const double = await run<Paid>(w, "pay", { ...upi, test: "double" }); // Two clicks and a later one.
  assert.deepEqual(double.answers.map((a) => a.code).sort(), [202, 202, 409]); // 202 = accepted, 409 = the first one is still running.
  assert.ok(double.answers[2].replayed); // The late click got the saved answer.
  assert.equal(w.compare().payments, 1); // Only one payment exists.
  assert.equal((await run<Paid>(w, "pay", { ...upi, test: "changed" })).answers[1].code, 422); // 422 = the same key for another amount.
});

test("a lost reply is found by the recovery worker, without a second gateway", async () => {
  const w = new Miniature(0, luck(5));
  await all(w, "timeout_after_charge"); // The gateways take the money but do not answer,
  await all(w, "webhook_lost"); // and their messages get lost.
  const { payment_id } = await run<{ payment_id: string }>(w, "pay", upi); // Pay.
  type Seen = { payment: { state: string }; attempts: unknown[]; ledger: unknown[] };
  assert.equal(((await w.answer(`payments/${payment_id}`, "GET", undefined)) as Seen).payment.state, // We must say "unknown", not "failed".
    "PENDING_CONFIRMATION"
  );
  w.advance(w.now + 10_000); // Ten seconds later
  const s = (await w.answer(`payments/${payment_id}`, "GET", undefined)) as Seen; // look again:
  assert.equal(s.payment.state, "SUCCEEDED"); // recovery found the charge,
  assert.equal(s.attempts.length, 1); // without a second try,
  assert.equal(s.ledger.length, 1); // and the customer paid once.
});

test("a charge after a decline is returned", async () => {
  const w = new Miniature(0, luck(6)), { payment_id } = await run<{ payment_id: string }>(w, "pay", upi); // Pay, and wait for the customer.
  type Seen = {
    payment: { state: string };
    attempts: { id: string; gateway: string }[];
    ledger: { amount_paise: number }[]
  };
  const story = async () => (await w.answer(`payments/${payment_id}`, "GET", undefined)) as Seen; // Reads the payment.
  const a = (await story()).attempts.at(-1)!; // Its last attempt.
  await run(w, `customer/${a.gateway}/${a.id}/decline`); // The customer says no.
  w.advance(w.now + 2000); // Time for the message.
  assert.equal((await story()).payment.state, "FAILED"); // The payment failed.
  await run(w, `customer/${a.gateway}/${a.id}/charge_anyway`); // The buggy gateway charges anyway.
  w.advance(w.now + 2000); // Time for the repair.
  assert.deepEqual((await story()).ledger.map((r) => r.amount_paise), [49_900, -49_900]); // The charge, and the same amount back.
  clean(w); // And no rule is broken.
});

test("events wait while Kafka is stopped, and payments continue", async () => {
  const w = new Miniature(0, luck(8));
  w.setRate(3); // Normal traffic.
  await run(w, "services/kafka/stop"); // Switch Kafka off.
  w.advance(w.now + 10_000); // Ten seconds without it.
  const waiting = async () => // Counts the waiting events.
    ((await w.answer("live", "GET", undefined)) as { events_waiting: number }).events_waiting;
  assert.ok((await waiting()) > 50); // They pile up,
  assert.ok(w.compare().payments > 25); // but payments go on.
  await run(w, "services/kafka/start"); // Switch it on again.
  w.advance(w.now + 1000); // One second later
  assert.ok((await waiting()) < 20); // they are sent.
});
