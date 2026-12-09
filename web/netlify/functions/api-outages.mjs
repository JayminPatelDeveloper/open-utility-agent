// Netlify Function: GET /api/outages (public list of active and planned outages).

import { listOutagesRequest } from "../../wrapper/outages.mjs";
import { json } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "GET") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = await listOutagesRequest(process.env);
  return json(body, status);
};

export const config = { path: "/api/outages" };
