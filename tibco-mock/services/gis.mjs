// Mock GIS services behind the TIBCO layer: service-address lookup.

import { PREMISES } from "../data/premises.mjs";
import { fail, ok } from "./envelope.mjs";

const MAX_MATCHES = 5;

/** Lower-case words without punctuation or accents: "Piñon Hollow Rd." → ["pinon","hollow","rd"]. */
function words(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * SearchServiceAddress: premises whose address contains every word of the query
 * (word prefixes count, so "willow" finds "Willow Bend Ct"). Returns at most 5.
 */
export function searchPremises(query) {
  const q = words(query);
  if (q.length === 0 || q.join("").length < 3) {
    return fail("GIS", "SearchServiceAddress", "3410", "Enter at least 3 characters of a street address.");
  }
  const matches = PREMISES.filter((p) => {
    const w = words(`${p.line1} ${p.city}`);
    return q.every((t) => w.some((x) => x.startsWith(t)));
  }).slice(0, MAX_MATCHES);
  return ok("GIS", "SearchServiceAddress", {
    matches: matches.map((p) => ({
      premiseId: p.premiseId,
      line1: p.line1,
      city: p.city,
      meterType: p.meterType,
      status: p.status,
    })),
  });
}
