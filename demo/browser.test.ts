// WHAT: checks the in-browser Paisa-X (src/control/browser.ts): the money must stay right under every failure.
// RUN: npm --prefix demo test
import assert from "node:assert/strict";
import { test } from "node:test";
import { Miniature } from "./src/control/browser.ts";
import saved from "./src/control/saved.json" with { type: "json" };

function luck(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; } // Repeatable random numbers.
const clean = (w: Miniature) => assert.deepEqual(Object.values(w.compare().violations), [0, 0, 0, 0, 0]);
async function run<T>(w: Miniature, path: string, body: unknown = undefined, method = "POST") { // Asks, and lets time pass until the answer is there.
  let done = false; const answer = w.answer(path, method, body).finally(() => { done = true; }) as Promise<T>;
  for (let i = 0; i < 200 && !done; i++) { w.advance(w.now + 100); await new Promise(setImmediate); }
  return answer;
}
const upi = { amount_paise: 49_900, method: "UPI", bank: "BANK_A", network: null, test: "once", hold: true };
const all = async (w: Miniature, kind: string, seconds = 600) => { for (const gateway of Object.keys(saved.options.gateways)) await w.answer("faults", "POST", { kind, gateway, seconds, value: saved.options.faults[kind as "outage"].value }); };

test("money stays right under every kind of failure", async () => {
  for (const [i, kind] of Object.keys(saved.options.faults).entries()) {
    const w = new Miniature(0, luck(i + 1));
    w.setRate(5); await all(w, kind, 120);
    for (let s = 0; s < 120; s++) { w.advance(w.now + 1000); }
    w.setRate(0); w.advance(w.now + 400_000); // Everyone gets an answer.
    const report = w.compare();
    clean(w);
    assert.equal(report.unresolved, 0, `${kind}: unresolved`);
    assert.equal(report.ours_paise, report.gateways_paise);
    assert.ok(report.payments > 500);
  }
});

test("the normal success rate is close to the real system's (84%)", () => {
  const w = new Miniature(0, luck(7)); w.setRate(10); w.advance(600_000); w.setRate(0); w.advance(1_000_000);
  const paid = (w as unknown as { pays: { state: string }[] }).pays, share = paid.filter((p) => p.state === "SUCCEEDED").length / paid.length;
  assert.ok(share > 0.8 && share < 0.88, `${share}`);
});

test("a dead gateway is avoided, then used again", async () => {
  const w = new Miniature(0, luck(3)); w.setRate(5); w.advance(60_000);
  const live = async () => (await w.answer("live", "GET", undefined)) as { gateways: Record<string, { minute: number; paused: string[] }> };
  const busiest = Object.entries((await live()).gateways).sort((a, b) => b[1].minute - a[1].minute)[0][0];
  await w.answer("faults", "POST", { kind: "outage", gateway: busiest, seconds: 60, value: 1 });
  w.advance(w.now + 45_000); assert.ok((await live()).gateways[busiest].paused.length);
  w.advance(w.now + 180_000); assert.deepEqual((await live()).gateways[busiest].paused, []);
});

test("three clicks make one payment, and a changed amount is refused", async () => {
  const w = new Miniature(0, luck(4));
  type Paid = { payment_id: string; answers: { code: number; replayed: boolean }[] };
  const double = await run<Paid>(w, "pay", { ...upi, test: "double" });
  assert.deepEqual(double.answers.map((a) => a.code).sort(), [202, 202, 409]); assert.ok(double.answers[2].replayed);
  assert.equal(w.compare().payments, 1);
  assert.equal((await run<Paid>(w, "pay", { ...upi, test: "changed" })).answers[1].code, 422);
});

test("a lost reply is found by the recovery worker, without a second gateway", async () => {
  const w = new Miniature(0, luck(5)); await all(w, "timeout_after_charge"); await all(w, "webhook_lost");
  const { payment_id } = await run<{ payment_id: string }>(w, "pay", upi);
  type Seen = { payment: { state: string }; attempts: unknown[]; ledger: unknown[] };
  assert.equal(((await w.answer(`payments/${payment_id}`, "GET", undefined)) as Seen).payment.state, "PENDING_CONFIRMATION");
  w.advance(w.now + 10_000);
  const s = (await w.answer(`payments/${payment_id}`, "GET", undefined)) as Seen;
  assert.equal(s.payment.state, "SUCCEEDED"); assert.equal(s.attempts.length, 1); assert.equal(s.ledger.length, 1);
});

test("a charge after a decline is returned", async () => {
  const w = new Miniature(0, luck(6)), { payment_id } = await run<{ payment_id: string }>(w, "pay", upi);
  type Seen = { payment: { state: string }; attempts: { id: string; gateway: string }[]; ledger: { amount_paise: number }[] };
  const story = async () => (await w.answer(`payments/${payment_id}`, "GET", undefined)) as Seen;
  const a = (await story()).attempts.at(-1)!;
  await run(w, `customer/${a.gateway}/${a.id}/decline`); w.advance(w.now + 2000); assert.equal((await story()).payment.state, "FAILED");
  await run(w, `customer/${a.gateway}/${a.id}/charge_anyway`); w.advance(w.now + 2000);
  assert.deepEqual((await story()).ledger.map((r) => r.amount_paise), [49_900, -49_900]); clean(w);
});

test("events wait while Kafka is stopped, and payments continue", async () => {
  const w = new Miniature(0, luck(8)); w.setRate(3); await run(w, "services/kafka/stop"); w.advance(w.now + 10_000);
  const waiting = async () => ((await w.answer("live", "GET", undefined)) as { events_waiting: number }).events_waiting;
  assert.ok((await waiting()) > 50); assert.ok(w.compare().payments > 25);
  await run(w, "services/kafka/start"); w.advance(w.now + 1000); assert.ok((await waiting()) < 20);
});
