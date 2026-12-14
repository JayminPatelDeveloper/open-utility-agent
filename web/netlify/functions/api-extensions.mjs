// Netlify Function: POST /api/extensions for the signed-in customer.

import { commitExtensionRequest } from "../../wrapper/payments.mjs";
import { bearerToken, json, readJson } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = await commitExtensionRequest(process.env, bearerToken(req), await readJson(req));
  return json(body, status);
};

export const config = { path: "/api/extensions" };
