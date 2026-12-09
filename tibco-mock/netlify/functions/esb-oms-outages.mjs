// Netlify Function: GET /esb/oms/outages on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { listOutages } from "../../services/oms.mjs";
import { sendEnvelope } from "../../services/http.mjs";

export default async (req) => {
  const denied = requireServiceKey(req, process.env, "ListOutages");
  if (denied) return denied;
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
  return sendEnvelope(listOutages(new Date()));
};

export const config = { path: "/esb/oms/outages" };
