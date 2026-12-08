// SWVP API wrapper: account summary for the signed-in customer.

import { callTibco } from "./tibco-client.mjs";
import { toAccountSummary } from "./masking.mjs";
import { tibcoFailure } from "./http.mjs";
import { requireSession } from "./session.mjs";
import { activityOf, withLedger } from "./ledger.mjs";

/**
 * Reads one account from CIS and returns the masked summary.
 * @returns {Promise<{ok: true, customer: object} | {ok: false, response: {status: number, body: object}}>}
 */
export async function fetchAccountSummary(env, accountNumber, options = {}, session = null) {
  const result = await callTibco(env, `/esb/cis/accounts/${encodeURIComponent(accountNumber)}/summary`, withLedger(session, options));
  if (!result.ok) return { ok: false, response: tibcoFailure(result.error) };
  return { ok: true, customer: { ...toAccountSummary(result.body), activity: activityOf(session?.ledger ?? []) } };
}

/**
 * GET /api/account/summary: the signed-in customer's own account only.
 * The account comes from the signed session token, never from the request.
 * @returns {Promise<{status: number, body: object}>}
 */
export async function getMyAccountSummary(env, token, options = {}) {
  const check = requireSession(env, token);
  if (!check.ok) return { status: check.status, body: check.body };
  const summary = await fetchAccountSummary(env, check.session.accountNumber, options, check.session);
  if (!summary.ok) return summary.response;
  return { status: 200, body: { ok: true, customer: summary.customer, sessionExpiresAt: check.session.expiresAt } };
}
