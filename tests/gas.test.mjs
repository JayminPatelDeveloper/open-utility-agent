// Desert Peak Gas (the second partner site) and Southwest Valley Power's link to it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GasStore, MemoryStorage } from "../gas/site/js/gas-store.js";
import { GasData } from "../gas/site/js/gas-data.js";
import { PARTNER_ORIGINS } from "../gas/site/js/partners.js";
import { ServiceWindow } from "../gas/site/bridge/service-window.js";
import { registerActions as registerBridge } from "../gas/site/bridge/bridge-actions.js";
import { registerActions as registerPage } from "../gas/site/site-actions.js";
import { startDev, LIVE } from "../scripts/dev.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const text = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
// Thursday, December 10, 2026, 9 pm in Sunvale (Mountain time).
const NOW = new Date("2026-12-11T04:00:00Z");
const store = () => new GasStore({ storage: new MemoryStorage(), now: () => NOW });
const signedIn = (email = "priya.shah@example.com") => {
  const s = store();
  const account = GasData.ACCOUNTS.find((a) => a.email === email);
  assert.equal(s.signIn(email, account.password).ok, true);
  return s;
};
const collect = (register) => {
  const out = {};
  register({ register: (d) => { out[d.name] = d; } });
  return out;
};

test("gas sign-in: its own login, separate from SWVP's and the City's", () => {
  const s = store();
  assert.equal(s.signIn("priya.shah@example.com", "demo-priya").ok, false, "SWVP's password must not work here");
  assert.equal(s.signIn("priya.shah@example.com", "sunvale-priya").ok, false, "the City's password must not work here");
  const ok = s.signIn("priya.shah@example.com", "desertpeak-priya");
  assert.equal(ok.ok, true);
  assert.equal(ok.account.account, "••1204");
  assert.deepEqual(ok.account.services, ["Natural gas"]);
});

test("gas moves: weekdays, a turn-on appointment, service area, deposit rule, same move same number", () => {
  const s = signedIn();
  assert.equal(s.quoteTransfer({ moveDate: "2027-01-20", addressId: "G-2210" }).field, "appointment", "an appointment is required");
  assert.match(s.quoteTransfer({ moveDate: "2027-01-23", addressId: "G-2210", appointment: "AM" }).reason, /Saturday.*Monday to Friday/);
  assert.match(s.quoteTransfer({ moveDate: "2027-01-20", addressId: "G-0018", appointment: "AM" }).reason, /outside our service area.*propane/);
  assert.match(s.quoteTransfer({ moveDate: "2027-01-20", addressId: "G-1420", appointment: "AM" }).reason, /still active/);
  const copper = s.quoteTransfer({ moveDate: "2027-01-20", addressId: "G-0731", appointment: "PM" });
  assert.equal(copper.ok, true, "Copper Creek has gas, unlike City water");
  const quote = s.quoteTransfer({ moveDate: "2027-01-20", addressId: "G-2210", appointment: "AM" }).quote;
  assert.equal(quote.connectionFee, "$35.00");
  assert.equal(quote.deposit, "None");
  assert.match(quote.newHome, /adult \(18 or older\) must be home/);
  assert.equal(quote.appointmentText, "Wednesday, January 20, 2027, 8 am to 12 pm");
  const done = s.transfer({ moveDate: "2027-01-20", addressId: "G-2210", appointment: "AM" });
  assert.match(done.receipt.confirmation, /^GS-\d{4}$/);
  assert.equal(signedIn().transfer({ moveDate: "2027-01-20", addressId: "G-2210", appointment: "AM" }).receipt.confirmation, done.receipt.confirmation);
  assert.match(s.quoteTransfer({ moveDate: "2027-01-21", addressId: "G-0640", appointment: "AM" }).reason, /already scheduled/);
  const james = signedIn("james.carter@example.com");
  assert.equal(james.quoteTransfer({ moveDate: "2027-01-20", addressId: "G-0640", appointment: "PM" }).quote.deposit, "$100.00");
});

