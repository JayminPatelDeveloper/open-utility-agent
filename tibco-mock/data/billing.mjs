// Synthetic billing for the mock CIS: a fictional tariff, fictional weather and
// per-customer usage profiles. Bills are computed relative to "today", so the demo
// always has a fresh latest bill and a year of history.
//
// RS-1 is not any real utility's tariff. Numbers are invented but realistic in shape:
// a monthly customer charge, seasonal tiered energy prices, a fuel adjustment and tax.

import { utilityMidnight } from "./clock.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

export const TARIFF = Object.freeze({
  code: "RS-1",
  name: "Residential Service",
  customerChargeCents: 800,
  fuelAdjustmentCentsPerKwh: 2.15,
  taxRate: 0.065,
  summerMonths: [6, 7, 8, 9],
  // Each block prices the kWh that fall inside it. upTo null = everything above.
  summerBlocks: [
    { upTo: 450, centsPerKwh: 11.2 },
    { upTo: 900, centsPerKwh: 14.9 },
    { upTo: null, centsPerKwh: 17.1 },
  ],
  winterBlocks: [
    { upTo: 600, centsPerKwh: 10.4 },
    { upTo: null, centsPerKwh: 11.8 },
  ],
});

/** Normal heating and cooling degree days for a 30-day month in fictional Sunvale. */
export const NORMAL_WEATHER = Object.freeze({
  1: { hdd: 780, cdd: 0 }, 2: { hdd: 610, cdd: 0 }, 3: { hdd: 470, cdd: 5 },
  4: { hdd: 280, cdd: 20 }, 5: { hdd: 110, cdd: 120 }, 6: { hdd: 10, cdd: 330 },
  7: { hdd: 0, cdd: 430 }, 8: { hdd: 0, cdd: 390 }, 9: { hdd: 40, cdd: 210 },
  10: { hdd: 240, cdd: 30 }, 11: { hdd: 520, cdd: 0 }, 12: { hdd: 760, cdd: 0 },
});

/** Billing period lengths, oldest first; the latest period's length comes from the profile. */
const PERIOD_DAYS = [30, 31, 29, 30, 31, 30, 31, 30, 29, 31, 30, 29];

/**
 * Usage profiles by customer: typical kWh per 30 days for each calendar month, the
 * latest period's length, and how much colder or hotter than normal it was
 * (1.0 = normal). Usage responds to weather with the given elasticity.
 */
export const USAGE_PROFILES = Object.freeze({
  // Heat pump home: winter-peaking.
  "4421002177": { monthlyKwh: [900, 820, 640, 480, 450, 720, 880, 860, 600, 470, 640, 860], latestDays: 33, weatherFactor: 1.32, elasticity: 0.85 },
  // Gas heat, older AC: summer-peaking.
  "4421002208": { monthlyKwh: [560, 520, 480, 430, 520, 820, 980, 950, 700, 455, 500, 560], latestDays: 30, weatherFactor: 1.05, elasticity: 0.4 },
  // Small home, efficient.
  "4421002315": { monthlyKwh: [470, 430, 380, 320, 340, 560, 650, 640, 460, 340, 390, 450], latestDays: 30, weatherFactor: 1.0, elasticity: 0.5 },
});

function utcMidnight(now) {
  return utilityMidnight(now);
}

