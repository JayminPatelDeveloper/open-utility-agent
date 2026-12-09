// SWVP API wrapper: outages. The outage list, an address's status and outage reports are
// public; a signed-in customer's own address is used by default, and only then does the
// back end check the smart meter (never for an anonymous visitor).

import { randomUUID } from "node:crypto";
import { callTibco } from "./tibco-client.mjs";
import { meterName, readableDate } from "./masking.mjs";
import { reissueSession, verifySession } from "./session.mjs";
import { impactOf, withLedger } from "./ledger.mjs";
import { fetchAccountSummary } from "./account.mjs";
import { tibcoFailure } from "./http.mjs";

const TIME_ZONE = "America/Denver";
const EMERGENCY = "Stay at least 35 feet away from downed or sparking lines and keep others away. Call 911 if anyone is in danger, then 1-800-555-0199 (fictional, 24/7).";

/** "2026-12-09T06:00:00Z" → "11:00 pm" (today) or "Wed, Dec 9, 11:00 pm". */
function clock(iso, now = new Date()) {
  const t = new Date(iso);
  const time = t.toLocaleTimeString("en-US", { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit" }).toLowerCase();
  const day = (d) => d.toLocaleDateString("en-US", { timeZone: TIME_ZONE });
  if (day(t) === day(now)) return time;
  return `${t.toLocaleDateString("en-US", { timeZone: TIME_ZONE, weekday: "short", month: "short", day: "numeric" })}, ${time}`;
}

/** "09:00" → "9:00 am" */
function hhmm(text) {
  const [h, m] = text.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

function activeView(o) {
  return {
    outageId: o.outageId,
    area: o.area,
    cause: o.cause,
    customersAffected: o.customersAffected,
    started: clock(o.startedAt),
    estimatedRestoration: clock(o.estimatedRestoration),
    crewStatus: o.crewStatus,
  };
}

function plannedView(p) {
  return {
    outageId: p.outageId,
    area: p.area,
    reason: p.reason,
    customersAffected: p.customersAffected,
    when: `${readableDate(p.date)}, ${hhmm(p.startTime)} to ${hhmm(p.endTime)}`,
  };
}

/** The signed-in session, if the token is valid; outages work without one. */
function optionalSession(env, token) {
  const v = verifySession(token, env);
  return v.ok ? v.session : null;
}

function refusalOrFailure(error) {
  if (error.kind === "tibco_error" && /^3\d{3}$/.test(error.code ?? "")) {
    return { status: 422, body: { ok: false, reason: "refused", code: error.code, message: error.message } };
  }
  return tibcoFailure(error);
}

/** GET /api/outages */
export async function listOutagesRequest(env, options = {}) {
  const res = await callTibco(env, "/esb/oms/outages", options);
  if (!res.ok) return tibcoFailure(res.error);
  return {
    status: 200,
    body: {
      ok: true,
      active: res.body.active.map(activeView),
      planned: res.body.planned.map(plannedView),
      checkedAt: clock(new Date().toISOString()),
    },
  };
}

/** GET /api/outages/status?addressId=... (signed-in visitors may omit it for their own address) */
export async function outageStatusRequest(env, token, addressId, options = {}) {
  const session = optionalSession(env, token);
  const params = new URLSearchParams({ premiseId: String(addressId ?? ""), accountNumber: session?.accountNumber ?? "" });
  const res = await callTibco(env, `/esb/oms/status?${params}`, session ? withLedger(session, options) : options);
  if (!res.ok) return refusalOrFailure(res.error);
  const b = res.body;
  const active = b.activeOutage ? activeView(b.activeOutage) : null;
  const planned = b.planned.map(plannedView);
  const summary = !b.premise.hasService
    ? "There is no active electric service at this address."
    : active
      ? `This address is in a known outage (${active.outageId}): ${active.cause}. ${active.crewStatus}; estimated restoration about ${active.estimatedRestoration}.`
      : "No known outage at this address right now.";
  return {
    status: 200,
    body: {
      ok: true,
      addressId: b.premise.premiseId,
      address: b.premise.address,
      meter: meterName(b.premise.meterType),
      hasService: b.premise.hasService,
      yourAddress: b.ownAddress,
      summary,
      activeOutage: active,
      planned,
      yourReport: b.yourReport ? { reference: b.yourReport.ticketId, reportedAt: clock(b.yourReport.reportedAt), outcome: b.yourReport.outcome.toLowerCase() } : null,
    },
  };
}

/** Customer words for a report's outcome. */
function reportView(b, entry) {
  const o = entry.o;
  const outage = b.linkedOutage ? activeView(b.linkedOutage) : null;
  const base = { reference: entry.id, outcome: o.toLowerCase(), address: b.premise?.address ?? null, reportedAt: clock(entry.at), linkedOutage: outage };
  if (o === "HAZARD") {
    return { ...base, priority: "Emergency", headline: "Emergency report sent", message: `${EMERGENCY} An emergency crew has been sent.${outage ? ` This area is also in outage ${outage.outageId}.` : ""}`, crewSent: true };
  }
  if (o === "MERGED") {
    return { ...base, headline: "Linked to a known outage", message: `This address is part of outage ${outage.outageId} in ${outage.area}: ${outage.cause}. About ${outage.customersAffected} customers are affected. ${outage.crewStatus}; estimated restoration about ${outage.estimatedRestoration}. Your report is added to it, so no separate crew is needed.`, crewSent: false };
  }
  if (o === "METER_HAS_POWER") {
    return {
      ...base,
      headline: "Your meter has power",
      message: "We checked your smart meter just now and it has power, so the problem is probably inside your home. No crew is needed yet.",
      nextSteps: [
        "Check your main breaker or fuse box and reset any tripped breaker.",
        "See whether only part of your home is out; that points to a breaker too.",
        "If the main breaker is on and you still have no power, report again and say you checked the breaker.",
      ],
      crewSent: false,
    };
  }
  if (o === "CUSTOMER_SIDE") {
    return { ...base, headline: "Crew request created", message: "Your meter has power, so the problem is likely in the home's wiring. A crew will check the connection at the meter. If the problem is on your side, a service charge may apply and you may need a licensed electrician.", crewSent: true };
  }
  const notChecked = b.meter?.notChecked && b.premise?.meterType === "AMI"
    ? " We did not check the smart meter because only the customer signed in at this address can have it checked."
    : "";
  return { ...base, headline: "Outage reported", message: `A crew is assessing it; expect a first update within 1 hour.${notChecked}`, crewSent: true };
}

/** POST /api/outages/report { addressId?, hazard?, breakerChecked?, requestId? } */
export async function reportOutageRequest(env, token, input, options = {}) {
  const session = optionalSession(env, token);
  const key = /^[\w-]{8,64}$/.test(String(input?.requestId ?? "")) ? String(input.requestId) : randomUUID();
  const body = {
    premiseId: input?.addressId ? String(input.addressId) : "",
    accountNumber: session?.accountNumber ?? "",
    hazard: Boolean(input?.hazard),
    breakerChecked: Boolean(input?.breakerChecked),
    idempotencyKey: key,
  };
  const res = await callTibco(env, "/esb/oms/outage-reports", session ? withLedger(session, { ...options, method: "POST", body }) : { ...options, method: "POST", body });
  if (!res.ok) return refusalOrFailure(res.error);
  const b = res.body;
  const entry = b.entry;
  const report = { ...reportView(b, entry), duplicate: Boolean(b.duplicate) };
  if (b.duplicate) report.note = "This was already reported; here is the earlier report.";
  const impact = impactOf(entry, b);
  if (!session) {
    return { status: 200, body: { ok: true, report, impact: b.duplicate ? null : impact } };
  }
  let ledger = session.ledger;
  if (!b.duplicate) ledger = [...ledger, { ...entry, im: impact }];
  const fresh = reissueSession(session, ledger, env);
  const summary = await fetchAccountSummary(env, session.accountNumber, options, { ...session, ledger });
  return {
    status: 200,
    body: {
      ok: true,
      report,
      impact: b.duplicate ? null : impact,
      session: { token: fresh.token, expiresAt: fresh.expiresAt },
      customer: summary.ok ? summary.customer : null,
    },
  };
}
