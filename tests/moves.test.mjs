// Piece 3d: moves (transfer and stop service) and the public address search.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startDev } from "../scripts/dev.mjs";
import { utilityMidnight } from "../tibco-mock/data/clock.mjs";

let dev;
before(async () => { dev = await startDev({ webPort: 58888, tibcoPort: 58889, quiet: true }); });
after(() => dev.close());

const post = (path, body, token) => fetch(`${dev.webOrigin}${path}`, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
}).then(async (r) => [r.status, await r.json()]);
const get = (path) => fetch(`${dev.webOrigin}${path}`).then(async (r) => [r.status, await r.json()]);
const signIn = async (u, p) => (await post("/api/auth/login", { username: u, password: p }))[1];

/** The utility's local date, `n` days from today. */
const day = (n) => new Date(utilityMidnight() + n * 86400000).toISOString().slice(0, 10);
/** The next Saturday at least 2 days away. */
function saturday() {
  for (let n = 2; ; n++) if (new Date(`${day(n)}T00:00:00Z`).getUTCDay() === 6) return day(n);
}

test("address search is public and shows availability without customer data", async () => {
  const [s, r] = await get("/api/addresses?q=willow");
  assert.equal(s, 200);
  assert.deepEqual(r.matches, [{ addressId: "P-2210", address: "2210 Willow Bend Ct, Sunvale", meter: "Smart meter", availableForMoveIn: true, note: "Ready for a move-in." }]);
  const [, accents] = await get("/api/addresses?q=pinon%20hollow");
  assert.equal(accents.matches[0].address, "315 Piñon Hollow Rd, Copper Creek");
  const [, taken] = await get("/api/addresses?q=1420%20cedar");
  assert.equal(taken.matches[0].availableForMoveIn, false);
  assert.ok(!JSON.stringify(taken).includes("Maria"), "no customer names");
  const [s2, short] = await get("/api/addresses?q=ab");
  assert.equal(s2, 422);
  assert.match(short.message, /at least 3 characters/);
});

test("transfer with smart meters: remote both ends, deposit waived, programs carry over, 2 truck rolls avoided", async () => {
  const login = await signIn("priya.shah", "demo-priya");
  assert.deepEqual(login.customer.moveDates, { earliest: day(1), latest: day(60) });
  const [, q] = await post("/api/moves/quote", { type: "transfer", moveDate: day(12), newAddressId: "P-2210" }, login.session.token);
  assert.equal(q.ok, true);
  assert.equal(q.quote.type, "Transfer");
  assert.match(q.quote.stop.how, /switched off remotely at 12:01 am/);
  assert.match(q.quote.start.how, /switched on remotely/);
  assert.equal(q.quote.deposit.required, false);
  assert.deepEqual(q.quote.programs.carryOver, ["AutoPay", "Paperless billing", "Outage alerts"]);
  assert.match(q.quote.finalBill.delivery, /^Emailed to p•••@example\.com$/);
  assert.ok(!JSON.stringify(q).includes("priya.shah@"), "email is masked");

  const [s, r] = await post("/api/moves", { quoteToken: q.quote.token }, login.session.token);
  assert.equal(s, 200);
  assert.match(r.receipt.confirmation, /^SO-\d{6}$/);
  assert.equal(r.impact.task, "move");
  assert.equal(r.impact.truckRolls, 2);
  assert.equal(r.customer.scheduledMove.start.address, "2210 Willow Bend Ct, Sunvale");
  assert.equal(r.customer.scheduledMove.confirmation, r.receipt.confirmation);

  const [s2, again] = await post("/api/moves/quote", { type: "stop", moveDate: day(20) }, r.session.token);
  assert.equal(s2, 422);
  assert.match(again.message, /already a move scheduled/);
});

test("legacy meter on a weekend: technician visit on Monday, deposit required, no truck rolls avoided", async () => {
  const login = await signIn("james.carter", "demo-james");
  const sat = saturday();
  const [, q] = await post("/api/moves/quote", { type: "TRANSFER", moveDate: sat, newAddressId: "P-0731" }, login.session.token);
  assert.equal(q.ok, true);
  assert.match(q.quote.stop.how, /technician .* between 8 am and 5 pm on Mon,/);
  assert.notEqual(q.quote.stop.date, sat);
  assert.equal(q.quote.deposit.required, true);
  assert.match(q.quote.deposit.amount, /^\$\d+\.00$/);
  assert.match(q.quote.finalBill.note, /not yet paid/);
  const [, r] = await post("/api/moves", { quoteToken: q.quote.token }, login.session.token);
  assert.equal(r.impact.truckRolls, 0);
});

test("stop service: final bill only, AutoPay pays it, one remote switch", async () => {
  const login = await signIn("priya.shah", "demo-priya");
  const [, q] = await post("/api/moves/quote", { type: "stop", moveDate: day(5) }, login.session.token);
  assert.equal(q.quote.start, null);
  assert.equal(q.quote.deposit, null);
  assert.ok(q.quote.programs.notes.some((n) => /AutoPay pays the final bill/.test(n)));
  const [, r] = await post("/api/moves", { quoteToken: q.quote.token }, login.session.token);
  assert.equal(r.impact.truckRolls, 1);
});

test("refusals: date window, occupied, out of area, current address, bad type", async () => {
  const login = await signIn("maria.lopez", "demo-maria");
  const t = login.session.token;
  const cases = [
    [{ type: "transfer", moveDate: day(0), newAddressId: "P-2210" }, /Choose a move date from/],
    [{ type: "transfer", moveDate: day(61), newAddressId: "P-2210" }, /Choose a move date from/],
    [{ type: "transfer", moveDate: day(5), newAddressId: "P-1105" }, /active under another customer/],
    [{ type: "transfer", moveDate: day(5), newAddressId: "X-0018" }, /outside the Southwest Valley Power service area/],
    [{ type: "transfer", moveDate: day(5), newAddressId: "P-1420" }, /your current address/],
    [{ type: "transfer", moveDate: day(5), newAddressId: "" }, /address search/],
    [{ type: "relocate", moveDate: day(5) }, /moving within our service area or stopping/],
  ];
  for (const [body, message] of cases) {
    const [s, r] = await post("/api/moves/quote", body, t);
    assert.equal(s, 422, JSON.stringify(body));
    assert.match(r.message, message);
  }
  const [s, r] = await post("/api/moves/quote", { type: "stop", moveDate: day(5) });
  assert.equal(s, 401);
  assert.equal(r.reason, "sign_in_required");
});
