// Synthetic usage insights for the mock MDMS (Meter Data Management System): a fictional
// Time-of-Day rate and, for each demo home, how its electricity splits by appliance and
// by time of day. A real utility gets this from smart meter interval data and a
// disaggregation model; here the shares are invented but realistic in shape.
//
// TOD-1 is not any real utility's tariff.

import { TARIFF } from "./billing.mjs";

/**
 * Time-of-Day Residential (TOD-1). Same customer charge, fuel adjustment and tax as RS-1;
 * the energy price depends on when the power is used. Weekday hours are Mountain time.
 */
export const TOD_TARIFF = Object.freeze({
  code: "TOD-1",
  name: "Time-of-Day Residential",
  customerChargeCents: TARIFF.customerChargeCents,
  fuelAdjustmentCentsPerKwh: TARIFF.fuelAdjustmentCentsPerKwh,
  taxRate: TARIFF.taxRate,
  periods: Object.freeze({
    ON_PEAK: Object.freeze({ label: "On-peak", hours: "Weekdays 3 pm to 8 pm", summerCents: 26.9, winterCents: 19.9 }),
    MID_PEAK: Object.freeze({ label: "Mid-peak", hours: "Weekdays 7 am to 3 pm and 8 pm to 10 pm", summerCents: 11.9, winterCents: 9.9 }),
    OFF_PEAK: Object.freeze({ label: "Off-peak", hours: "10 pm to 7 am every day, and all weekend", summerCents: 6.1, winterCents: 6.1 }),
  }),
  switchBack: "You can switch back to Residential Service (RS-1) at no charge any time in the first 12 months.",
});

const PERIODS = ["ON_PEAK", "MID_PEAK", "OFF_PEAK"];

/**
 * Appliance groups by home. share = part of the month's kWh, by season. now = how that
 * appliance's kWh fall in [on-peak, mid-peak, off-peak] today. shifted = the split after
 * the tip, for appliances whose timing can change; tip = what to do.
 */
const U = (label, winter, summer, now, extra = {}) => ({ label, share: { winter, summer }, now, ...extra });

