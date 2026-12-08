// SWVP API wrapper: signed session tokens and signed quotes.
//
// A token is "<payload>.<signature>", both base64url, signed with HMAC-SHA256 and
// SESSION_SECRET, so the browser cannot change anything inside it.
//
// Session payload: session id, customer, account, expiry and the visitor's demo ledger
// (payments and program changes made in this session). The ledger is how the demo keeps
// each visitor's changes without a database: the wrapper sends it to the mock TIBCO on
// every call, and issues a new token whenever it grows.
//
// Quote payload: what the visitor reviewed (amount, program…), the session it belongs to,
// the ledger length it was based on, an idempotency key and a short expiry. A commit must
// present a valid, unexpired quote for an unchanged account.
//
// Tokens live in the page's API client and are never given to the AI agent.

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const SESSION_HOURS = 24;
export const QUOTE_MINUTES = 10;

function requireSecret(env) {
  const secret = env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET is not set (16+ characters).");
  }
  return secret;
}

/** Signs a JSON payload for one purpose ("session" or "quote"). */
export function signPayload(payload, env, purpose) {
  const part = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", requireSecret(env)).update(`${purpose}.${part}`).digest("base64url");
  return `${part}.${sig}`;
}

/** Verifies a token for one purpose. Returns the payload or null. */
export function verifyPayload(token, env, purpose) {
  if (!token || typeof token !== "string") return null;
  const [part, sig, extra] = token.split(".");
  if (!part || !sig || extra !== undefined) return null;
  const expected = Buffer.from(createHmac("sha256", requireSecret(env)).update(`${purpose}.${part}`).digest("base64url"));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Issues a session token, or reissues one with a new ledger.
 * @param {{customerId: string, accountNumber: string}} who
 * @param {Record<string, string|undefined>} env Needs SESSION_SECRET.
 * @param {Date} [now]
 * @param {{sessionId?: string, expiresAt?: string, ledger?: object[]}} [carry] Values to keep when reissuing.
 * @returns {{token: string, sessionId: string, expiresAt: string}}
 */
export function createSession(who, env, now = new Date(), carry = {}) {
  const sessionId = carry.sessionId ?? randomUUID();
  const exp = carry.expiresAt ? Date.parse(carry.expiresAt) : now.getTime() + SESSION_HOURS * 60 * 60 * 1000;
  const token = signPayload({ sid: sessionId, cid: who.customerId, acct: who.accountNumber, exp, led: carry.ledger ?? [] }, env, "session");
  return { token, sessionId, expiresAt: new Date(exp).toISOString() };
}

/** Reissues the session with a new ledger, keeping its id and expiry. */
export function reissueSession(session, ledger, env) {
  return createSession(
    { customerId: session.customerId, accountNumber: session.accountNumber },
    env,
    new Date(),
    { sessionId: session.sessionId, expiresAt: session.expiresAt, ledger },
  );
}

/**
 * Checks a token's signature and expiry.
 * @returns {{ok: true, session: {sessionId: string, customerId: string, accountNumber: string, expiresAt: string, ledger: object[]}} | {ok: false, reason: "missing"|"invalid"|"expired"}}
 */
export function verifySession(token, env, now = new Date()) {
  if (!token) return { ok: false, reason: "missing" };
  const payload = verifyPayload(String(token), env, "session");
  if (!payload) return { ok: false, reason: "invalid" };
  if (typeof payload.exp !== "number" || payload.exp <= now.getTime()) return { ok: false, reason: "expired" };
  return {
    ok: true,
    session: {
      sessionId: payload.sid,
      customerId: payload.cid,
      accountNumber: payload.acct,
      expiresAt: new Date(payload.exp).toISOString(),
      ledger: Array.isArray(payload.led) ? payload.led : [],
    },
  };
}

/**
 * Checks the request's session token.
 * @returns {{ok: true, session: object} | {ok: false, status: number, body: object}}
 */
export function requireSession(env, token) {
  const check = verifySession(token, env);
  if (check.ok) return check;
  return {
    ok: false,
    status: 401,
    body: {
      ok: false,
      reason: "sign_in_required",
      message: check.reason === "expired" ? "Your session expired. Please sign in again at the top of the page." : "Please sign in at the top of the page.",
    },
  };
}

/** Issues a quote token for what the visitor is about to review. */
export function createQuote(session, kind, params, env, now = new Date()) {
  const exp = now.getTime() + QUOTE_MINUTES * 60 * 1000;
  const token = signPayload({ sid: session.sessionId, kind, params, base: session.ledger.length, key: randomUUID(), exp }, env, "quote");
  return { token, expiresAt: new Date(exp).toISOString() };
}

/**
 * Checks a quote against the current session: same session, same kind, not expired, and
 * nothing else changed on the account since it was issued.
 * @returns {{ok: true, quote: object} | {ok: false, status: number, body: object}}
 */
export function verifyQuote(token, kind, session, env, now = new Date()) {
  const q = verifyPayload(token, env, "quote");
  const refuse = (reason, message) => ({ ok: false, status: 409, body: { ok: false, reason, message } });
  if (!q || q.sid !== session.sessionId || q.kind !== kind) return refuse("invalid_quote", "This review is not valid. Please review the request again.");
  // A repeat of a quote that was already committed is allowed through, so the post can
  // return the original receipt instead of acting twice.
  const alreadyUsed = session.ledger.some((e) => e.k === q.key);
  if (!alreadyUsed && q.exp <= now.getTime()) return refuse("quote_expired", "This review expired. Please review the request again.");
  if (!alreadyUsed && q.base !== session.ledger.length) return refuse("quote_stale", "Your account changed since this review. Please review the request again.");
  return { ok: true, quote: q };
}
