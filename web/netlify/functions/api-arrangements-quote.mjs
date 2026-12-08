// Netlify Function: POST /api/arrangements/quote for the signed-in customer.

import { quoteArrangementRequest } from "../../wrapper/payments.mjs";
import { bearerToken, json, readJson } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = await quoteArrangementRequest(process.env, bearerToken(req), await readJson(req));
  return json(body, status);
};

export const config = { path: "/api/arrangements/quote" };
