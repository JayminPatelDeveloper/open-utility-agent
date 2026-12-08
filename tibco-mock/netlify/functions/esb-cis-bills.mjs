// Netlify Function: GET /esb/cis/accounts/:accountNumber/bills on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { getBillHistory } from "../../services/cis.mjs";
import { readLedger, sendEnvelope } from "../../services/http.mjs";

export default async (req, context) => {
  const denied = requireServiceKey(req, process.env, "GetBillHistory");
  if (denied) return denied;
  return sendEnvelope(getBillHistory(context?.params?.accountNumber ?? "", new Date(), readLedger(req)));
};

export const config = { path: "/esb/cis/accounts/:accountNumber/bills" };
