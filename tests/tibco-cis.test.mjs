import { test } from "node:test";
import assert from "node:assert/strict";
import { authenticateCustomer, getAccountSummary, getBillHistory } from "../tibco-mock/services/cis.mjs";
import authFn from "../tibco-mock/netlify/functions/esb-cis-authenticate.mjs";
import summaryFn from "../tibco-mock/netlify/functions/esb-cis-account-summary.mjs";

test("AuthenticateCustomer accepts a demo login and returns the account", () => {
  const res = authenticateCustomer({ username: "Maria.Lopez ", password: "demo-maria" });
  assert.equal(res.status.code, "0000");
  assert.equal(res.body.accountNumber, "4421002177");
});

test("AuthenticateCustomer refuses a wrong password with 4011", () => {
  const res = authenticateCustomer({ username: "maria.lopez", password: "nope" });
  assert.equal(res.status.code, "4011");
  assert.equal(res.body, null);
});

test("GetAccountSummary resolves dates against today", () => {
  const now = new Date("2026-12-07T15:00:00Z");
  const res = getAccountSummary("4421002208", now);
  assert.equal(res.status.code, "0000");
  assert.equal(res.body.account.billing.dueDate, "2026-12-19");
  assert.equal(res.body.account.collections.disconnectDate, "2026-12-16");
  const bills = getBillHistory("4421002208", now).body.bills;
  const pastDue = bills.filter((b) => b.status === "PAST_DUE");
  assert.equal(pastDue.length, 2, "James has two unpaid bills");
  assert.equal(res.body.account.billing.pastDueCents, pastDue[0].totalCents + pastDue[1].totalCents);
  assert.equal(res.body.account.billing.currentBalanceCents, res.body.account.billing.pastDueCents + bills.at(-1).totalCents);
});

test("GetAccountSummary returns 2001 for an unknown account", () => {
  assert.equal(getAccountSummary("0000000000").status.code, "2001");
});

test("CIS functions require the service key and map codes to HTTP statuses", async (t) => {
  process.env.TIBCO_SERVICE_KEY = "svc-key";
  t.after(() => delete process.env.TIBCO_SERVICE_KEY);
  const headers = { "X-Service-Key": "svc-key", "Content-Type": "application/json" };

  const noKey = await authFn(new Request("http://t/esb/cis/authenticate", { method: "POST", body: "{}" }));
  assert.equal(noKey.status, 401);

  const bad = await authFn(new Request("http://t/esb/cis/authenticate", { method: "POST", headers, body: JSON.stringify({ username: "x", password: "y" }) }));
  assert.equal(bad.status, 422);

  const found = await summaryFn(new Request("http://t/esb/cis/accounts/4421002315/summary", { headers }), { params: { accountNumber: "4421002315" } });
  assert.equal(found.status, 200);
  const missing = await summaryFn(new Request("http://t/esb/cis/accounts/1/summary", { headers }), { params: { accountNumber: "1" } });
  assert.equal(missing.status, 404);
});
