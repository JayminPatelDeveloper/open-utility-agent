// SWVP API wrapper: pay a bill, change programs and set up a payment arrangement, each
// with review (quote) then commit.
//
// Quote: asks CIS what the request would do, with no side effects, and returns a signed
// quote token plus customer-safe details for the review screen or confirmation dialog.
// Commit: accepts only a valid quote token for an unchanged account, posts to CIS with
// the quote's idempotency key (a retry never acts twice), records the entry and its
// impact in the session ledger, and returns a receipt with a fresh session token.
//
// Demo limitation: the ledger lives in the visitor's session token, so a visitor who
// deliberately reuses an older token could replay a commit inside their own sandbox.
// It changes only their own fictional data. A real TIBCO keeps idempotency keys itself.

import { callTibco } from "./tibco-client.mjs";
import { maskEmail, maskTail, money, moveView, PROGRAM_NAMES, readableDate } from "./masking.mjs";
import { createQuote, reissueSession, requireSession, verifyQuote } from "./session.mjs";
import { impactOf, withLedger } from "./ledger.mjs";
import { fetchAccountSummary } from "./account.mjs";
import { tibcoFailure } from "./http.mjs";

export const PROGRAM_IDS = Object.freeze({
  autopay: "AUTOPAY",
  paperless: "PAPERLESS",
  budget_billing: "BUDGET_BILLING",
  outage_alerts: "OUTAGE_ALERTS",
  time_of_day: "TIME_OF_DAY",
});

function accountPath(session, op) {
  return `/esb/cis/accounts/${encodeURIComponent(session.accountNumber)}/${op}`;
}

/** Maps a CIS refusal (3xxx) to a plain answer; anything else to a service error. */
function refusalOrFailure(error) {
  if (error.kind === "tibco_error" && /^3\d{3}$/.test(error.code ?? "")) {
    return { status: 422, body: { ok: false, reason: "refused", code: error.code, message: error.message } };
  }
  return tibcoFailure(error);
}

/** Customer-safe review details for a payment quote. */
function paymentDetails(q) {
  return {
    amount: money(q.amountCents),
    amountCents: q.amountCents,
    from: `Bank account ${maskTail(q.bankOnFile.accountNumber)}`,
    postDate: q.postDate,
    balanceBefore: money(q.balanceBeforeCents),
    balanceAfter: money(q.balanceAfterCents),
    pastDueBefore: money(q.pastDueBeforeCents),
    pastDueAfter: money(q.pastDueAfterCents),
    clearsDisconnectNotice: Boolean(q.clearsDisconnectNotice),
  };
}

/** Customer-safe review details for a program quote. */
function programDetails(q) {
  const t = q.terms ?? {};
  const terms = [];
  if (t.monthlyAmountCents) terms.push(`Monthly budget amount: ${money(t.monthlyAmountCents)}, starting with ${t.startsWith}.`);
  if (t.settleUp) terms.push(t.settleUp);
  if (t.drafts) terms.push(`AutoPay takes ${t.drafts} from Bank account ${maskTail(t.bankOnFile.accountNumber)}.`);
  if (t.firstDraftDate) terms.push(`First automatic payment: ${readableDate(t.firstDraftDate)}.`);
  if (t.email) terms.push(`Bills will be emailed to ${maskEmail(t.email)}; paper bills stop ${t.paperBillsStop}.`);
  if (t.phone) terms.push(`Alerts will be sent by ${t.channel} to the phone ending ${String(t.phone).slice(-4)}.`);
  if (t.rate) terms.push(`Your rate becomes ${t.rate}, starting with ${t.startsWith}.`);
  if (t.periods) terms.push(...t.periods.map((p) => `${p.label}: ${p.hours}, ${p.winterCents}¢ per kWh in winter and ${p.summerCents}¢ in summer.`));
  if (t.switchBack) terms.push(t.switchBack);
  return {
    program: PROGRAM_NAMES[q.program] ?? q.program,
    change: q.enroll ? "Turn on" : "Turn off",
    effectiveDate: q.effectiveDate,
    terms,
  };
}

