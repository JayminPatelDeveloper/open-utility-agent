// The Impact page's yearly projection: from the assumptions only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ImpactModel } from "../web/site/js/impact-model.js";

test("yearly projection: contact center, field visits and paper, from the assumptions", () => {
  const m = new ImpactModel();
  const p = m.projection();
  assert.equal(p.contacts, 90000);
  assert.equal(p.hours, 10313);
  assert.equal(Math.round(p.dollars), 680625);
  assert.equal(p.truckRolls, 12000 * 0.7 * 2 + 3000);
  assert.equal(p.fieldDollars, p.truckRolls * 175);
  assert.equal(p.paperBills, 72000);
  assert.equal(Math.round(p.totalDollars), Math.round(p.dollars + p.fieldDollars + p.paperDollars));
});

test("the projection ignores this session's tasks and follows edited assumptions", () => {
  const m = new ImpactModel();
  const before = m.projection();
  m.record({ task: "move", truckRolls: 2 });
  assert.deepEqual(m.projection(), before);
  assert.equal(m.setAssumption("smartMeterShare", 2), true);
  assert.equal(m.assumptions.smartMeterShare, 1, "shares are capped at 1");
  assert.equal(m.setAssumption("meterChecksPerYear", -1), false);
  assert.equal(m.projection().truckRolls, 12000 * 1 * 2 + 3000);
  m.resetAssumptions();
  assert.deepEqual(m.projection(), before);
});
