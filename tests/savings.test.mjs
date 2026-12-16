// Savings advisor (Time-of-Day rate by appliance) and due date extensions: the mock
// systems' rules and the wrapper's customer-facing views.

import { test } from "node:test";
import assert from "node:assert/strict";
import { extensionOffer, getAccountSummary, getSavingsAnalysis, postArrangement, postExtension, quoteExtension, quoteProgramChange, accountState } from "../tibco-mock/services/cis.mjs";
import { CUSTOMERS } from "../tibco-mock/data/customers.mjs";
import { savingsView } from "../web/wrapper/savings.mjs";
import { extensionView } from "../web/wrapper/masking.mjs";
import { impactOf } from "../web/wrapper/ledger.mjs";

// Monday, December 14, 2026, 10 am in Sunvale.
const NOW = new Date("2026-12-14T17:00:00Z");
const MARIA = "4421002177";
const JAMES = "4421002208";
const PRIYA = "4421002315";

test("savings: Time-of-Day costs more as used now, less with the tips (Maria)", () => {
  const a = getSavingsAnalysis(MARIA, NOW).body;
  assert.equal(a.smartMeter, true);
  assert.ok(a.year.todNowCents > a.year.rs1Cents, "without changes TOD costs more");
  assert.ok(a.year.todShiftedCents < a.year.rs1Cents, "with the tips TOD costs less");
  const laundry = a.latestBill.appliances.find((x) => /Laundry/.test(x.label));
  assert.equal(laundry.canShift, true);
  assert.ok(laundry.todShiftedCents < laundry.rs1Cents && laundry.rs1Cents < laundry.todNowCents);
  assert.match(laundry.tip, /after 10 pm/);
  const sum = a.latestBill.appliances.reduce((s, x) => s + x.rs1Cents, 0);
  assert.ok(Math.abs(a.latestBill.rs1Cents - sum - 852) < 10, "appliances plus the fixed charge add up to the bill");
});

test("savings view: a verdict with dollars, top tips biggest first, and the switch offered", () => {
  const v = savingsView(getSavingsAnalysis(MARIA, NOW).body);
  assert.equal(v.recommendSwitch, true);
  assert.match(v.verdict, /could save you about \$\d+\.\d\d a year/);
  assert.match(v.verdict, /cost about \$\d+\.\d\d a year more/);
  assert.equal(v.topTips.length, 3);
  assert.match(v.topTips[0], /^Water heater: about \$/);
  assert.ok(v.appliances.some((x) => /Laundry/.test(x.name) && /after 10 pm/.test(x.tip)));
  assert.equal(v.timeOfDayRate.periods.length, 3);
});

test("savings: an electric car makes the biggest saving (Priya); a standard meter cannot switch (James)", () => {
  const priya = savingsView(getSavingsAnalysis(PRIYA, NOW).body);
  assert.match(priya.topTips[0], /^Electric car charging/);
  assert.equal(priya.recommendSwitch, true);
  const james = savingsView(getSavingsAnalysis(JAMES, NOW).body);
  assert.equal(james.canSwitch, false);
  assert.match(james.verdict, /needs a smart meter/);
  assert.equal(quoteProgramChange(JAMES, { program: "TIME_OF_DAY", enroll: true }, [], NOW).status.code, "3203");
  const ok = quoteProgramChange(MARIA, { program: "TIME_OF_DAY", enroll: true }, [], NOW);
  assert.equal(ok.status.code, "0000");
  assert.match(ok.body.terms.startsWith, /^the billing period that starts \d{4}-\d{2}-\d{2}$/);
  assert.ok(ok.body.effectiveDate > "2026-12-14", "a rate change starts with the next billing period, not today");
  assert.equal(impactOf({ t: "PRG", p: "TIME_OF_DAY", e: true }, {}).task, "rate_plan");
});

test("savings: once Time-of-Day is chosen, the advice says so and offers no switch", () => {
  const ledger = [{ t: "PRG", id: "PRG-1", p: "TIME_OF_DAY", e: true, d: "2026-12-14", k: "key-12345" }];
  const v = savingsView(getSavingsAnalysis(MARIA, NOW, ledger).body);
  assert.equal(v.alreadyOnTimeOfDay, true);
  assert.equal(v.canSwitch, false);
  assert.match(getAccountSummary(MARIA, NOW, ledger).body.account.programs.TIME_OF_DAY ? "on" : "off", /on/);
});

