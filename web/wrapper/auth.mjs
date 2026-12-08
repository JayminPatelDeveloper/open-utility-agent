// SWVP API wrapper: sign-in and session checks.
//
// Sign-in happens only on the website's own form, never through the AI agent.

import { callTibco } from "./tibco-client.mjs";
import { createSession } from "./session.mjs";
import { fetchAccountSummary } from "./account.mjs";

/**
 * Signs a customer in with username and password.
 * @param {Record<string, string|undefined>} env
 * @param {{username?: string, password?: string}} input
 * @param {{fetchImpl?: typeof fetch}} [options]
 * @returns {Promise<{status: number, body: object}>}
 */
export async function login(env, input, options = {}) {
  const username = typeof input?.username === "string" ? input.username.trim() : "";
  const password = typeof input?.password === "string" ? input.password : "";
  if (!username || !password || username.length > 80 || password.length > 200) {
    return { status: 400, body: { ok: false, reason: "invalid_input", field: !username ? "username" : "password", message: "Enter your username and password." } };
  }

  const auth = await callTibco(env, "/esb/cis/authenticate", { method: "POST", body: { username, password }, ...options });
  if (!auth.ok) {
    if (auth.error.kind === "tibco_error" && auth.error.code === "4011") {
      return { status: 401, body: { ok: false, reason: "invalid_credentials", message: "That username and password don't match our records." } };
    }
    return failure(auth.error);
  }

  const summary = await fetchAccountSummary(env, auth.body.accountNumber, options);
  if (!summary.ok) return summary.response;

  const session = createSession({ customerId: auth.body.customerId, accountNumber: auth.body.accountNumber }, env);
  return {
    status: 200,
    body: { ok: true, session: { token: session.token, expiresAt: session.expiresAt }, customer: summary.customer },
  };
}

function failure(error) {
  if (error.kind === "timeout" || error.kind === "unavailable") {
    return { status: 503, body: { ok: false, reason: "service_unavailable", message: "Sign-in is not available right now. Please try again in a minute." } };
  }
  return { status: 502, body: { ok: false, reason: "service_error", message: "Sign-in could not be completed." } };
}
