// SWVP API wrapper: client for the TIBCO layer.
//
// This is the only module that talks to TIBCO. It adds the service key, enforces a
// timeout, checks the ESB status block and unwraps the body. It never throws: callers
// always get { ok: true, body, latencyMs } or { ok: false, error, latencyMs }.
//
// For Part B (a real client), only TIBCO_BASE_URL and TIBCO_SERVICE_KEY change.

const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Calls one TIBCO operation.
 * @param {Record<string, string|undefined>} env Needs TIBCO_BASE_URL and TIBCO_SERVICE_KEY.
 * @param {string} path Operation path, such as "/esb/ping".
 * @param {object} [options]
 * @param {string} [options.method] HTTP method, GET by default.
 * @param {object} [options.body] JSON body for POST requests.
 * @param {number} [options.timeoutMs] Time limit in milliseconds.
 * @param {typeof fetch} [options.fetchImpl] Fetch to use (tests pass a fake).
 * @param {Record<string, string>} [options.headers] Extra headers, such as the demo ledger.
 * @returns {Promise<{ok: true, body: any, latencyMs: number} | {ok: false, error: {kind: string, code?: string, message: string}, latencyMs: number}>}
 */
export async function callTibco(env, path, options = {}) {
  const { method = "GET", body, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch, headers: extraHeaders = {} } = options;
  const started = Date.now();
  const elapsed = () => Date.now() - started;

  const baseUrl = (env.TIBCO_BASE_URL || "").replace(/\/+$/, "");
  if (!baseUrl || !env.TIBCO_SERVICE_KEY) {
    return { ok: false, error: { kind: "not_configured", message: "TIBCO_BASE_URL or TIBCO_SERVICE_KEY is not set." }, latencyMs: 0 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(baseUrl + path, {
      method,
      headers: {
        ...extraHeaders,
        "X-Service-Key": env.TIBCO_SERVICE_KEY,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    const timedOut = err?.name === "AbortError";
    return {
      ok: false,
      error: { kind: timedOut ? "timeout" : "unavailable", message: timedOut ? "TIBCO did not answer in time." : "TIBCO could not be reached." },
      latencyMs: elapsed(),
    };
  } finally {
    clearTimeout(timer);
  }

  let envelope;
  try {
    envelope = await response.json();
  } catch {
    return { ok: false, error: { kind: "bad_response", message: `TIBCO returned HTTP ${response.status} without JSON.` }, latencyMs: elapsed() };
  }

  if (response.status === 401) {
    return { ok: false, error: { kind: "unauthorized", code: envelope?.status?.code, message: "TIBCO rejected the service key." }, latencyMs: elapsed() };
  }
  if (envelope?.status?.code !== "0000") {
    return {
      ok: false,
      error: { kind: "tibco_error", code: envelope?.status?.code, message: envelope?.status?.message || `HTTP ${response.status}` },
      latencyMs: elapsed(),
    };
  }
  return { ok: true, body: envelope.body, latencyMs: elapsed() };
}
