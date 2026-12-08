// Netlify Function: POST /esb/cis/accounts/:accountNumber/programs on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { postProgramChange } from "../../services/cis.mjs";
import { readJson, readLedger, sendEnvelope } from "../../services/http.mjs";

export default async (req, context) => {
  const denied = requireServiceKey(req, process.env, "PostProgramChange");
  if (denied) return denied;
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  return sendEnvelope(postProgramChange(context?.params?.accountNumber ?? "", await readJson(req), readLedger(req), new Date()));
};

export const config = { path: "/esb/cis/accounts/:accountNumber/programs" };