test("gas bridge: one public read and one write window, for named partners only", () => {
  const shared = collect(registerBridge);
  assert.deepEqual(Object.keys(shared).sort(), ["get_gas_services", "move_gas_service"]);
  for (const action of Object.values(shared)) {
    assert.equal(action.availability, "bridge");
    assert.deepEqual([...action.callerOrigins], [...PARTNER_ORIGINS]);
    assert.ok(action.callerOrigins.every((o) => o.startsWith("https://")), "no local origins in the repository");
  }
  const write = shared.move_gas_service;
  assert.equal(write.effect, "irreversible");
  assert.equal(write.confirmsInWindow, true);
  assert.deepEqual(write.slyData, { reads: ["new_home_address", "move_date"] });
  assert.equal(write.inputSchema.required, undefined, "no date is needed from the model");
  const page = collect(registerPage);
  assert.deepEqual(page.get_gas_services.inputSchema, shared.get_gas_services.inputSchema);
  assert.equal(page.move_gas_service, undefined, "the write is shared through the bridge only");
});

test("gas window: fills in what SWVP shared privately; returns no account, email or address", () => {
  const s = store();
  const state = ServiceWindow.initialState(s, {}, {
    callerOrigin: "https://southwest-valley-power.netlify.app",
    slyData: { new_home_address: "2210 Willow Bend Ct, Sunvale", move_date: "2027-01-20" },
  });
  assert.equal(state.addressId, "G-2210");
  assert.equal(state.moveDate, "2027-01-20");
  assert.deepEqual(state.shared, { address: "2210 Willow Bend Ct, Sunvale", date: "2027-01-20" });
  const outside = ServiceWindow.initialState(s, {}, { slyData: { new_home_address: "18 Ridgeline Trl, Alta Pines" } });
  assert.equal(outside.addressId, "", "an address outside the service area is never picked");
  const { receipt } = signedIn().transfer({ moveDate: "2027-01-20", addressId: "G-2210", appointment: "PM" });
  const described = JSON.stringify(ServiceWindow.describe(receipt));
  for (const secret of ["Juniper", "Willow", "1204", "DP-", "example.com", "Priya", "Shah"]) {
    assert.ok(!described.includes(secret), `result must not include ${secret}`);
  }
  assert.match(described, /GS-\d{4}/);
  assert.match(described, /12 pm to 4 pm/);
});

test("gas manifests and network: every action is an agent tool; the network is built", () => {
  const manifest = json("../gas/site/agent-manifest.json");
  for (const name of [...Object.keys(collect(registerPage)), ...Object.keys(collect(registerBridge))]) {
    assert.ok(manifest.actions.agentTools.includes(name), `${name} in agentTools`);
  }
  assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
  const network = json("../gas/site/desert_peak_gas.network.json");
  const desk = network.tools.find((tool) => tool.name === "desert_peak_gas_desk");
  assert.ok(desk.tools.includes("website_move_gas_service"));
  assert.match(text("../gas/site/desert_peak_gas.hocon"), /smells gas/);
});

test("SWVP calls the gas company after consent, and its proxy serves the gas assistant", () => {
  const manifest = json("../web/site/agent-manifest.json");
  assert.ok(manifest.allowed_peers.includes(LIVE.gas));
  const network = json("../web/site/southwest_valley_power.network.json");
  const desk = network.tools.find((tool) => tool.name === "swvp_service_desk");
  assert.ok(desk.tools.includes(`${LIVE.gas}/desert_peak_gas`), "partner tool");
  assert.match(text("../web/wrapper/llm.mjs"), /"Desert Peak Gas"/);
});

let dev;
before(async () => { dev = await startDev({ webPort: 38888, tibcoPort: 38889, quiet: true }); });
after(async () => { await dev?.close(); });

test("local dev: the gas site is its own origin and lists the local SWVP", async () => {
  assert.equal(dev.gasOrigin, "http://localhost:38891");
  const partners = await (await fetch("http://127.0.0.1:38891/js/partners.js")).text();
  assert.ok(partners.includes(`"${LIVE.swvp}"`) && partners.includes(`"${dev.webOrigin}"`));
  const network = await (await fetch(`${dev.webOrigin}/southwest_valley_power.network.json`)).text();
  assert.ok(network.includes(`${dev.gasOrigin}/desert_peak_gas`));
  assert.ok(!network.includes(LIVE.gas));
  const cors = await fetch("http://127.0.0.1:38891/desert_peak_gas.network.json");
  assert.equal(cors.headers.get("access-control-allow-origin"), "*");
});
