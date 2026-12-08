// SWVP API wrapper: small HTTP helpers for the function handlers.

/** JSON response that is never cached. */
export function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/** Reads a JSON body, returning {} when it is missing or not JSON. */
export async function readJson(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

/** The token from "Authorization: Bearer <token>", or null. */
export function bearerToken(req) {
  const header = req.headers.get("authorization") || "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

/** Maps a TIBCO client failure to a customer-safe wrapper response body and status. */
export function tibcoFailure(error) {
  if (error.kind === "timeout" || error.kind === "unavailable") {
    return { status: 503, body: { ok: false, reason: "service_unavailable", message: "Our account system is not answering right now. Please try again in a minute." } };
  }
  return { status: 502, body: { ok: false, reason: "service_error", message: "Our account system could not complete that request." } };
}
