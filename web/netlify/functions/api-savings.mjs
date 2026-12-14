// Netlify Function: GET /api/savings for the signed-in customer: the Time-of-Day rate
// compared with the current rate, by appliance.

import { getMySavings } from "../../wrapper/savings.mjs";
import { bearerToken, json } from "../../wrapper/http.mjs";

export default async (req) => {
  const { status, body } = await getMySavings(process.env, bearerToken(req));
  return json(body, status);
};

export const config = { path: "/api/savings" };
