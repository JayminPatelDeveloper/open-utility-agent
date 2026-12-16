// City of Sunvale Utilities (the partner site) and Southwest Valley Power's link to it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CityStore, MemoryStorage } from "../city/site/js/city-store.js";
import { CityData } from "../city/site/js/city-data.js";
import { PARTNER_ORIGINS } from "../city/site/js/partners.js";
import { TransferWindow } from "../city/site/bridge/transfer-window.js";
import { registerActions as registerBridge } from "../city/site/bridge/bridge-actions.js";
import { registerActions as registerPage } from "../city/site/site-actions.js";
import { startDev, LIVE } from "../scripts/dev.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const text = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
// Thursday, December 10, 2026, 9 pm in Sunvale (Mountain time).
const NOW = new Date("2026-12-11T04:00:00Z");
const store = () => new CityStore({ storage: new MemoryStorage(), now: () => NOW });
const signedIn = (email = "priya.shah@example.com") => {
  const s = store();
  const account = CityData.ACCOUNTS.find((a) => a.email === email);
  assert.equal(s.signIn(email, account.password).ok, true);
  return s;
};
const collect = (register) => {
  const out = {};
  register({ register: (d) => { out[d.name] = d; } });
  return out;
};

test("sign-in: the City's own login, separate passwords, masked account", () => {
  const s = store();
  assert.equal(s.signIn("priya.shah@example.com", "demo-priya").ok, false, "SWVP's password must not work here");
  assert.equal(s.signIn("", "x").field, "email");
  const ok = s.signIn("Priya.Shah@example.com ", "sunvale-priya");
  assert.equal(ok.ok, true);
  assert.equal(ok.account.account, "••0418");
  assert.equal(ok.account.email, "p•••@example.com");
  s.signOut();
  assert.equal(s.accountView(), null);
});

test("sign-in expires", () => {
  let now = NOW;
  const s = new CityStore({ storage: new MemoryStorage(), now: () => now });
  s.signIn("priya.shah@example.com", "sunvale-priya");
  now = new Date(NOW.getTime() + 9 * 3600 * 1000);
  assert.equal(s.accountView(), null);
});

test("move dates: tomorrow to 60 days, weekdays only, in Sunvale time", () => {
  const s = store();
  const d = s.moveDates();
  assert.equal(d.today, "2026-12-10");
  assert.equal(d.earliest, "2026-12-11");
  assert.equal(d.latest, "2027-02-08");
  const friday = new CityStore({ storage: new MemoryStorage(), now: () => new Date("2026-12-12T01:00:00Z") }).moveDates();
  assert.equal(friday.earliest, "2026-12-14", "tomorrow is a Saturday, so the earliest date is Monday");
  assert.match(s.dateProblem("2026-12-10"), /earliest/);
  assert.match(s.dateProblem("2027-02-09"), /60 days/);
  assert.match(s.dateProblem("2027-01-23"), /Saturday.*weekday/);
  assert.equal(s.dateProblem("2027-01-20"), "");
});

test("addresses: trash day, outside City limits, occupied homes", () => {
  const s = store();
  const willow = s.findAddress("2210 willow").matches[0];
  assert.equal(willow.trashDay, "Tuesday");
  assert.equal(willow.availableForMoveIn, true);
  const pinon = s.findAddress("pinon").matches[0];
  assert.equal(pinon.insideCityLimits, false);
  assert.match(pinon.note, /Copper Creek Water District/);
  assert.equal(s.findAddress("cedar").matches[0].availableForMoveIn, false);
  assert.equal(s.findAddress("x").ok, false);
});

