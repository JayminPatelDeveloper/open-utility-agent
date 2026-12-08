// SWVP API wrapper: end-to-end health check (web → wrapper → TIBCO).
// The page shows this result as its "System check" card.

import { callTibco } from "./tibco-client.mjs";

/**
 * Checks each tier and returns a summary safe to show in the browser.
 * Internal details (URLs, keys, transaction ids) are never included.
 * @param {Record<string, string|undefined>} env Environment variables.
 * @param {{fetchImpl?: typeof fetch}} [options]
 * @returns {Promise<object>}
 */
export async function getHealth(env, options = {}) {
  const result = await callTibco(env, "/esb/ping", options);
  const tibco = result.ok
    ? { status: "up", latencyMs: result.latencyMs, systems: result.body?.systems ?? {} }
    : { status: result.error.kind === "not_configured" ? "not_configured" : "down", reason: result.error.kind, latencyMs: result.latencyMs };

  return {
    ok: result.ok,
    checkedAt: new Date().toISOString(),
    tiers: {
      web: { status: "up" },
      wrapper: { status: "up" },
      tibco,
    },
  };
}
