import { test } from "node:test";
import assert from "node:assert/strict";
import { priceUsage, buildBills, TARIFF } from "../tibco-mock/data/billing.mjs";
import { getBillHistory } from "../tibco-mock/services/cis.mjs";
import { explainBills } from "../web/wrapper/billing.mjs";

const NOW = new Date("2026-12-07T20:00:00Z");

test("winter tier pricing", () => {
  const p = priceUsage(895, 11);
  assert.equal(p.season, "winter");
  assert.deepEqual(p.energyBlocks.map((b) => b.kwh), [600, 295]);
  const energy = Math.round(600 * 10.4) + Math.round(295 * 11.8);
  const fuel = Math.round(895 * TARIFF.fuelAdjustmentCentsPerKwh);
  const subtotal = 800 + energy + fuel;
  assert.equal(p.totalCents, subtotal + Math.round(subtotal * TARIFF.taxRate));
  assert.equal(p.lineItems.reduce((s, l) => s + l.cents, 0), p.totalCents, "line items add up");
});

test("summer has three tiers", () => {
  const p = priceUsage(1000, 7);
  assert.equal(p.season, "summer");
  assert.deepEqual(p.energyBlocks.map((b) => b.kwh), [450, 450, 100]);
});

test("13 contiguous bills ending with an open bill", () => {
  const bills = buildBills("4421002177", { lastBillIssuedDaysAgo: 6, unpaidPreviousBills: 0 }, NOW);
  assert.equal(bills.length, 13);
  assert.equal(bills.at(-1).status, "OPEN");
  assert.equal(bills.at(-1).issueDate, "2026-12-01");
  assert.equal(bills.at(-1).dueDate, "2026-12-22");
  for (let i = 1; i < bills.length; i++) {
    const gap = (Date.parse(bills[i].periodStart) - Date.parse(bills[i - 1].periodEnd)) / 86400000;
    assert.equal(gap, 1, "periods follow each other with no gap");
  }
});

test("Maria's explanation: longer period, colder weather, more use, higher tier", () => {
  const h = getBillHistory("4421002177", NOW).body;
  const e = explainBills(h.bills, h.tariff, h.programs, h.budgetBillingOffer);
  assert.ok(e.change.amountCents > 0);
  const byKey = Object.fromEntries(e.drivers.map((d) => [d.key, d]));
  assert.match(byKey.days.detail, /33 days, 4 more/);
  assert.match(byKey.weather.title, /Colder than normal/);
  assert.ok(byKey.usage.estimatedImpactCents > 0);
  assert.ok(byKey.tier.estimatedImpactCents > 0);
  const estimated = byKey.days.estimatedImpactCents + byKey.usage.estimatedImpactCents;
  assert.ok(Math.abs(estimated - e.change.amountCents) < e.change.amountCents * 0.25, "estimates roughly add up to the change");
  assert.equal(e.budgetBilling.eligible, true);
  assert.match(e.budgetBilling.estimatedMonthlyAmount, /^\$\d+\.00$/);
});

test("budget billing is not offered with a past-due balance (the rule is CIS's)", () => {
  const h = getBillHistory("4421002208", NOW).body;
  const e = explainBills(h.bills, h.tariff, h.programs, h.budgetBillingOffer);
  assert.equal(e.budgetBilling.eligible, false);
  assert.match(e.budgetBilling.note, /past-due/);
});
