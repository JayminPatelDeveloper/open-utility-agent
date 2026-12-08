// Netlify Function: GET /api/bills for the signed-in customer.

import { getMyBills } from "../../wrapper/billing.mjs";
import { bearerToken, json } from "../../wrapper/http.mjs";

export default async (req) => {
  const { status, body } = await getMyBills(process.env, bearerToken(req));
  return json(body, status);
};

export const config = { path: "/api/bills" };
