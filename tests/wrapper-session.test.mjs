import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, verifySession, requireSession } from "../web/wrapper/session.mjs";
import { maskTail, money, toAccountSummary } from "../web/wrapper/masking.mjs";
import { getAccountSummary } from "../tibco-mock/services/cis.mjs";

const ENV = { SESSION_SECRET: "test-secret-0123456789abcdef" };
const WHO = { customerId: "C-100021", accountNumber: "4421002177" };

test("a session token round-trips", () => {
  const s = createSession(WHO, ENV);
  const check = verifySession(s.token, ENV);
  assert.equal(check.ok, true);
  assert.equal(check.session.accountNumber, "4421002177");
  assert.equal(check.session.sessionId, s.sessionId);
});

test("a changed token is refused", () => {
  const { token } = createSession(WHO, ENV);
  const [payload, sig] = token.split(".");
  const other = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url")), acct: "4421002208" })).toString("base64url");
  assert.deepEqual(verifySession(`${other}.${sig}`, ENV), { ok: false, reason: "invalid" });
  assert.deepEqual(verifySession(token, { SESSION_SECRET: "another-secret-0123456789" }), { ok: false, reason: "invalid" });
  assert.deepEqual(verifySession("garbage", ENV), { ok: false, reason: "invalid" });
});

test("an expired token is refused with a sign-in message", () => {
  const { token } = createSession(WHO, ENV, new Date("2026-01-01T00:00:00Z"));
  assert.deepEqual(verifySession(token, ENV, new Date("2026-01-02T00:00:01Z")), { ok: false, reason: "expired" });
  const r = requireSession(ENV, null);
  assert.equal(r.status, 401);
  assert.equal(r.body.reason, "sign_in_required");
});

test("sessions need a secret", () => {
  assert.throws(() => createSession(WHO, {}), /SESSION_SECRET/);
});

test("masking keeps only what the page and agent may see", () => {
  assert.equal(maskTail("4421002177"), "••2177");
  assert.equal(money(18942), "$189.42");
  const summary = toAccountSummary(getAccountSummary("4421002208").body);
  assert.equal(summary.name, "James C.");
  assert.equal(summary.account, "••2208");
  assert.equal(summary.paymentMethod, "Bank account ••7310");
  assert.equal(summary.smartMeter, false);
  assert.ok(summary.disconnectNotice?.scheduledDate);
  const text = JSON.stringify(summary);
  for (const secret of ["4421002208", "5520007310", "000000017", "j.carter@example.com", "555-0102", "EM-10427731", "C-100022", "Carter"]) {
    assert.ok(!text.includes(secret), `summary must not contain ${secret}`);
  }
});
