// WHAT: k6 load test. Sends payments at rising, fixed rates (a "step" test), 30 seconds per step.
// WHY: shows at which rate latency starts to degrade on this laptop.
// RUN: uv run python load/run.py   (it starts k6 in Docker and writes docs/results/load-report.md)
// SAFE TO CHANGE: RATES and STEP_S. Every payment is fake (simulated gateways, fake token).
import http from "k6/http"; // k6's own tool for web requests.

export const RATES = [5, 10, 20, 40, 60, 80, 120]; // CHANGE ME: payments per second, one step each.
const STEP_S = 30; // CHANGE ME: seconds per step.
const BANKS = ["BANK_A", "BANK_B", "BANK_C", "BANK_D", "BANK_E", "BANK_F"]; // Fictional banks from catalog.toml.
const METHODS = ["UPI", "UPI", "UPI", "NETBANKING"]; // Mostly UPI, like Indian traffic.

const scenarios = {}; // One fixed-rate scenario per step, started one after another.
const thresholds = {}; // Thresholds that always pass; they make k6 report each step separately.
RATES.forEach((rate, i) => { // Prepare every step.
  const name = `r${rate}`; // For example r20.
  scenarios[name] = { // One step:
    executor: "constant-arrival-rate", // New payments arrive at this rate even if the API slows down (like real customers).
    rate, timeUnit: "1s", duration: `${STEP_S}s`, startTime: `${i * STEP_S}s`, // When it starts and how long it takes.
    preAllocatedVUs: 50, maxVUs: 400, // Virtual users waiting on slow replies. If they run out, k6 counts "dropped" payments.
  };
  thresholds[`http_req_duration{scenario:${name}}`] = ["max>=0"]; // Report the response times,
  thresholds[`http_req_failed{scenario:${name}}`] = ["rate>=0"]; // the failures,
  thresholds[`http_reqs{scenario:${name}}`] = ["count>=0"]; // the number of requests,
  thresholds[`dropped_iterations{scenario:${name}}`] = ["count>=0"]; // and the ones that were not sent.
});

// k6 reads this. med = the middle value.
export const options = { scenarios, thresholds, summaryTrendStats: ["med", "p(95)", "p(99)", "max"] };

export default function () { // Runs once per payment.
  const body = JSON.stringify({ // The payment as text.
    amount_paise: 1000 + Math.floor(Math.random() * 500000), // ₹10 to ₹5,010, in whole paise.
    method: METHODS[Math.floor(Math.random() * METHODS.length)], // A random method.
    bank: BANKS[Math.floor(Math.random() * BANKS.length)], // A random bank.
    instrument_token: "tok_load_test", // CAREFUL: fake token only.
  });
  http.post(`${__ENV.BASE_URL}/v1/payments`, body, { // Send it.
    headers: { // Extra information for the API:
      "Content-Type": "application/json", // the body is JSON,
      Authorization: `Bearer ${__ENV.API_KEY}`, // who we are,
      "Idempotency-Key": `load-${__VU}-${__ITER}-${Date.now()}`, // New key: every request is a new payment.
    },
    timeout: "30s", // Give up after 30 seconds.
  });
}
