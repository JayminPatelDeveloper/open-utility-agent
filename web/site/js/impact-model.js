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
  handleMinutes: Object.freeze({
    payment: 4,
    program: 5,
    payment_arrangement: 9,
    move: 10,
    outage_report: 3,
    bill_question: 7,
  }),
});

export const TASK_LABELS = Object.freeze({
  payment: "Payment",
  program: "Program enrollment",
  payment_arrangement: "Payment arrangement",
  move: "Start / stop / transfer",
  outage_report: "Outage report",
  bill_question: "Bill question",
});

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
    else if (key in this.assumptions && key !== "handleMinutes") this.assumptions[key] = key === "selfServiceShare" ? Math.min(n, 1) : n;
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

  /** Yearly projection from the contact volume and self-service share. */
  projection() {
    const a = this.assumptions;
    const mins = Object.values(a.handleMinutes);
    const avgMinutes = mins.reduce((s, m) => s + m, 0) / mins.length;
    const contacts = Math.round(a.annualContacts * a.selfServiceShare);
    const hours = Math.round((contacts * avgMinutes) / 60);
    const dollars = contacts * avgMinutes * a.costPerAgentMinute;
    return { contacts, avgMinutes, hours, dollars };
  }
}