export const END_USES = Object.freeze({
  // Maria: heat pump, electric water heater, evening laundry and dishwasher.
  "4421002177": [
    U("Heating and cooling (heat pump)", 0.46, 0.42, { winter: [0.22, 0.38, 0.40], summer: [0.40, 0.40, 0.20] }, {
      shifted: { winter: [0.14, 0.44, 0.42], summer: [0.25, 0.50, 0.25] },
      tip: { winter: "Warm the house before 3 pm, then set the thermostat 3° lower from 3 to 8 pm on weekdays.", summer: "Pre-cool the house before 3 pm, then set the thermostat 4° higher from 3 to 8 pm on weekdays." },
    }),
    U("Water heater", 0.14, 0.12, { winter: [0.30, 0.35, 0.35], summer: [0.30, 0.35, 0.35] }, {
      shifted: { winter: [0.02, 0.08, 0.90], summer: [0.02, 0.08, 0.90] },
      tip: "Add a timer so the water heater heats between 10 pm and 7 am.",
    }),
    U("Laundry (washer and dryer)", 0.07, 0.08, { winter: [0.55, 0.30, 0.15], summer: [0.55, 0.30, 0.15] }, {
      shifted: { winter: [0, 0.10, 0.90], summer: [0, 0.10, 0.90] },
      tip: "Run the washer and dryer after 10 pm or on the weekend.",
    }),
    U("Dishwasher", 0.03, 0.03, { winter: [0.60, 0.30, 0.10], summer: [0.60, 0.30, 0.10] }, {
      shifted: { winter: [0, 0, 1], summer: [0, 0, 1] },
      tip: "Use the dishwasher's delay-start so it runs after 10 pm.",
    }),
    U("Cooking", 0.05, 0.05, { winter: [0.45, 0.35, 0.20], summer: [0.45, 0.35, 0.20] }),
    U("Refrigerator and freezer", 0.07, 0.08, { winter: [0.15, 0.30, 0.55], summer: [0.15, 0.30, 0.55] }),
    U("Lighting, TV and electronics", 0.18, 0.22, { winter: [0.28, 0.30, 0.42], summer: [0.26, 0.30, 0.44] }),
  ],
  // James: gas heat and water, older central AC, evening laundry; standard meter.
  "4421002208": [
    U("Air conditioning", 0.02, 0.48, { winter: [0.40, 0.40, 0.20], summer: [0.45, 0.38, 0.17] }, {
      shifted: { winter: [0.25, 0.50, 0.25], summer: [0.28, 0.48, 0.24] },
      tip: "Pre-cool the house before 3 pm, then set the thermostat 4° higher from 3 to 8 pm on weekdays.",
    }),
    U("Furnace fan", 0.10, 0.01, { winter: [0.20, 0.35, 0.45], summer: [0.20, 0.35, 0.45] }),
    U("Laundry (washer and dryer)", 0.13, 0.08, { winter: [0.60, 0.25, 0.15], summer: [0.60, 0.25, 0.15] }, {
      shifted: { winter: [0, 0.10, 0.90], summer: [0, 0.10, 0.90] },
      tip: "Run the washer and dryer after 10 pm or on the weekend.",
    }),
    U("Dishwasher", 0.04, 0.03, { winter: [0.60, 0.30, 0.10], summer: [0.60, 0.30, 0.10] }, {
      shifted: { winter: [0, 0, 1], summer: [0, 0, 1] },
      tip: "Use the dishwasher's delay-start so it runs after 10 pm.",
    }),
    U("Cooking", 0.07, 0.05, { winter: [0.45, 0.35, 0.20], summer: [0.45, 0.35, 0.20] }),
    U("Refrigerator and freezer (older)", 0.24, 0.13, { winter: [0.15, 0.30, 0.55], summer: [0.15, 0.30, 0.55] }),
    U("Lighting, TV and electronics", 0.40, 0.22, { winter: [0.28, 0.30, 0.42], summer: [0.26, 0.30, 0.44] }),
  ],
  // Priya: efficient heat pump and an electric car she plugs in after work.
  "4421002315": [
    U("Electric car charging", 0.34, 0.28, { winter: [0.65, 0.25, 0.10], summer: [0.65, 0.25, 0.10] }, {
      shifted: { winter: [0, 0, 1], summer: [0, 0, 1] },
      tip: "Set the car to start charging after 10 pm.",
    }),
    U("Heating and cooling (heat pump)", 0.24, 0.30, { winter: [0.22, 0.38, 0.40], summer: [0.40, 0.40, 0.20] }, {
      shifted: { winter: [0.14, 0.44, 0.42], summer: [0.25, 0.50, 0.25] },
      tip: { winter: "Warm the home before 3 pm, then set the thermostat 3° lower from 3 to 8 pm on weekdays.", summer: "Pre-cool the home before 3 pm, then set the thermostat 4° higher from 3 to 8 pm on weekdays." },
    }),
    U("Laundry (washer and dryer)", 0.06, 0.06, { winter: [0.50, 0.30, 0.20], summer: [0.50, 0.30, 0.20] }, {
      shifted: { winter: [0, 0.10, 0.90], summer: [0, 0.10, 0.90] },
      tip: "Run the washer and dryer after 10 pm or on the weekend.",
    }),
    U("Dishwasher", 0.03, 0.03, { winter: [0.60, 0.30, 0.10], summer: [0.60, 0.30, 0.10] }, {
      shifted: { winter: [0, 0, 1], summer: [0, 0, 1] },
      tip: "Use the dishwasher's delay-start so it runs after 10 pm.",
    }),
    U("Cooking", 0.05, 0.05, { winter: [0.45, 0.35, 0.20], summer: [0.45, 0.35, 0.20] }),
    U("Refrigerator", 0.06, 0.06, { winter: [0.15, 0.30, 0.55], summer: [0.15, 0.30, 0.55] }),
    U("Lighting, TV and electronics", 0.22, 0.22, { winter: [0.28, 0.30, 0.42], summer: [0.26, 0.30, 0.44] }),
  ],
});

