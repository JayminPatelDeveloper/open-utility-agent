// Mock OMS (outage management) and MDMS (meter ping) services behind the TIBCO layer.

import { createHash } from "node:crypto";
import { ACTIVE_OUTAGES, PLANNED_OUTAGES } from "../data/outages.mjs";
import { findPremise } from "../data/premises.mjs";
import { findByAccount } from "../data/customers.mjs";
import { utilityMidnight } from "../data/clock.mjs";
import { fail, ok } from "./envelope.mjs";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

function ticketId(key) {
  const n = parseInt(createHash("sha256").update(`INC.${key}`).digest("hex").slice(0, 8), 16) % 1000000;
  return `INC-${String(n).padStart(6, "0")}`;
}

/** Rounds a time to a step of minutes: up for restoration times, down for start times. */
function roundTo(ms, minutes, up) {
  const step = minutes * MINUTE_MS;
  return (up ? Math.ceil(ms / step) : Math.floor(ms / step)) * step;
}

function activeView(o, now) {
  return {
    outageId: o.outageId,
    type: "UNPLANNED",
    area: o.area,
    cause: o.cause,
    customersAffected: o.customersAffected,
    startedAt: new Date(roundTo(now.getTime() - o.startedMinutesAgo * MINUTE_MS, 5, false)).toISOString(),
    estimatedRestoration: new Date(roundTo(now.getTime() + o.restoreInMinutes * MINUTE_MS, 15, true)).toISOString(),
    crewStatus: o.crewStatus,
  };
}

function plannedView(p, now) {
  return {
    outageId: p.outageId,
    type: "PLANNED",
    area: p.area,
    reason: p.reason,
    customersAffected: p.customersAffected,
    date: new Date(utilityMidnight(now) + p.inDays * DAY_MS).toISOString().slice(0, 10),
    startTime: p.startTime,
    endTime: p.endTime,
  };
}

/** MDMS PingMeter: a smart meter answers with whether it has power; a standard one cannot be reached. */
export function pingMeter(premise, now = new Date()) {
  if (premise.meterType !== "AMI") return { reachable: false, energized: null, readAt: null };
  const out = ACTIVE_OUTAGES.some((o) => o.feederId === premise.feederId);
  return { reachable: true, energized: !out, readAt: now.toISOString() };
}

/** ListOutages: active and planned outages for the public outage list. */
export function listOutages(now = new Date()) {
  return ok("OMS", "ListOutages", {
    active: ACTIVE_OUTAGES.map((o) => activeView(o, now)),
    planned: PLANNED_OUTAGES.map((p) => plannedView(p, now)),
  });
}

/** The premise to work with: the one asked for, or the signed-in customer's own. */
function resolvePremise(premiseId, accountNumber) {
  const customer = accountNumber ? findByAccount(accountNumber) : null;
  const id = premiseId || customer?.account.premise.premiseId;
  if (!id) return { refusal: ["3503", "Choose an address first."] };
  const premise = findPremise(id);
  if (!premise) return { refusal: ["3500", "That address is not in our directory. Search for it first."] };
  if (premise.status === "OUT_OF_AREA") {
    return { refusal: ["3501", `${premise.line1}, ${premise.city} is outside the Southwest Valley Power service area.`] };
  }
  return { premise, own: Boolean(customer && customer.account.premise.premiseId === premise.premiseId) };
}

function premiseView(p) {
  return { premiseId: p.premiseId, address: `${p.line1}, ${p.city}`, meterType: p.meterType, hasService: p.status === "ACTIVE" };
}

/** A visitor's earlier report for this premise in the demo ledger. */
function earlierReport(ledger, premiseId) {
  return [...ledger].reverse().find((e) => e.t === "OUT" && e.p === premiseId) ?? null;
}

/** GetOutageStatus: known outage and planned work for one address. Never pings a meter. */
export function outageStatus(premiseId, accountNumber, ledger = [], now = new Date()) {
  const r = resolvePremise(premiseId, accountNumber);
  if (r.refusal) return fail("OMS", "GetOutageStatus", ...r.refusal);
  const { premise } = r;
  const active = ACTIVE_OUTAGES.find((o) => o.feederId === premise.feederId);
  const report = r.own ? earlierReport(ledger, premise.premiseId) : null;
  return ok("OMS", "GetOutageStatus", {
    premise: premiseView(premise),
    ownAddress: r.own,
    activeOutage: active ? activeView(active, now) : null,
    planned: PLANNED_OUTAGES.filter((p) => p.feederId === premise.feederId).map((p) => plannedView(p, now)),
    yourReport: report ? { ticketId: report.id, outcome: report.o, reportedAt: report.at } : null,
  });
}

/**
 * CreateOutageReport. Checks, in order: hazard (always a priority ticket), a known outage
 * (linked, no duplicate ticket), the customer's own smart meter (power at the meter →
 * breaker advice and no ticket, unless they already checked the breaker), otherwise a
 * new ticket. Meters are pinged only for the signed-in customer's own address.
 */
export function reportOutage(input, ledger = [], now = new Date()) {
  const op = "CreateOutageReport";
  const key = String(input?.idempotencyKey ?? "");
  if (key.length < 8) return fail("OMS", op, "3100", "An idempotency key is required.");
  const r = resolvePremise(String(input?.premiseId ?? ""), input?.accountNumber ? String(input.accountNumber) : null);
  if (r.refusal) return fail("OMS", op, ...r.refusal);
  const { premise, own } = r;
  if (premise.status !== "ACTIVE") {
    return fail("OMS", op, "3502", `There is no active service at ${premise.line1}, ${premise.city}, so there is nothing to restore there.`);
  }

  const same = ledger.find((e) => e.t === "OUT" && e.k === key);
  if (same) return ok("OMS", op, { duplicate: true, entry: same });

  const hazard = Boolean(input?.hazard);
  const breakerChecked = Boolean(input?.breakerChecked);
  const earlier = own ? earlierReport(ledger, premise.premiseId) : null;
  // A ticket already open for this address is returned instead of a second one.
  if (earlier && earlier.o !== "METER_HAS_POWER" && !(hazard && earlier.o !== "HAZARD")) {
    return ok("OMS", op, { duplicate: true, entry: earlier, premise: premiseView(premise) });
  }
  if (earlier && earlier.o === "METER_HAS_POWER" && !breakerChecked && !hazard) {
    return ok("OMS", op, { duplicate: true, entry: earlier, premise: premiseView(premise), meter: pingMeter(premise, now) });
  }

  const active = ACTIVE_OUTAGES.find((o) => o.feederId === premise.feederId);
  const meter = own ? pingMeter(premise, now) : { reachable: false, energized: null, readAt: null, notChecked: true };

  let outcome;
  if (hazard) outcome = "HAZARD";
  else if (active) outcome = "MERGED";
  else if (meter.reachable && meter.energized) outcome = breakerChecked ? "CUSTOMER_SIDE" : "METER_HAS_POWER";
  else outcome = "NEW";

  const id = outcome === "METER_HAS_POWER" ? `CHK-${ticketId(key).slice(4)}` : ticketId(key);
  const entry = { t: "OUT", id, p: premise.premiseId, o: outcome, at: now.toISOString(), k: key };
  return ok("OMS", op, {
    duplicate: false,
    entry,
    outcome,
    premise: premiseView(premise),
    ownAddress: own,
    meter,
    linkedOutage: active ? activeView(active, now) : null,
    ticketCreated: outcome !== "METER_HAS_POWER",
    priority: outcome === "HAZARD" ? "EMERGENCY" : "STANDARD",
  });
}
