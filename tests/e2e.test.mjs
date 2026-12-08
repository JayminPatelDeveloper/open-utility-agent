// End to end over HTTP: starts both tiers with scripts/dev.mjs on spare ports and checks
// page → wrapper (/api/*) → mock TIBCO (/esb/*).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startDev } from "../scripts/dev.mjs";

let dev;
before(async () => { dev = await startDev({ webPort: 18888, tibcoPort: 18889, quiet: true }); });
after(() => dev.close());

const post = (path, body) => fetch(`${dev.webOrigin}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("the page, the wrapper and the mock TIBCO work together", async () => {
  const page = await fetch(`${dev.webOrigin}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Southwest Valley Power/);

  const health = await (await fetch(`${dev.webOrigin}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.tiers.tibco.status, "up");

  const direct = await fetch(`${dev.tibcoOrigin}/esb/ping`);
  assert.equal(direct.status, 401, "mock TIBCO refuses callers without the service key");
  assert.equal((await fetch(`${dev.webOrigin}/nope.html`)).status, 404);
});

test("sign in, read my account, and refuse bad or missing sessions", async () => {
  const bad = await post("/api/auth/login", { username: "maria.lopez", password: "wrong" });
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).reason, "invalid_credentials");

  const empty = await post("/api/auth/login", {});
  assert.equal(empty.status, 400);

  const good = await post("/api/auth/login", { username: "james.carter", password: "demo-james" });
  assert.equal(good.status, 200);
  const login = await good.json();
  assert.equal(login.customer.name, "James C.");
  assert.ok(login.session.token);

  const mine = await fetch(`${dev.webOrigin}/api/account/summary`, { headers: { Authorization: `Bearer ${login.session.token}` } });
  assert.equal(mine.status, 200);
  const summary = await mine.json();
  assert.equal(summary.customer.account, "••2208");
  assert.ok(summary.customer.pastDueCents > 0);
  assert.match(summary.customer.pastDue, /^\$\d+\.\d\d$/);

  const bills = await fetch(`${dev.webOrigin}/api/bills`, { headers: { Authorization: `Bearer ${login.session.token}` } });
  assert.equal(bills.status, 200);
  const b = await bills.json();
  assert.equal(b.history.length, 13);
  assert.equal(b.latest.status, "Due");
  assert.ok(b.explanation.drivers.length >= 2);
  assert.equal(b.explanation.budgetBilling.eligible, false, "past due blocks budget billing");
  assert.equal((await fetch(`${dev.webOrigin}/api/bills`)).status, 401);

  const none = await fetch(`${dev.webOrigin}/api/account/summary`);
  assert.equal(none.status, 401);
  assert.equal((await none.json()).reason, "sign_in_required");

  const forged = await fetch(`${dev.webOrigin}/api/account/summary`, { headers: { Authorization: `Bearer ${login.session.token}x` } });
  assert.equal(forged.status, 401);
});

test("the public agent files carry the agentic-web headers", async () => {
  const manifest = await fetch(`${dev.webOrigin}/agent-manifest.json`);
  assert.equal(manifest.status, 200);
  assert.equal(manifest.headers.get("access-control-allow-origin"), "*");
  const network = await fetch(`${dev.webOrigin}/southwest_valley_power.network.json`);
  assert.equal(network.headers.get("access-control-allow-origin"), "*");
  const worker = await fetch(`${dev.webOrigin}/runtime/sandbox-worker.js`);
  assert.match(worker.headers.get("content-security-policy"), /default-src 'none'/);
  const api = await fetch(`${dev.webOrigin}/api/health`);
  assert.equal(api.headers.get("access-control-allow-origin"), null, "no CORS on business endpoints");
});
