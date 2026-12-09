// Netlify Function: GET /api/outages/status?addressId=... (public; a signed-in visitor's own address by default).

import { outageStatusRequest } from "../../wrapper/outages.mjs";
import { bearerToken, json } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "GET") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = await outageStatusRequest(process.env, bearerToken(req), new URL(req.url).searchParams.get("addressId"));
  return json(body, status);
};

export const config = { path: "/api/outages/status" };