test("extension: a bill not yet past due can move up to 10 days, once; past due gets an arrangement instead", () => {
  const maria = getAccountSummary(MARIA, NOW).body.account;
  assert.equal(maria.extensionOffer.eligible, true);
  const due = maria.billing.dueDate;
  const latest = maria.extensionOffer.latestDate;
  assert.equal((Date.parse(latest) - Date.parse(due)) / 86400000, 10);
  assert.equal(quoteExtension(MARIA, { newDueDate: due }, [], NOW).status.code, "3603", "must be later than the due date");
  const tooLate = new Date(Date.parse(latest) + 86400000).toISOString().slice(0, 10);
  assert.equal(quoteExtension(MARIA, { newDueDate: tooLate }, [], NOW).status.code, "3603");
  const posted = postExtension(MARIA, { newDueDate: latest, idempotencyKey: "ext-key-0001" }, [], NOW);
  assert.equal(posted.status.code, "0000");
  assert.match(posted.body.confirmation, /^EXT-\d{6}$/);
  const ledger = [posted.body.entry];
  assert.equal(getAccountSummary(MARIA, NOW, ledger).body.account.billing.dueDate, latest, "the due date moved");
  assert.equal(quoteExtension(MARIA, { newDueDate: latest }, ledger, NOW).status.code, "3602", "once in 12 months");
  assert.equal(postExtension(MARIA, { newDueDate: latest, idempotencyKey: "ext-key-0001" }, ledger, NOW).body.duplicate, true);
  const view = extensionView(getAccountSummary(MARIA, NOW, ledger).body.account.extension, null);
  assert.equal(view.status, "Extended");
  assert.equal(impactOf(posted.body.entry, posted.body).task, "due_date_extension");

  const james = accountState(CUSTOMERS["C-100022"], [], NOW);
  const offer = extensionOffer(james, NOW);
  assert.equal(offer.eligible, false);
  assert.match(offer.reason, /payment arrangement/);
});

test("an extension offers a few ready-made new due dates from CIS, ending with the latest allowed", () => {
  const offer = getAccountSummary(MARIA, NOW).body.account.extensionOffer;
  assert.deepEqual(offer.dateChoices, ["2027-01-01", "2027-01-03", "2027-01-05", "2027-01-08"]);
  const view = extensionView(null, offer);
  assert.deepEqual(view.dateChoices[0], { date: "2027-01-01", label: "Fri, Jan 1, 2027" });
});

test("the Time-of-Day recommendation is MDMS's rule, not the wrapper's or the agent's", () => {
  const maria = getSavingsAnalysis(MARIA, NOW).body.timeOfDayOffer;
  assert.equal(maria.canSwitch, true);
  assert.equal(maria.recommended, true);
  assert.ok(maria.yearlySavingCents >= maria.minYearlySavingCents);
  const james = getSavingsAnalysis(JAMES, NOW).body.timeOfDayOffer;
  assert.equal(james.canSwitch, false, "standard meter");
  assert.equal(james.recommended, false);
  assert.equal(savingsView(getSavingsAnalysis(MARIA, NOW).body).recommendSwitch, true);
});

test("extension: none while a payment arrangement is active, even with nothing past due", () => {
  const arranged = postArrangement(JAMES, { months: 3, idempotencyKey: "arr-key-0001" }, [], NOW);
  assert.equal(arranged.status.code, "0000");
  const ledger = [arranged.body.entry];
  const account = getAccountSummary(JAMES, NOW, ledger).body.account;
  assert.equal(account.billing.pastDueCents, 0, "the arrangement took the past-due balance");
  assert.equal(account.extensionOffer.eligible, false);
  assert.equal(account.extensionOffer.code, "3604");
  assert.match(account.extensionOffer.reason, /active payment arrangement/);
  const due = account.billing.dueDate;
  const later = new Date(Date.parse(due) + 3 * 86400000).toISOString().slice(0, 10);
  assert.equal(quoteExtension(JAMES, { newDueDate: later }, ledger, NOW).status.code, "3604");
});

test("a tip that would not lower the cost is not shown", () => {
  for (const account of [MARIA, JAMES, PRIYA]) {
    const v = savingsView(getSavingsAnalysis(account, NOW).body);
    for (const row of v.appliances) {
      if (row.tip) assert.ok(row.monthlySavingWithTip && row.monthlySavingWithTip !== "$0.00", `${account} ${row.name}: a tip saves money`);
    }
  }
});
