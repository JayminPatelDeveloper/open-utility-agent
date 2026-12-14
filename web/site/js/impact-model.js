// Impact model: what self-service saves the utility.
//
// The assumptions are illustrative placeholders, editable on the Impact page. A real
// utility would replace them with its own figures. Events are recorded when a
// self-service task completes (payments, enrollments, outage reports and so on arrive
// in the next build piece).

export const DEFAULT_ASSUMPTIONS = Object.freeze({
  costPerAgentMinute: 1.1,      // fully loaded contact-center cost, $ per minute
  truckRollCost: 175,           // $ per field visit
  paperBillCost: 0.85,          // $ per printed and mailed bill
  annualContacts: 600000,       // customer contacts per year
  selfServiceShare: 0.15,       // share of contacts resolved by self-service
  onlineMovesPerYear: 12000,    // start/stop/transfer requests finished online
  smartMeterShare: 0.7,         // share of those homes with a smart meter (remote switching)
  meterChecksPerYear: 3000,     // "power is out" reports where the smart meter shows power
  paperlessSignupsPerYear: 6000, // customers who turn on paperless billing online
  handleMinutes: Object.freeze({
    payment: 4,
    program: 5,
    payment_arrangement: 9,
    due_date_extension: 5,
    rate_plan: 12,
    move: 10,
    outage_report: 3,
    bill_question: 7,
  }),
});

export const TASK_LABELS = Object.freeze({
  payment: "Payment",
  program: "Program enrollment",
  payment_arrangement: "Payment arrangement",
  due_date_extension: "Due date extension",
  rate_plan: "Rate plan advice and switch",
  move: "Start / stop / transfer",
  outage_report: "Outage report",
  bill_question: "Bill question",
});

// Assumptions that are shares (0 to 1).
const SHARES = new Set(["selfServiceShare", "smartMeterShare"]);

export class ImpactModel {
  constructor() {
    this.assumptions = structuredClone(DEFAULT_ASSUMPTIONS);
    this.events = [];
  }

  /**
   * Records one completed self-service task.
   * @param {{task: string, label?: string, truckRolls?: number, paperBills?: number, disconnects?: number, ref?: string}} event
   */
  record(event) {
    this.events.push({ at: new Date().toISOString(), truckRolls: 0, paperBills: 0, disconnects: 0, ...event });
  }

  /** Replaces the events with the session's completed tasks from the wrapper. */
  setEvents(activity) {
    this.events = (activity ?? []).map((a) => ({
      at: a.date,
      task: a.task,
      label: a.label,
      ref: a.confirmation,
      truckRolls: a.truckRolls ?? 0,
      paperBills: a.paperBills ?? 0,
      disconnects: a.disconnects ?? 0,
    }));
  }

  /** Changes one assumption from the Impact page form. Returns false for a bad value. */
  setAssumption(key, value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return false;
    if (key in this.assumptions.handleMinutes) this.assumptions.handleMinutes[key] = n;
    else if (key in this.assumptions && key !== "handleMinutes") this.assumptions[key] = SHARES.has(key) ? Math.min(n, 1) : n;
    else return false;
    return true;
  }

  resetAssumptions() {
    this.assumptions = structuredClone(DEFAULT_ASSUMPTIONS);
  }

  /** Totals for this browser session. */
  totals() {
    const a = this.assumptions;
    let minutes = 0, truckRolls = 0, paperBills = 0, disconnects = 0;
    for (const e of this.events) {
      minutes += a.handleMinutes[e.task] ?? 0;
      truckRolls += e.truckRolls;
      paperBills += e.paperBills;
      disconnects += e.disconnects;
    }
    const dollars = minutes * a.costPerAgentMinute + truckRolls * a.truckRollCost + paperBills * a.paperBillCost;
    return { tasks: this.events.length, callsAvoided: this.events.length, minutes, truckRolls, paperBills, disconnects, dollars };
  }

  /**
   * Yearly projection from the assumptions only (not this session's tasks):
   * contact-center time, field visits and paper bills avoided.
   */
  projection() {
    const a = this.assumptions;
    const mins = Object.values(a.handleMinutes);
    const avgMinutes = mins.reduce((s, m) => s + m, 0) / mins.length;
    const contacts = Math.round(a.annualContacts * a.selfServiceShare);
    const hours = Math.round((contacts * avgMinutes) / 60);
    const dollars = contacts * avgMinutes * a.costPerAgentMinute;
    // A move at a smart-meter home switches both meters remotely: 2 visits avoided.
    // A "meter has power" check avoids sending a crew to a home-side problem.
    const truckRolls = Math.round(a.onlineMovesPerYear * a.smartMeterShare * 2 + a.meterChecksPerYear);
    const fieldDollars = truckRolls * a.truckRollCost;
    const paperBills = Math.round(a.paperlessSignupsPerYear * 12);
    const paperDollars = paperBills * a.paperBillCost;
    return {
      contacts, avgMinutes, hours, dollars,
      truckRolls, fieldDollars, paperBills, paperDollars,
      totalDollars: dollars + fieldDollars + paperDollars,
    };
  }
}
