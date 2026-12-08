// SWVP API wrapper: bill details and "why did my bill change?".
//
// The explanation is business logic, so it lives here, not in the page or the agent:
// both show the same drivers, computed from CIS bill history. Every figure comes from
// the bills; estimates are labelled as estimates.

import { callTibco } from "./tibco-client.mjs";
import { money } from "./masking.mjs";
import { requireSession } from "./session.mjs";
import { tibcoFailure } from "./http.mjs";
import { budgetBillingEligibility } from "./programs.mjs";
import { withLedger } from "./ledger.mjs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function d(isoDate) {
  return new Date(`${isoDate}T12:00:00Z`);
}

function shortDate(isoDate) {
  const x = d(isoDate);
  return `${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}`;
}

/** "Oct 29 – Nov 30, 2026" */
function periodLabel(bill) {
  return `${shortDate(bill.periodStart)} – ${shortDate(bill.periodEnd)}, ${d(bill.periodEnd).getUTCFullYear()}`;
}

/** Month of the period's middle day, such as "Nov 2026". */
function monthLabel(bill) {
  const mid = new Date((d(bill.periodStart).getTime() + d(bill.periodEnd).getTime()) / 2);
  return `${MONTHS[mid.getUTCMonth()]} ${mid.getUTCFullYear()}`;
}

function signedMoney(cents) {
  return `${cents >= 0 ? "+" : "−"}${money(Math.abs(cents))}`;
}

function pct(a, b) {
  return b === 0 ? 0 : Math.round(((a - b) / b) * 100);
}

/** Cents per kWh for the usage-based part of a bill (energy + fuel + tax on them). */
function variableRate(bill) {
  const customerCharge = bill.lineItems.find((l) => l.code === "CUST_CHG")?.cents ?? 0;
  return bill.kwh ? (bill.totalCents - customerCharge) / bill.kwh : 0;
}

/**
 * Explains the latest bill against the previous one and the same time last year.
 * @param {object[]} bills CIS bills, oldest first (13).
 * @param {object} tariff CIS tariff summary.
 * @param {object} programs CIS program flags.
 * @param {number} pastDueCents Past-due balance (budget billing needs none).
 * @returns {object}
 */
