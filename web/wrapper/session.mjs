// SWVP API wrapper: signed session tokens.
//
// A token is "<payload>.<signature>", both base64url. The payload holds a session id,
// the customer and account it belongs to, and its expiry. The signature is an
// HMAC-SHA256 with SESSION_SECRET, so the browser cannot change the account inside it.
// The token lives in the page's API client and is never given to the AI agent.

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const SESSION_HOURS = 24;

function b64url(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

function sign(payloadPart, secret) {
  return createHmac("sha256", secret).update(payloadPart).digest("base64url");
}

/**
 * Issues a session token.
 * @param {{customerId: string, accountNumber: string}} who
 * @param {Record<string, string|undefined>} env Needs SESSION_SECRET.
 * @param {Date} [now]
 * @returns {{token: string, sessionId: string, expiresAt: string}}
 */
export function createSession(who, env, now = new Date()) {
  const secret = requireSecret(env);
  const sessionId = randomUUID();
  const exp = now.getTime() + SESSION_HOURS * 60 * 60 * 1000;
  const payloadPart = b64url(JSON.stringify({ sid: sessionId, cid: who.customerId, acct: who.accountNumber, exp }));
  return { token: `${payloadPart}.${sign(payloadPart, secret)}`, sessionId, expiresAt: new Date(exp).toISOString() };
}

/**
 * Checks a token's signature and expiry.
 * @param {string|null|undefined} token
 * @param {Record<string, string|undefined>} env
 * @param {Date} [now]
 * @returns {{ok: true, session: {sessionId: string, customerId: string, accountNumber: string, expiresAt: string}} | {ok: false, reason: "missing"|"invalid"|"expired"}}
 */
export function verifySession(token, env, now = new Date()) {
  if (!token) return { ok: false, reason: "missing" };
  const secret = requireSecret(env);
  const [payloadPart, signature, extra] = String(token).split(".");
  if (!payloadPart || !signature || extra !== undefined) return { ok: false, reason: "invalid" };
  const expected = Buffer.from(sign(payloadPart, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: "invalid" };
  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (typeof payload.exp !== "number" || payload.exp <= now.getTime()) return { ok: false, reason: "expired" };
  return {
    ok: true,
    session: { sessionId: payload.sid, customerId: payload.cid, accountNumber: payload.acct, expiresAt: new Date(payload.exp).toISOString() },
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

function requireSecret(env) {
  const secret = env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET is not set (16+ characters).");
  }
  return secret;
}
