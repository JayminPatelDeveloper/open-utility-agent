// Netlify Function: POST /esb/cis/accounts/:accountNumber/extensions/quote on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { quoteExtension } from "../../services/cis.mjs";
import { readJson, readLedger, sendEnvelope } from "../../services/http.mjs";

export default async (req, context) => {
  const denied = requireServiceKey(req, process.env, "QuoteDueDateExtension");
  if (denied) return denied;
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  return sendEnvelope(quoteExtension(context?.params?.accountNumber ?? "", await readJson(req), readLedger(req), new Date()));
};

export const config = { path: "/esb/cis/accounts/:accountNumber/extensions/quote" };
