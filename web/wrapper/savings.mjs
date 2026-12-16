// SWVP API wrapper: "help me lower my bill" — the Time-of-Day rate compared with the
// customer's current rate, using their own usage, and what each appliance would cost if
// it ran at a cheaper time.
//
// The comparison is business logic, so it lives here and in the systems behind it, not in
// the page or the agent: both show the same figures. Every figure is an estimate from the
// last 12 bills and is labelled as one.

import { callTibco } from "./tibco-client.mjs";
import { money } from "./masking.mjs";
import { requireSession } from "./session.mjs";
import { tibcoFailure } from "./http.mjs";
import { withLedger } from "./ledger.mjs";

const r = (cents) => Math.round(cents);

/** "2026-12-06" → "Dec 6, 2026" */
function shortDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/**
 * The customer-facing savings view from an MDMS GetSavingsAnalysis body.
 * @param {object} a The analysis (cents).
 * @returns {object} What the page shows and the assistant reads.
 */
export function savingsView(a) {
  const year = a.year;
  const latest = a.latestBill;
  const tod = a.timeOfDayRate;
  const season = latest.season;
  const savingYear = year.rs1Cents - year.todShiftedCents;
  const extraIfNoChange = year.todNowCents - year.rs1Cents;
  const shiftable = latest.appliances
    .filter((x) => x.canShift && x.rs1Cents - x.todShiftedCents > 50)
    .sort((x, y) => (y.rs1Cents - y.todShiftedCents) - (x.rs1Cents - x.todShiftedCents));
  // CIS/MDMS decide whether the rate can start and whether it is worth recommending.
  const offer = a.timeOfDayOffer;
  const worthIt = offer.recommended;
  let verdict;
  if (a.onTimeOfDay) {
    verdict = "You have already chosen the Time-of-Day rate; it starts with your next bill. The tips below keep the savings.";
  } else if (!a.smartMeter) {
    verdict = "The Time-of-Day rate needs a smart meter, which records when power is used. This site cannot schedule one: the customer calls customer care for a free upgrade. The figures below are estimates from typical homes like yours.";
  } else if (worthIt) {
    verdict = `Time-of-Day could save you about ${money(savingYear)} a year (${money(r(savingYear / 12))} a month), if you move the uses below to cheaper hours. Without those changes it would cost about ${money(Math.max(0, extraIfNoChange))} a year more than your current rate.`;
  } else {
    verdict = "Time-of-Day would not save you much, even with changes. Your current rate is a good fit; budget billing or AutoPay may help more.";
  }
  return {
    basedOn: `Estimates from your last 12 bills and ${a.basedOn}.`,
    currentRate: `${a.currentRate.name} (${a.currentRate.code})`,
    timeOfDayRate: {
      name: `${tod.name} (${tod.code})`,
      periods: Object.values(tod.periods).map((p) => ({ name: p.label, hours: p.hours, price: `${p[`${season}Cents`]}¢ per kWh this ${season}` })),
      switchBack: tod.switchBack,
    },
    smartMeter: a.smartMeter,
    alreadyOnTimeOfDay: a.onTimeOfDay,
    canSwitch: offer.canSwitch,
    recommendSwitch: offer.recommended,
    verdict,
    year: {
      onCurrentRate: money(year.rs1Cents),
      onTimeOfDayNoChanges: money(year.todNowCents),
      onTimeOfDayWithTips: money(year.todShiftedCents),
      savingWithTips: money(Math.max(0, savingYear)),
      savingWithTipsCents: savingYear,
    },
    latestBill: {
      period: `${shortDate(latest.period.start)} to ${shortDate(latest.period.end)} (${latest.period.days} days, ${latest.kwh.toLocaleString("en-US")} kWh)`,
      onCurrentRate: money(latest.rs1Cents),
      onTimeOfDayNoChanges: money(latest.todNowCents),
      onTimeOfDayWithTips: money(latest.todShiftedCents),
    },
    // What each appliance cost on the latest bill, and on Time-of-Day with the tip.
    // A tip is shown only where following it costs less than now; otherwise it is no tip.
    appliances: latest.appliances.map((x) => {
      const helps = x.canShift && x.todShiftedCents < x.rs1Cents;
      return {
        name: x.label,
        kwh: x.kwh,
        costNow: money(x.rs1Cents),
        onTimeOfDayAsUsedNow: money(x.todNowCents),
        onTimeOfDayWithTip: helps ? money(x.todShiftedCents) : null,
        monthlySavingWithTip: helps ? money(x.rs1Cents - x.todShiftedCents) : null,
        usedOnPeakNow: `${Math.round(x.onPeakShare * 100)}%`,
        tip: helps ? x.tip : null,
      };
    }),
    // The few changes that matter most, in plain words, biggest first.
    topTips: shiftable.slice(0, 3).map((x) => `${x.label}: about ${money(x.rs1Cents)} last month. ${x.tip} On Time-of-Day that would cost about ${money(x.todShiftedCents)}, saving about ${money(x.rs1Cents - x.todShiftedCents)} a month.`),
  };
}

/** GET /api/savings: the signed-in customer's rate comparison and appliance savings. */
export async function getMySavings(env, token, options = {}) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const result = await callTibco(env, `/esb/mdms/accounts/${encodeURIComponent(check.session.accountNumber)}/savings`, withLedger(check.session, options));
  if (!result.ok) return tibcoFailure(result.error);
  return { status: 200, body: { ok: true, savings: savingsView(result.body) } };
}
