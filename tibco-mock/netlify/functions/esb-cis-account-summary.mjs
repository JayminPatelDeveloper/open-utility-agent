// Netlify Function: GET /esb/cis/accounts/:accountNumber/summary on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { getAccountSummary } from "../../services/cis.mjs";
import { sendEnvelope } from "../../services/http.mjs";

export default async (req, context) => {
  const denied = requireServiceKey(req, process.env, "GetAccountSummary");
  if (denied) return denied;
  const accountNumber = context?.params?.accountNumber ?? "";
  return sendEnvelope(getAccountSummary(accountNumber));
};

export const config = { path: "/esb/cis/accounts/:accountNumber/summary" };
