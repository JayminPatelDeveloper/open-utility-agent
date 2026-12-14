// Netlify Function: GET /esb/mdms/accounts/:accountNumber/savings on the mock TIBCO site.
// Usage insights: the Time-of-Day rate compared with the current rate, by appliance.

import { requireServiceKey } from "../../services/service-key.mjs";
import { getSavingsAnalysis } from "../../services/cis.mjs";
import { readLedger, sendEnvelope } from "../../services/http.mjs";

export default async (req, context) => {
  const denied = requireServiceKey(req, process.env, "GetSavingsAnalysis");
  if (denied) return denied;
  return sendEnvelope(getSavingsAnalysis(context?.params?.accountNumber ?? "", new Date(), readLedger(req)));
};

export const config = { path: "/esb/mdms/accounts/:accountNumber/savings" };
