// SWVP API wrapper: the visitor's demo ledger.
//
// Each payment, program change or payment arrangement made in a session is a ledger entry kept in the signed
// session token. The wrapper sends the ledger to the mock TIBCO on every call, and adds
// the self-service impact of each entry (calls, truck rolls, paper bills, disconnections
// avoided) when it records it. A real TIBCO would keep this itself; the ledger exists
// only so a static demo can give every visitor their own sandbox.

import { money } from "./masking.mjs";

const PROGRAM_NAMES = { AUTOPAY: "AutoPay", PAPERLESS: "Paperless billing", BUDGET_BILLING: "Budget billing", OUTAGE_ALERTS: "Outage alerts", TIME_OF_DAY: "Time-of-Day rate" };

/** Options for callTibco that carry the session's ledger. */
export function withLedger(session, options = {}) {
  const ledger = session?.ledger ?? [];
  if (!ledger.length) return options;
  return { ...options, headers: { ...(options.headers ?? {}), "X-Demo-Ledger": Buffer.from(JSON.stringify(ledger)).toString("base64url") } };
}

/**
 * The impact of one completed self-service task. Business rule, kept here so the page
 * and the assistant count the same way.
 * @param {object} entry The CIS ledger entry.
 * @param {object} result The CIS post result (quote fields such as clearsDisconnectNotice, meterType).
 */
export function impactOf(entry, result) {
  if (entry.t === "PAY") {
    const cleared = Boolean(result.clearsDisconnectNotice);
    return {
      task: "payment",
      label: `Paid ${money(entry.c)}${cleared ? ", disconnection cancelled" : ""}`,
      truckRolls: cleared && result.meterType === "LEGACY_AMR" ? 2 : 0,
      paperBills: 0,
      disconnects: cleared ? 1 : 0,
    };
  }
  if (entry.t === "PRG" && entry.p === "TIME_OF_DAY") {
    return { task: "rate_plan", label: `Time-of-Day rate ${entry.e ? "chosen" : "ended"} after a savings comparison`, truckRolls: 0, paperBills: 0, disconnects: 0 };
  }
  if (entry.t === "EXT") {
    return { task: "due_date_extension", label: `Due date moved to ${entry.nd}`, truckRolls: 0, paperBills: 0, disconnects: 0 };
  }
  if (entry.t === "PRG") {
    return {
      task: "program",
      label: `${PROGRAM_NAMES[entry.p] ?? entry.p} ${entry.e ? "on" : "off"}`,
      truckRolls: 0,
      paperBills: entry.p === "PAPERLESS" && entry.e ? 12 : 0,
      disconnects: 0,
    };
  }
  if (entry.t === "ARR") {
    const cleared = Boolean(result.clearsDisconnectNotice);
    return {
      task: "payment_arrangement",
      label: `Payment arrangement, ${entry.n} months${cleared ? ", disconnection cancelled" : ""}`,
      truckRolls: cleared && result.meterType === "LEGACY_AMR" ? 2 : 0,
      paperBills: 0,
      disconnects: cleared ? 1 : 0,
    };
  }
  if (entry.t === "SVC") {
    const remote = [result.from, result.to].filter((v) => v && v.method === "REMOTE").length;
    return {
      task: "move",
      label: `${entry.o === "TRANSFER" ? "Move" : "Stop service"} on ${entry.m}${remote ? `, ${remote} remote meter ${remote === 1 ? "switch" : "switches"}` : ""}`,
      truckRolls: remote,
      paperBills: 0,
      disconnects: 0,
    };
  }
  if (entry.t === "OUT") {
    const labels = {
      HAZARD: `Emergency hazard report ${entry.id}`,
      MERGED: `Outage report ${entry.id}, linked to a known outage`,
      METER_HAS_POWER: "Outage check: meter has power, no crew needed",
      CUSTOMER_SIDE: `Outage report ${entry.id} after a breaker check`,
      NEW: `Outage report ${entry.id}`,
    };
    return { task: "outage_report", label: labels[entry.o] ?? "Outage report", truckRolls: entry.o === "METER_HAS_POWER" ? 1 : 0, paperBills: 0, disconnects: 0 };
  }
  return { task: "other", label: "Self-service task", truckRolls: 0, paperBills: 0, disconnects: 0 };
}

/** The session's completed tasks, newest last, for the Impact panel and receipts. */
export function activityOf(ledger) {
  return ledger.map((e) => ({
    date: e.d ?? String(e.at ?? "").slice(0, 10),
    confirmation: e.id,
    ...(e.im ?? impactOf(e, {})),
  }));
}
