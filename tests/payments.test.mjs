import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startDev } from "../scripts/dev.mjs";
import { createQuote, createSession, signPayload, verifyQuote, verifySession } from "../web/wrapper/session.mjs";

const ENV = { SESSION_SECRET: "test-secret-0123456789abcdef" };

let dev;
before(async () => { dev = await startDev({ webPort: 48888, tibcoPort: 48889, quiet: true }); });
after(() => dev.close());

const post = (path, body, token) => fetch(`${dev.webOrigin}${path}`, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
}).then(async (r) => [r.status, await r.json()]);

async function signIn(user, pass) {
  const [, j] = await post("/api/auth/login", { username: user, password: pass });
  return j;
}

test("quote → commit → duplicate retry posts once", async () => {
  const login = await signIn("maria.lopez", "demo-maria");
  const [, q] = await post("/api/payments/quote", { amountCents: 5000 }, login.session.token);
  assert.equal(q.ok, true);
  assert.equal(q.quote.amount, "$50.00");
  const [s1, r1] = await post("/api/payments", { quoteToken: q.quote.token }, login.session.token);
  assert.equal(s1, 200);
  assert.equal(r1.receipt.duplicate, false);
  assert.equal(r1.customer.balanceCents, login.customer.balanceCents - 5000);
  const [, r2] = await post("/api/payments", { quoteToken: q.quote.token }, r1.session.token);
  assert.equal(r2.receipt.duplicate, true);
  assert.equal(r2.receipt.confirmation, r1.receipt.confirmation);
  assert.equal(r2.customer.balanceCents, r1.customer.balanceCents, "not charged twice");
  assert.equal(r2.customer.activity.length, 1);
});

test("a quote from before another change is refused as stale", async () => {
  const login = await signIn("priya.shah", "demo-priya");
  const t = login.session.token;
  const [, qa] = await post("/api/payments/quote", { amountCents: 1000 }, t);
  const [, qb] = await post("/api/payments/quote", { amountCents: 2000 }, t);
  const [, ra] = await post("/api/payments", { quoteToken: qa.quote.token }, t);
  const [s, rb] = await post("/api/payments", { quoteToken: qb.quote.token }, ra.session.token);
  assert.equal(s, 409);
  assert.equal(rb.reason, "quote_stale");
});

test("refusals come back as plain reasons", async () => {
  const login = await signIn("priya.shah", "demo-priya");
  const [s1, r1] = await post("/api/payments/quote", { amountCents: 50 }, login.session.token);
  assert.equal(s1, 422);
  assert.match(r1.message, /smallest payment/);
  const [s2, r2] = await post("/api/programs/quote", { program: "autopay", enroll: true }, login.session.token);
  assert.equal(s2, 422);
  assert.match(r2.message, /already enrolled/);
  const [s3] = await post("/api/payments/quote", { amountCents: 1000 });
  assert.equal(s3, 401);
});

test("program terms are masked", async () => {
  const login = await signIn("maria.lopez", "demo-maria");
  const [, q] = await post("/api/programs/quote", { program: "autopay", enroll: true }, login.session.token);
  assert.ok(q.quote.terms.some((t) => /Bank account ••4421/.test(t)));
  const [, p] = await post("/api/programs/quote", { program: "paperless", enroll: true }, login.session.token);
  assert.ok(p.quote.terms.some((t) => /m•••@example\.com/.test(t)));
  assert.ok(!JSON.stringify([q, p]).includes("maria.lopez@example.com"));
  const [, a] = await post("/api/programs/quote", { program: "outage_alerts", enroll: false }, login.session.token);
  assert.equal(a.quote.change, "Turn off");
});

test("paperless counts 12 paper bills a year", async () => {
  const login = await signIn("maria.lopez", "demo-maria");
  const [, q] = await post("/api/programs/quote", { program: "paperless", enroll: true }, login.session.token);
  const [, r] = await post("/api/programs", { quoteToken: q.quote.token }, login.session.token);
  assert.equal(r.impact.paperBills, 12);
  assert.equal(r.customer.programs.paperless, true);
});

test("quotes cannot be forged, reused across sessions or used late", () => {
  const a = verifySession(createSession({ customerId: "C-1", accountNumber: "1" }, ENV).token, ENV).session;
  const b = verifySession(createSession({ customerId: "C-1", accountNumber: "1" }, ENV).token, ENV).session;
  const q = createQuote(a, "PAY", { amountCents: 100 }, ENV);
  assert.equal(verifyQuote(q.token, "PAY", a, ENV).ok, true);
  assert.equal(verifyQuote(q.token, "PRG", a, ENV).body.reason, "invalid_quote");
  assert.equal(verifyQuote(q.token, "PAY", b, ENV).body.reason, "invalid_quote");
  const later = new Date(Date.now() + 11 * 60 * 1000);
  assert.equal(verifyQuote(q.token, "PAY", a, ENV, later).body.reason, "quote_expired");
  const forged = signPayload({ sid: a.sessionId, kind: "PAY", params: { amountCents: 1 }, base: 0, key: "x".repeat(10), exp: Date.now() + 60000 }, { SESSION_SECRET: "another-secret-0123456789" }, "quote");
  assert.equal(verifyQuote(forged, "PAY", a, ENV).body.reason, "invalid_quote");
  const sessionAsQuote = createSession({ customerId: "C-1", accountNumber: "1" }, ENV).token;
  assert.equal(verifyQuote(sessionAsQuote, "PAY", a, ENV).body.reason, "invalid_quote", "a session token is not a quote");
});

test("the ledger cannot be edited in the browser", async () => {
  const login = await signIn("james.carter", "demo-james");
  const [part, sig] = login.session.token.split(".");
  const payload = JSON.parse(Buffer.from(part, "base64url"));
  payload.led = [{ t: "PAY", id: "PMT-000001", c: 99999, d: "2026-01-01", k: "forged-key-1" }];
  const forged = `${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${sig}`;
  const r = await fetch(`${dev.webOrigin}/api/account/summary`, { headers: { Authorization: `Bearer ${forged}` } });
  assert.equal(r.status, 401);
});