/** Customer-safe review details for a payment arrangement quote. */
function arrangementDetails(q) {
  return {
    months: q.months,
    pastDue: money(q.pastDueCents),
    downPayment: money(q.downPaymentCents),
    downPaymentDate: q.downPaymentDate,
    from: `Bank account ${maskTail(q.bankOnFile.accountNumber)}`,
    arranged: money(q.arrangedCents),
    installments: q.installments.map((i) => ({ addedToBillDue: readableDate(i.billDueDate), amount: money(i.amountCents) })),
    currentBill: { amount: money(q.currentBill.amountCents), dueDate: q.currentBill.dueDate },
    balanceAfter: money(q.balanceAfterCents),
    clearsDisconnectNotice: Boolean(q.clearsDisconnectNotice),
    terms: q.keepTerms,
  };
}

/** Customer-safe review details for a due date extension quote. */
function extensionDetails(q) {
  return {
    currentDueDate: q.currentDueDate,
    newDueDate: q.newDueDate,
    amountDue: money(q.amountDueCents),
    lateFee: q.lateFee,
    autopay: q.autopay ? "AutoPay will take the payment on the new due date." : null,
    terms: q.terms,
  };
}

/** POST /api/extensions/quote { newDueDate } */
export async function quoteExtensionRequest(env, token, input, options = {}) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const newDueDate = String(input?.newDueDate ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDueDate)) {
    return { status: 400, body: { ok: false, reason: "invalid_input", field: "newDueDate", message: "Choose the new due date." } };
  }
  const res = await callTibco(env, accountPath(check.session, "extensions/quote"), withLedger(check.session, { ...options, method: "POST", body: { newDueDate } }));
  if (!res.ok) return refusalOrFailure(res.error);
  const quote = createQuote(check.session, "EXT", { newDueDate }, env);
  return { status: 200, body: { ok: true, quote: { token: quote.token, expiresAt: quote.expiresAt, ...extensionDetails(res.body) } } };
}

/** POST /api/payments/quote { amountCents } */
export async function quotePaymentRequest(env, token, input, options = {}) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const amountCents = Number(input?.amountCents);
  if (!Number.isInteger(amountCents)) {
    return { status: 400, body: { ok: false, reason: "invalid_input", field: "amountCents", message: "Enter the amount to pay." } };
  }
  const res = await callTibco(env, accountPath(check.session, "payments/quote"), withLedger(check.session, { ...options, method: "POST", body: { amountCents } }));
  if (!res.ok) return refusalOrFailure(res.error);
  const quote = createQuote(check.session, "PAY", { amountCents }, env);
  return { status: 200, body: { ok: true, quote: { token: quote.token, expiresAt: quote.expiresAt, ...paymentDetails(res.body) } } };
}

/** POST /api/programs/quote { program, enroll } */
export async function quoteProgramRequest(env, token, input, options = {}) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const program = PROGRAM_IDS[input?.program];
  if (!program || typeof input?.enroll !== "boolean") {
    return { status: 400, body: { ok: false, reason: "invalid_input", field: "program", message: "Choose a program and whether to turn it on or off." } };
  }
  const res = await callTibco(env, accountPath(check.session, "programs/quote"), withLedger(check.session, { ...options, method: "POST", body: { program, enroll: input.enroll } }));
  if (!res.ok) return refusalOrFailure(res.error);
  const quote = createQuote(check.session, "PRG", { program, enroll: input.enroll }, env);
  return { status: 200, body: { ok: true, quote: { token: quote.token, expiresAt: quote.expiresAt, ...programDetails(res.body) } } };
}

/** POST /api/arrangements/quote { months } */
export async function quoteArrangementRequest(env, token, input, options = {}) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const months = Number(input?.months);
  if (!Number.isInteger(months)) {
    return { status: 400, body: { ok: false, reason: "invalid_input", field: "months", message: "Choose how many months to spread the past-due balance over." } };
  }
  const res = await callTibco(env, accountPath(check.session, "arrangements/quote"), withLedger(check.session, { ...options, method: "POST", body: { months } }));
  if (!res.ok) return refusalOrFailure(res.error);
  const quote = createQuote(check.session, "ARR", { months }, env);
  return { status: 200, body: { ok: true, quote: { token: quote.token, expiresAt: quote.expiresAt, ...arrangementDetails(res.body) } } };
}