/** Cents per kWh on TOD-1 for a time split, including fuel adjustment and tax. */
function todCentsPerKwh(split, season) {
  const energy = PERIODS.reduce((s, p, i) => s + split[i] * TOD_TARIFF.periods[p][`${season}Cents`], 0);
  return (energy + TOD_TARIFF.fuelAdjustmentCentsPerKwh) * (1 + TOD_TARIFF.taxRate);
}

/** The fixed part of a bill (customer charge plus tax on it), the same on both rates. */
const FIXED_CENTS = TOD_TARIFF.customerChargeCents * (1 + TOD_TARIFF.taxRate);

/**
 * Costs one bill on RS-1 (as billed) and TOD-1 (as used now, and with the tips), by
 * appliance. An appliance's RS-1 cost is its share of the bill's usage-based charges.
 */
function costBill(bill, uses) {
  const season = bill.season;
  const variable = bill.totalCents - FIXED_CENTS;
  const rows = uses.map((u) => {
    const share = u.share[season];
    const kwh = bill.kwh * share;
    const now = u.now[season];
    const shifted = u.shifted ? u.shifted[season] : now;
    return {
      label: u.label,
      kwh,
      rs1Cents: variable * share,
      todNowCents: kwh * todCentsPerKwh(now, season),
      todShiftedCents: kwh * todCentsPerKwh(shifted, season),
      onPeakShare: now[0],
      canShift: Boolean(u.shifted),
      tip: typeof u.tip === "string" ? u.tip : u.tip?.[season] ?? null,
    };
  });
  const sum = (key) => FIXED_CENTS + rows.reduce((s, r) => s + r[key], 0);
  return { rows, rs1Cents: bill.totalCents, todNowCents: sum("todNowCents"), todShiftedCents: sum("todShiftedCents") };
}

/**
 * Rate comparison and appliance-level savings for one account, from its last 12 bills.
 * @param {string} accountNumber
 * @param {object[]} bills CIS bills, oldest first.
 * @param {{meterType: string, onTimeOfDay: boolean}} account
 * @returns {object|null} Figures in cents, or null when the home has no usage profile.
 */
export function savingsAnalysis(accountNumber, bills, { meterType, onTimeOfDay }) {
  const uses = END_USES[accountNumber];
  if (!uses || bills.length === 0) return null;
  const last12 = bills.slice(-12).map((b) => costBill(b, uses));
  const year = (key) => Math.round(last12.reduce((s, b) => s + b[key], 0));
  const latestBill = bills[bills.length - 1];
  const latest = last12[last12.length - 1];
  const r = Math.round;
  return {
    smartMeter: meterType === "AMI",
    onTimeOfDay: Boolean(onTimeOfDay),
    basedOn: meterType === "AMI" ? "your smart meter's hourly readings" : "typical homes like yours (a standard meter does not record when power is used)",
    currentRate: { code: TARIFF.code, name: TARIFF.name },
    timeOfDayRate: TOD_TARIFF,
    year: {
      rs1Cents: year("rs1Cents"),
      todNowCents: year("todNowCents"),
      todShiftedCents: year("todShiftedCents"),
    },
    latestBill: {
      period: { start: latestBill.periodStart, end: latestBill.periodEnd, days: latestBill.days },
      season: latestBill.season,
      kwh: latestBill.kwh,
      rs1Cents: r(latest.rs1Cents),
      todNowCents: r(latest.todNowCents),
      todShiftedCents: r(latest.todShiftedCents),
      appliances: latest.rows.map((x) => ({
        label: x.label,
        kwh: r(x.kwh),
        rs1Cents: r(x.rs1Cents),
        todNowCents: r(x.todNowCents),
        todShiftedCents: r(x.todShiftedCents),
        onPeakShare: x.onPeakShare,
        canShift: x.canShift,
        tip: x.tip,
      })),
    },
  };
}
