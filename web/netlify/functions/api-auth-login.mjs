// Netlify Function: POST /api/auth/login. Called only by the page's own sign-in form.

import { login } from "../../wrapper/auth.mjs";
import { json, readJson } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = await login(process.env, await readJson(req));
  return json(body, status);
};

export const config = { path: "/api/auth/login" };