test("transfer: rules, quote matches commit, deposit only with a past-due balance", () => {
  assert.equal(store().quoteTransfer({ moveDate: "2027-01-20", addressId: "A-2210" }).field, "signIn");
  const s = signedIn();
  assert.equal(s.quoteTransfer({ moveDate: "2027-01-20", addressId: "A-0512" }).field, "addressId", "same home");
  assert.match(s.quoteTransfer({ moveDate: "2027-01-20", addressId: "A-0731" }).reason, /outside City limits/);
  assert.match(s.quoteTransfer({ moveDate: "2027-01-20", addressId: "A-1420" }).reason, /still active/);
  const quote = s.quoteTransfer({ moveDate: "2027-01-20", addressId: "A-2210" });
  assert.equal(quote.ok, true);
  assert.equal(quote.quote.deposit, "None");
  assert.equal(quote.quote.transferFee, "$15.00");
  assert.equal(quote.quote.firstPickup, "Tuesday, January 26, 2027");
  const done = s.transfer({ moveDate: "2027-01-20", addressId: "A-2210" });
  assert.equal(done.ok, true);
  assert.match(done.receipt.confirmation, /^TR-\d{4}$/);
  assert.equal(s.accountView().scheduledTransfer.confirmation, done.receipt.confirmation);
  assert.match(s.quoteTransfer({ moveDate: "2027-01-21", addressId: "A-0640" }).reason, /already scheduled/);
  // The new home is now taken for everyone using this browser's City data.
  assert.equal(s.findAddress("2210 willow").matches[0].availableForMoveIn, false);
  const james = signedIn("james.carter@example.com");
  assert.equal(james.quoteTransfer({ moveDate: "2027-01-20", addressId: "A-0640" }).quote.deposit, "$75.00");
});

test("bridge: one public read and one write window, for named partners only", () => {
  const shared = collect(registerBridge);
  assert.deepEqual(Object.keys(shared).sort(), ["get_city_services", "move_city_services"]);
  for (const action of Object.values(shared)) {
    assert.equal(action.availability, "bridge");
    assert.deepEqual([...action.callerOrigins], [...PARTNER_ORIGINS]);
    assert.ok(!action.callerOrigins.includes("*"));
    assert.ok(action.callerOrigins.every((o) => o.startsWith("https://")), "no local origins in the repository");
  }
  const write = shared.move_city_services;
  assert.equal(write.effect, "irreversible");
  assert.equal(write.confirmsInWindow, true);
  assert.deepEqual(Object.keys(write.inputSchema.properties), ["moveDate"], "the agent gives only the date");
  assert.match(write.description, /never ask for City login details, account numbers or addresses/);
  assert.match(write.description, /even if it looks wrong/);
  assert.equal(shared.get_city_services.effect, "read");
  // The page's own read has the same name and input.
  const page = collect(registerPage);
  assert.deepEqual(page.get_city_services.inputSchema, shared.get_city_services.inputSchema);
  assert.equal(page.move_city_services, undefined, "the write is shared through the bridge only");
});

test("bridge: a wrong date never stops the move; the window shows why and the visitor picks another", () => {
  const s = store();
  assert.deepEqual(TransferWindow.initialDate(s, "2027-01-20"), { moveDate: "2027-01-20", note: "" });
  const lastYear = TransferWindow.initialDate(s, "2026-01-20");
  assert.equal(lastYear.moveDate, "2026-01-20");
  assert.match(lastYear.note, /needs a change: The earliest move date/);
  assert.match(TransferWindow.initialDate(s, "2027-01-23").note, /Saturday.*weekday/);
  assert.deepEqual(TransferWindow.initialDate(s, "soon"), { moveDate: "", note: "The requested date needs a change: Give the move date as a calendar date." });
});

test("bridge: the calling assistant gets no account, email or address", () => {
  const s = signedIn();
  const { receipt } = s.transfer({ moveDate: "2027-01-20", addressId: "A-2210" });
  const described = JSON.stringify(TransferWindow.describe(receipt));
  for (const secret of ["Juniper", "Willow", "0418", "SV-", "example.com", "Priya", "Shah"]) {
    assert.ok(!described.includes(secret), `result must not include ${secret}`);
  }
  assert.match(described, /TR-\d{4}/);
});

test("manifests: every shared and page action is an agent tool; the City network is built", () => {
  const manifest = json("../city/site/agent-manifest.json");
  const tools = manifest.actions.agentTools;
  for (const name of [...Object.keys(collect(registerPage)), ...Object.keys(collect(registerBridge))]) {
    assert.ok(tools.includes(name), `${name} in agentTools`);
  }
  const network = json("../city/site/city_of_sunvale_utilities.network.json");
  assert.ok(JSON.stringify(network).includes("sunvale_utilities_desk"));
  assert.match(text("../city/site/city_of_sunvale_utilities.hocon"), /Never ask for, accept or repeat a City login/);
});