function iso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Prices one bill's kWh. Returns line items in cents (rounded) and the total. */
export function priceUsage(kwh, endMonth) {
  const summer = TARIFF.summerMonths.includes(endMonth);
  const blocks = summer ? TARIFF.summerBlocks : TARIFF.winterBlocks;
  const energy = [];
  let remaining = kwh;
  let floor = 0;
  for (const block of blocks) {
    if (remaining <= 0) break;
    const size = block.upTo == null ? remaining : Math.min(remaining, block.upTo - floor);
    energy.push({ fromKwh: floor, toKwh: block.upTo, kwh: size, centsPerKwh: block.centsPerKwh, cents: Math.round(size * block.centsPerKwh) });
    remaining -= size;
    floor = block.upTo ?? floor;
  }
  const energyCents = energy.reduce((s, e) => s + e.cents, 0);
  const fuelCents = Math.round(kwh * TARIFF.fuelAdjustmentCentsPerKwh);
  const subtotal = TARIFF.customerChargeCents + energyCents + fuelCents;
  const taxCents = Math.round(subtotal * TARIFF.taxRate);
  return {
    season: summer ? "summer" : "winter",
    energyBlocks: energy,
    lineItems: [
      { code: "CUST_CHG", label: "Customer charge", cents: TARIFF.customerChargeCents },
      ...energy.map((e, i) => ({
        code: `ENERGY_B${i + 1}`,
        label: `Energy ${e.kwh} kWh at ${e.centsPerKwh}¢ (${e.toKwh == null ? `over ${e.fromKwh}` : `${e.fromKwh}–${e.toKwh}`} kWh, ${summer ? "summer" : "winter"})`,
        cents: e.cents,
      })),
      { code: "FUEL_ADJ", label: `Fuel and power cost adjustment (${TARIFF.fuelAdjustmentCentsPerKwh}¢/kWh)`, cents: fuelCents },
      { code: "TAX", label: `Taxes and fees (${(TARIFF.taxRate * 100).toFixed(1)}%)`, cents: taxCents },
    ],
    totalCents: subtotal + taxCents,
  };
}

/**
 * Builds 13 billing periods (oldest first) ending with the latest bill.
 * @param {string} accountNumber
 * @param {{lastBillIssuedDaysAgo: number, unpaidPreviousBills: number}} billingInfo
 * @param {Date} [now]
 */
export function buildBills(accountNumber, billingInfo, now = new Date()) {
  const profile = USAGE_PROFILES[accountNumber];
  if (!profile) return [];
  const today = utcMidnight(now);
  const issued = today - billingInfo.lastBillIssuedDaysAgo * DAY_MS;
  const lengths = [...PERIOD_DAYS, profile.latestDays];

  // Work backwards from the latest period.
  const periods = [];
  let end = issued - DAY_MS;
  for (let i = lengths.length - 1; i >= 0; i--) {
    const start = end - (lengths[i] - 1) * DAY_MS;
    periods.unshift({ start, end, days: lengths[i] });
    end = start - DAY_MS;
  }

  return periods.map((p, i) => {
    const latest = i === periods.length - 1;
    // Season, weather and typical usage follow the month of the period's middle day.
    const endMonth = new Date((p.start + p.end) / 2).getUTCMonth() + 1;
    const weather = NORMAL_WEATHER[endMonth];
    const factor = latest ? profile.weatherFactor : 1;
    const hdd = Math.round(weather.hdd * (p.days / 30) * factor);
    const cdd = Math.round(weather.cdd * (p.days / 30) * factor);
    const usageFactor = 1 + profile.elasticity * (factor - 1);
    const kwh = Math.round(profile.monthlyKwh[endMonth - 1] * (p.days / 30) * usageFactor);
    const priced = priceUsage(kwh, endMonth);
    const issueDate = p.end + DAY_MS;
    const dueDate = issueDate + 21 * DAY_MS;
    let status = "PAID";
    if (latest) status = "OPEN";
    else if (i >= periods.length - 1 - (billingInfo.unpaidPreviousBills ?? 0)) status = "PAST_DUE";
    return {
      billId: `${accountNumber.slice(-4)}-${iso(p.end).replace(/-/g, "")}`,
      periodStart: iso(p.start),
      periodEnd: iso(p.end),
      days: p.days,
      issueDate: iso(issueDate),
      dueDate: iso(dueDate),
      kwh,
      hdd,
      cdd,
      normalHdd: Math.round(weather.hdd * (p.days / 30)),
      normalCdd: Math.round(weather.cdd * (p.days / 30)),
      rateCode: TARIFF.code,
      season: priced.season,
      energyBlocks: priced.energyBlocks,
      lineItems: priced.lineItems,
      totalCents: priced.totalCents,
      status,
    };
  });
}
