// Netlify Function: GET /api/account/summary for the signed-in customer.

import { getMyAccountSummary } from "../../wrapper/account.mjs";
import { bearerToken, json } from "../../wrapper/http.mjs";

export default async (req) => {
  const { status, body } = await getMyAccountSummary(process.env, bearerToken(req));
  return json(body, status);
};

export const config = { path: "/api/account/summary" };