test("SWVP calls the City after consent, and its proxy serves the City's assistant", () => {
  const manifest = json("../web/site/agent-manifest.json");
  assert.ok(manifest.allowed_peers.includes(LIVE.city));
  assert.equal(manifest.peer_policy.mode, "closed");
  const hocon = text("../web/site/southwest_valley_power.hocon");
  const url = `${LIVE.city}/city_of_sunvale_utilities`;
  assert.ok(hocon.includes(`"${url}": "City of Sunvale Utilities"`), "link label");
  const network = json("../web/site/southwest_valley_power.network.json");
  const desk = network.tools.find((tool) => tool.name === "swvp_service_desk");
  assert.ok(desk.tools.includes(url), "partner tool");
  const orders = network.tools.find((tool) => tool.name === "swvp_service_orders");
  assert.ok(orders.tools.includes("website_request_move"), "the service orders specialist lists the move (toolbox agents)");
  assert.ok(desk.tools.includes("swvp_service_orders"), "the desk hands moves to it, then calls partners itself");
  assert.ok(network.tools.some((tool) => tool.toolbox === "website_request_move"), "toolbox agent in the network file");
  assert.ok(hocon.includes("{partner_rules}"));
  assert.match(hocon, /never put names, emails, phone numbers or booking codes in a request/i);
  assert.match(hocon, /Never add a date, address, name or account/);
  assert.match(hocon, /go to them privately/);
  assert.match(text("../web/wrapper/llm.mjs"), /"City of Sunvale Utilities"/);
});

let dev;
before(async () => { dev = await startDev({ webPort: 38788, tibcoPort: 38789, quiet: true }); });
after(async () => { await dev?.close(); });

test("local dev: each site is served with the other's local address", async () => {
  assert.equal(dev.cityOrigin, "http://localhost:38790");
  const partners = await (await fetch("http://127.0.0.1:38790/js/partners.js")).text();
  assert.ok(partners.includes(`"${LIVE.swvp}"`) && partners.includes(`"${dev.webOrigin}"`));
  const network = await (await fetch(`${dev.webOrigin}/southwest_valley_power.network.json`)).text();
  assert.ok(network.includes(`${dev.cityOrigin}/city_of_sunvale_utilities`));
  assert.ok(!network.includes(LIVE.city));
  const cors = await fetch("http://127.0.0.1:38790/city_of_sunvale_utilities.network.json");
  assert.equal(cors.headers.get("access-control-allow-origin"), "*");
});

test("private context: the City window fills in what the calling site shared, and nothing else", () => {
  const definition = TransferWindow.definition();
  assert.deepEqual(definition.slyData, { reads: ["new_home_address", "move_date"] });
  assert.deepEqual(definition.inputSchema.required, undefined, "no date is needed from the model");
  const s = store();
  const shared = TransferWindow.initialState(s, {}, {
    callerOrigin: "https://southwest-valley-power.netlify.app",
    slyData: { new_home_address: "2210 Willow Bend Ct, Sunvale", move_date: "2027-01-20" },
  });
  assert.equal(shared.addressId, "A-2210", "the shared address picks the one City address");
  assert.equal(shared.moveDate, "2027-01-20");
  assert.equal(shared.dateNote, "");
  assert.deepEqual(shared.shared, { address: "2210 Willow Bend Ct, Sunvale", date: "2027-01-20" });
  assert.equal(shared.caller, "southwest-valley-power.netlify.app");
  // A shared date wins over one the model wrote; nothing shared falls back to the request.
  assert.equal(TransferWindow.initialState(s, { moveDate: "2026-01-20" }, { slyData: { move_date: "2027-01-20" } }).moveDate, "2027-01-20");
  const plain = TransferWindow.initialState(s, { moveDate: "2027-01-20" }, {});
  assert.equal(plain.shared, null);
  assert.equal(plain.addressId, "");
  assert.equal(plain.moveDate, "2027-01-20");
  // An address outside City limits is shown for the visitor to fix, never picked.
  const outside = TransferWindow.initialState(s, {}, { slyData: { new_home_address: "731 Quail Run Ave, Copper Creek" } });
  assert.equal(outside.addressId, "");
  assert.equal(outside.addressText, "731 Quail Run Ave, Copper Creek");
});

