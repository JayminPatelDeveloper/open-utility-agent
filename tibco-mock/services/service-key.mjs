// Service-key check for the mock TIBCO layer.
//
// Only the SWVP API wrapper may call this service. It sends the shared key in the
// X-Service-Key header, the way a client's ESB gateway expects a consumer credential.
// Browsers never call this service, so it sends no CORS headers.

import { timingSafeEqual } from "node:crypto";
import { fail } from "./envelope.mjs";

/**
 * Returns a 401 Response when the request lacks the right service key, otherwise null.
 * @param {Request} req Incoming request.
 * @param {Record<string, string|undefined>} env Environment variables.
 * @param {string} operation Operation name for the error envelope.
 * @returns {Response|null}
 */
export function requireServiceKey(req, env, operation) {
  const expected = env.TIBCO_SERVICE_KEY || "";
  const given = req.headers.get("x-service-key") || "";
  if (!expected) {
    return Response.json(
      fail("ESB", operation, "5000", "Service key is not configured on the mock TIBCO site."),
      { status: 500 },
    );
  }
  if (!sameSecret(given, expected)) {
    return Response.json(
      fail("ESB", operation, "4010", "Missing or invalid service key."),
      { status: 401 },
    );
  }
  return null;
}

function sameSecret(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
