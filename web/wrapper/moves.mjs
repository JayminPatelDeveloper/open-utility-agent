// SWVP API wrapper: service-address search for moves (and, later, outages).
// Public: it returns addresses from the GIS directory, never customer data.

import { callTibco } from "./tibco-client.mjs";
import { meterName } from "./masking.mjs";
import { tibcoFailure } from "./http.mjs";

const NOTES = {
  VACANT: "Ready for a move-in.",
  ACTIVE: "Service is active here under a customer account.",
  OUT_OF_AREA: "Outside the Southwest Valley Power service area.",
};

/** GET /api/addresses?q=... */
export async function searchAddresses(env, query, options = {}) {
  const q = String(query ?? "").trim().slice(0, 80);
  const res = await callTibco(env, `/esb/gis/premises/search?q=${encodeURIComponent(q)}`, options);
  if (!res.ok) {
    if (res.error.kind === "tibco_error" && res.error.code === "3410") {
      return { status: 422, body: { ok: false, reason: "refused", message: res.error.message } };
    }
    return tibcoFailure(res.error);
  }
  return {
    status: 200,
    body: {
      ok: true,
      matches: res.body.matches.map((m) => ({
        addressId: m.premiseId,
        address: `${m.line1}, ${m.city}`,
        meter: meterName(m.meterType),
        availableForMoveIn: m.status === "VACANT",
        note: NOTES[m.status] ?? "",
      })),
    },
  };
}
