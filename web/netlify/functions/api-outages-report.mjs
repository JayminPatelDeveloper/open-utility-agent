// Netlify Function: POST /api/outages/report (public; a signed-in visitor's own address by default).

import { reportOutageRequest } from "../../wrapper/outages.mjs";
import { bearerToken, json, readJson } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = await reportOutageRequest(process.env, bearerToken(req), await readJson(req));
  return json(body, status);
};

export const config = { path: "/api/outages/report" };
