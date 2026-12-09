// Netlify Function: GET /esb/oms/status?premiseId=...&accountNumber=... on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { outageStatus } from "../../services/oms.mjs";
import { readLedger, sendEnvelope } from "../../services/http.mjs";

export default async (req) => {
  const denied = requireServiceKey(req, process.env, "GetOutageStatus");
  if (denied) return denied;
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const q = new URL(req.url).searchParams;
  return sendEnvelope(outageStatus(q.get("premiseId") ?? "", q.get("accountNumber") ?? "", readLedger(req), new Date()));
};

export const config = { path: "/esb/oms/status" };