export function explainBills(bills, tariff, programs, pastDueCents = 0) {
  const cur = bills[bills.length - 1];
  const prev = bills[bills.length - 2];
  const lastYear = bills[0];
  const change = cur.totalCents - prev.totalCents;
  const rate = variableRate(cur);
  const drivers = [];

  // 1. Days in the billing period.
  if (cur.days !== prev.days) {
    const extraKwh = (cur.days - prev.days) * (prev.kwh / prev.days);
    const cents = Math.round(extraKwh * rate);
    drivers.push({
      key: "days",
      title: cur.days > prev.days ? "Longer billing period" : "Shorter billing period",
      detail: `This bill covers ${cur.days} days, ${Math.abs(cur.days - prev.days)} ${cur.days > prev.days ? "more" : "fewer"} than the previous ${prev.days}-day bill.`,
      estimatedImpact: signedMoney(cents),
      estimatedImpactCents: cents,
    });
  }

  // 2. Weather: heating or cooling degree days.
  const heating = cur.hdd >= cur.cdd;
  const dd = heating ? "hdd" : "cdd";
  const normal = heating ? cur.normalHdd : cur.normalCdd;
  if (cur[dd] > 0) {
    const vsNormal = pct(cur[dd], normal);
    const word = heating ? "colder" : "hotter";
    drivers.push({
      key: "weather",
      title: vsNormal > 5 ? `${heating ? "Colder" : "Hotter"} than normal` : `${heating ? "Heating" : "Cooling"} season`,
      detail: `${heating ? "Heating" : "Cooling"} degree days were ${cur[dd]} this period, versus ${prev[dd]} last period and a normal of ${normal}${vsNormal > 5 ? ` (${vsNormal}% ${word} than normal)` : ""}.`,
      estimatedImpact: null,
      estimatedImpactCents: null,
    });
  }

  // 3. Daily usage.
  const curDaily = cur.kwh / cur.days;
  const prevDaily = prev.kwh / prev.days;
  const usageCents = Math.round((curDaily - prevDaily) * cur.days * rate);
  drivers.push({
    key: "usage",
    title: curDaily > prevDaily ? "Higher daily use" : "Lower daily use",
    detail: `You used ${cur.kwh.toLocaleString("en-US")} kWh, ${curDaily.toFixed(1)} kWh a day, versus ${prev.kwh.toLocaleString("en-US")} kWh, ${prevDaily.toFixed(1)} kWh a day, last period (${pct(curDaily, prevDaily) >= 0 ? "+" : ""}${pct(curDaily, prevDaily)}% a day).`,
    estimatedImpact: signedMoney(usageCents),
    estimatedImpactCents: usageCents,
  });

  // 4. Tiered pricing.
  const upper = cur.energyBlocks.slice(1);
  if (upper.length) {
    const base = cur.energyBlocks[0].centsPerKwh;
    const cents = Math.round(upper.reduce((s, b) => s + (b.centsPerKwh - base) * b.kwh, 0));
    const kwh = upper.reduce((s, b) => s + b.kwh, 0);
    drivers.push({
      key: "tier",
      title: "Higher price tier",
      detail: `${cur.season === "summer" ? "Summer" : "Winter"} pricing charges more for each kWh above ${cur.energyBlocks[0].toKwh} kWh: ${kwh.toLocaleString("en-US")} kWh were priced above the first-tier ${base}¢.`,
      estimatedImpact: `about ${money(cents)} more than if all kWh were first-tier`,
      estimatedImpactCents: cents,
    });
  }

  // 5. Season change.
  if (cur.season !== prev.season) {
    drivers.push({
      key: "season",
      title: `${cur.season === "summer" ? "Summer" : "Winter"} prices started`,
      detail: `The previous bill used ${prev.season} prices; this one uses ${cur.season} prices.`,
      estimatedImpact: null,
      estimatedImpactCents: null,
    });
  }

  drivers.sort((a, b) => Math.abs(b.estimatedImpactCents ?? 0) - Math.abs(a.estimatedImpactCents ?? 0));

  // Budget billing: 12-month average, rounded up to whole dollars.
  const last12 = bills.slice(-12);
  const avgCents = Math.ceil(last12.reduce((s, b) => s + b.totalCents, 0) / last12.length / 100) * 100;
  const rule = budgetBillingEligibility(Boolean(programs?.BUDGET_BILLING), pastDueCents);
  const budget = {
    enrolled: Boolean(programs?.BUDGET_BILLING),
    eligible: rule.eligible,
    estimatedMonthlyAmount: money(avgCents),
    estimatedMonthlyCents: avgCents,
    note: rule.note,
  };

  return {
    change: {
      amount: signedMoney(change),
      amountCents: change,
      percent: pct(cur.totalCents, prev.totalCents),
      versusLastYear: {
        period: periodLabel(lastYear),
        amount: money(lastYear.totalCents),
        kwh: lastYear.kwh,
        kwhPercent: pct(cur.kwh, lastYear.kwh),
        amountPercent: pct(cur.totalCents, lastYear.totalCents),
      },
    },
    drivers,
    budgetBilling: budget,
    tips: heating
      ? ["Set the thermostat a few degrees lower at night and when away.", "Close blinds after dark and seal drafts around doors and windows."]
      : ["Raise the thermostat a few degrees when away.", "Run large appliances outside 4–9 pm."],
    tariff: { code: tariff.code, name: tariff.name },
  };
}

function billView(bill) {
  return {
    billId: bill.billId,
    month: monthLabel(bill),
    period: periodLabel(bill),
    periodStart: bill.periodStart,
    periodEnd: bill.periodEnd,
    days: bill.days,
    kwh: bill.kwh,
    avgDailyKwh: Number((bill.kwh / bill.days).toFixed(1)),
    amount: money(bill.totalCents),
    amountCents: bill.totalCents,
    amountDue: money(bill.amountDueCents ?? 0),
    status: { OPEN: "Due", PAID: "Paid", PAST_DUE: "Past due", ARRANGED: "On payment arrangement" }[bill.status] ?? bill.status,
  };
}

/**
 * GET /api/bills: the signed-in customer's latest bill with line items, 13 periods of
 * history and the explanation.
 */
export async function getMyBills(env, token, options = {}) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const result = await callTibco(env, `/esb/cis/accounts/${encodeURIComponent(check.session.accountNumber)}/bills`, withLedger(check.session, options));
  if (!result.ok) return tibcoFailure(result.error);

  const { bills, tariff, programs } = result.body;
  const latest = bills[bills.length - 1];
  const pastDueCents = result.body.pastDueCents ?? 0;
  return {
    status: 200,
    body: {
      ok: true,
      latest: {
        ...billView(latest),
        issueDate: latest.issueDate,
        dueDate: latest.dueDate,
        ratePlan: `${tariff.name} (${tariff.code})`,
        season: latest.season,
        lineItems: latest.lineItems.map((l) => ({ label: l.label, amount: money(l.cents) })),
        degreeDays: { heating: latest.hdd, cooling: latest.cdd, normalHeating: latest.normalHdd, normalCooling: latest.normalCdd },
      },
      previous: billView(bills[bills.length - 2]),
      history: bills.map(billView),
      explanation: explainBills(bills, tariff, programs, pastDueCents),
    },
  };
}
