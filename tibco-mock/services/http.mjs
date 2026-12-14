// Small helpers shared by the mock TIBCO function handlers.

/**
 * Sends an ESB envelope with an HTTP status that matches its status code:
 * 0000 → 200, 4xxx → 4xx-style codes, anything else → 422 (business refusal).
 */
export function sendEnvelope(envelope) {
  const code = envelope?.status?.code ?? "5000";
  let status = 200;
  if (code === "4010") status = 401;
  else if (code === "2001") status = 404;
  else if (code.startsWith("5")) status = 500;
  else if (code !== "0000") status = 422;
  return Response.json(envelope, { status });
}

/** Reads a JSON body, returning {} when it is missing or not JSON. */
export async function readJson(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

const MAX_LEDGER_ENTRIES = 100;

/**
 * Reads the visitor's demo ledger from the X-Demo-Ledger header (base64url JSON array)
 * that the wrapper sends. Anything malformed is ignored rather than trusted.
 * @returns {object[]}
 */
export function readLedger(req) {
  const raw = req.headers.get("x-demo-ledger");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_LEDGER_ENTRIES).filter((e) =>
      (e?.t === "PAY" && Number.isInteger(e.c) && e.c > 0 && typeof e.k === "string") ||
      (e?.t === "PRG" && typeof e.p === "string" && typeof e.e === "boolean" && typeof e.k === "string") ||
      (e?.t === "ARR" && Number.isInteger(e.n) && e.n > 0 && Number.isInteger(e.dp) && e.dp >= 0 &&
        Number.isInteger(e.a) && e.a >= 0 && typeof e.k === "string") ||
      (e?.t === "SVC" && ["TRANSFER", "STOP"].includes(e.o) && (e.p === null || typeof e.p === "string") &&
        /^\d{4}-\d{2}-\d{2}$/.test(e.m) && typeof e.k === "string") ||
      (e?.t === "OUT" && typeof e.p === "string" && ["HAZARD", "MERGED", "METER_HAS_POWER", "CUSTOMER_SIDE", "NEW"].includes(e.o) &&
        typeof e.k === "string") ||
      (e?.t === "EXT" && /^\d{4}-\d{2}-\d{2}$/.test(e.nd) && typeof e.k === "string"));
  } catch {
    return [];
  }
}
