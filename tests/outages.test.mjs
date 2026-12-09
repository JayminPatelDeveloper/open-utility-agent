// Piece 3e: outage list, status by address and outage reports.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startDev } from "../scripts/dev.mjs";

let dev;
before(async () => { dev = await startDev({ webPort: 18988, tibcoPort: 18989, quiet: true }); });
after(() => dev.close());

const call = (path, { body, token } = {}) => fetch(`${dev.webOrigin}${path}`, {
  method: body ? "POST" : "GET",
  headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}).then(async (r) => [r.status, await r.json()]);
const signIn = async (u, p) => (await call("/api/auth/login", { body: { username: u, password: p } }))[1];

test("the outage list is public: one active outage and one planned", async () => {
  const [s, r] = await call("/api/outages");
  assert.equal(s, 200);
  assert.equal(r.active[0].outageId, "OUT-2041");
  assert.equal(r.active[0].area, "Copper Creek");
  assert.match(r.active[0].estimatedRestoration, /\d:\d\d (am|pm)$/);
  assert.match(r.planned[0].when, /9:00 am to 11:00 am$/);
});

test("status by address: known outage, none, no service, out of area", async () => {
  const [, copper] = await call("/api/outages/status?addressId=P-1105");
  assert.equal(copper.activeOutage.outageId, "OUT-2041");
  assert.match(copper.summary, /known outage/);
  assert.equal(copper.yourAddress, false);
  const [, cedar] = await call("/api/outages/status?addressId=P-1420");
  assert.equal(cedar.activeOutage, null);
  assert.equal(cedar.summary, "No known outage at this address right now.");
  const [, vacant] = await call("/api/outages/status?addressId=P-2210");
  assert.equal(vacant.hasService, false);
  const [s, away] = await call("/api/outages/status?addressId=X-0018");
  assert.equal(s, 422);
  assert.match(away.message, /outside the Southwest Valley Power service area/);
  const [s2] = await call("/api/outages/status");
  assert.equal(s2, 422, "an anonymous visitor must give an address");
});

test("signed in: own address by default, planned outage shown", async () => {
  const login = await signIn("james.carter", "demo-james");
  const [, r] = await call("/api/outages/status", { token: login.session.token });
  assert.equal(r.address, "88 Mesa View Dr, Sunvale");
  assert.equal(r.yourAddress, true);
  assert.equal(r.planned[0].outageId, "PLN-3307");
});

test("Maria's smart meter has power: breaker advice, no crew, 1 truck roll avoided; then a breaker-checked report", async () => {
  const login = await signIn("maria.lopez", "demo-maria");
  const [, r] = await call("/api/outages/report", { body: { requestId: "maria-report-1" }, token: login.session.token });
  assert.equal(r.report.outcome, "meter_has_power");
  assert.equal(r.report.crewSent, false);
  assert.equal(r.report.nextSteps.length, 3);
  assert.equal(r.impact.truckRolls, 1);
  assert.equal(r.customer.activity.at(-1).task, "outage_report");

  const [, again] = await call("/api/outages/report", { body: { requestId: "maria-report-2" }, token: r.session.token });
  assert.equal(again.report.duplicate, true, "the same advice, not a second check");

  const [, checked] = await call("/api/outages/report", { body: { breakerChecked: true, requestId: "maria-report-3" }, token: r.session.token });
  assert.equal(checked.report.outcome, "customer_side");
  assert.match(checked.report.reference, /^INC-\d{6}$/);
  assert.match(checked.report.message, /service charge may apply/);

  const [, status] = await call("/api/outages/status", { token: checked.session.token });
  assert.equal(status.yourReport.reference, checked.report.reference);
});

test("James's standard meter: a new ticket; reporting twice returns the same ticket", async () => {
  const login = await signIn("james.carter", "demo-james");
  const [, r] = await call("/api/outages/report", { body: { requestId: "james-report-1" }, token: login.session.token });
  assert.equal(r.report.outcome, "new");
  assert.equal(r.report.crewSent, true);
  assert.equal(r.impact.truckRolls, 0);
  const [, again] = await call("/api/outages/report", { body: { requestId: "james-report-2" }, token: r.session.token });
  assert.equal(again.report.duplicate, true);
  assert.equal(again.report.reference, r.report.reference);
});

test("anonymous reports: merged into the known outage, hazard first, no meter check, refusals", async () => {
  const [, merged] = await call("/api/outages/report", { body: { addressId: "P-1105", requestId: "anon-report-1" } });
  assert.equal(merged.report.outcome, "merged");
  assert.equal(merged.report.linkedOutage.outageId, "OUT-2041");
  assert.equal(merged.session, undefined);

  const [, hazard] = await call("/api/outages/report", { body: { addressId: "P-1105", hazard: true, requestId: "anon-report-2" } });
  assert.equal(hazard.report.outcome, "hazard");
  assert.equal(hazard.report.priority, "Emergency");
  assert.match(hazard.report.message, /^Stay at least 35 feet away/);

  const [, cedar] = await call("/api/outages/report", { body: { addressId: "P-1420", requestId: "anon-report-3" } });
  assert.equal(cedar.report.outcome, "new", "no meter check for an anonymous visitor");
  assert.match(cedar.report.message, /only the customer signed in at this address can have it checked/);
  assert.ok(!JSON.stringify(cedar).includes("Maria"));

  const [s, vacant] = await call("/api/outages/report", { body: { addressId: "P-2210" } });
  assert.equal(s, 422);
  assert.match(vacant.message, /no active service/);
});
