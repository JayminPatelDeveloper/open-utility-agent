// Netlify Function: GET /esb/gis/premises/search?q=... on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { searchPremises } from "../../services/gis.mjs";
import { sendEnvelope } from "../../services/http.mjs";

export default async (req) => {
  const denied = requireServiceKey(req, process.env, "SearchServiceAddress");
  if (denied) return denied;
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
  return sendEnvelope(searchPremises(new URL(req.url).searchParams.get("q") ?? ""));
};

export const config = { path: "/esb/gis/premises/search" };