/** POST /api/moves/quote { type, moveDate, newAddressId } */
export async function quoteMoveRequest(env, token, input, options = {}) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const type = String(input?.type ?? "").toUpperCase();
  const params = { type, moveDate: String(input?.moveDate ?? ""), newPremiseId: type === "TRANSFER" ? String(input?.newAddressId ?? "") : null };
  const res = await callTibco(env, accountPath(check.session, "moves/quote"), withLedger(check.session, { ...options, method: "POST", body: params }));
  if (!res.ok) return refusalOrFailure(res.error);
  const quote = createQuote(check.session, "MOV", params, env);
  return { status: 200, body: { ok: true, quote: { token: quote.token, expiresAt: quote.expiresAt, ...moveView(res.body) } } };
}

/** The receipt for a request that was already posted: from the stored ledger entry. */
function receiptFromEntry(entry) {
  if (entry.t === "PAY") {
    return { confirmation: entry.id, amount: money(entry.c), amountCents: entry.c, postDate: entry.d, duplicate: true, note: "This payment was already made; it was not charged again." };
  }
  if (entry.t === "ARR") {
    return { confirmation: entry.id, months: entry.n, downPayment: money(entry.dp), arranged: money(entry.a), downPaymentDate: entry.d, duplicate: true, note: "This arrangement was already set up; the down payment was not taken again." };
  }
  if (entry.t === "SVC") {
    return { confirmation: entry.id, type: entry.o === "TRANSFER" ? "Transfer" : "Stop", moveDate: entry.m, duplicate: true, note: "This move was already scheduled." };
  }
  if (entry.t === "EXT") {
    return { confirmation: entry.id, newDueDate: entry.nd, duplicate: true, note: "This due date was already extended." };
  }
  return { confirmation: entry.id, program: PROGRAM_NAMES[entry.p] ?? entry.p, change: entry.e ? "Turn on" : "Turn off", effectiveDate: entry.d, duplicate: true, note: "This change was already made." };
}

const OPERATIONS = {
  PAY: { path: "payments", details: paymentDetails },
  PRG: { path: "programs", details: programDetails },
  ARR: { path: "arrangements", details: arrangementDetails },
  MOV: { path: "moves", details: moveView },
  EXT: { path: "extensions", details: extensionDetails },
};

/**
 * Commits a reviewed quote. Shared by payments, program changes, arrangements and moves.
 * @param {"PAY"|"PRG"|"ARR"|"MOV"|"EXT"} kind
 */
async function commit(env, token, input, kind, options) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const { session } = check;
  const quoteCheck = verifyQuote(input?.quoteToken, kind, session, env);
  if (!quoteCheck.ok) return { status: quoteCheck.status, body: quoteCheck.body };
  const q = quoteCheck.quote;

  const op = OPERATIONS[kind].path;
  const body = { ...q.params, idempotencyKey: q.key };
  const res = await callTibco(env, accountPath(session, op), withLedger(session, { ...options, method: "POST", body }));
  if (!res.ok) return refusalOrFailure(res.error);

  let ledger = session.ledger;
  if (!res.body.duplicate) {
    ledger = [...ledger, { ...res.body.entry, im: impactOf(res.body.entry, res.body) }];
  }
  const entry = ledger.find((e) => e.k === q.key) ?? res.body.entry;
  const fresh = reissueSession(session, ledger, env);
  const summary = await fetchAccountSummary(env, session.accountNumber, options, { ...session, ledger });

  const receipt = res.body.duplicate
    ? receiptFromEntry(entry)
    : { confirmation: entry.id, ...OPERATIONS[kind].details(res.body), duplicate: false };
  return {
    status: 200,
    body: {
      ok: true,
      receipt,
      impact: entry.im ?? null,
      session: { token: fresh.token, expiresAt: fresh.expiresAt },
      customer: summary.ok ? summary.customer : null,
    },
  };
}

/** POST /api/payments { quoteToken } */
export function commitPaymentRequest(env, token, input, options = {}) {
  return commit(env, token, input, "PAY", options);
}

/** POST /api/programs { quoteToken } */
export function commitProgramRequest(env, token, input, options = {}) {
  return commit(env, token, input, "PRG", options);
}

/** POST /api/arrangements { quoteToken } */
export function commitArrangementRequest(env, token, input, options = {}) {
  return commit(env, token, input, "ARR", options);
}

/** POST /api/extensions { quoteToken } */
export function commitExtensionRequest(env, token, input, options = {}) {
  return commit(env, token, input, "EXT", options);
}

/** POST /api/moves { quoteToken } */
export function commitMoveRequest(env, token, input, options = {}) {
  return commit(env, token, input, "MOV", options);
}
