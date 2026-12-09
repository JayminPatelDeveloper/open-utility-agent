// Netlify Function: GET /api/addresses?q=... (public service-address search).

import { searchAddresses } from "../../wrapper/moves.mjs";
import { json } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "GET") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = await searchAddresses(process.env, new URL(req.url).searchParams.get("q"));
  return json(body, status);
};

export const config = { path: "/api/addresses" };
