// Netlify Function: POST /esb/oms/outage-reports on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { reportOutage } from "../../services/oms.mjs";
import { readJson, readLedger, sendEnvelope } from "../../services/http.mjs";

export default async (req) => {
  const denied = requireServiceKey(req, process.env, "CreateOutageReport");
  if (denied) return denied;
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  return sendEnvelope(reportOutage(await readJson(req), readLedger(req), new Date()));
};

export const config = { path: "/esb/oms/outage-reports" };
