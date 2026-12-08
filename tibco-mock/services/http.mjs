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
