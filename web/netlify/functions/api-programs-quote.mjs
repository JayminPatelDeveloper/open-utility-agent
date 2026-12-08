// Netlify Function: POST /api/programs/quote for the signed-in customer.

import { quoteProgramRequest } from "../../wrapper/payments.mjs";
import { bearerToken, json, readJson } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = await quoteProgramRequest(process.env, bearerToken(req), await readJson(req));
  return json(body, status);
};

export const config = { path: "/api/programs/quote" };
