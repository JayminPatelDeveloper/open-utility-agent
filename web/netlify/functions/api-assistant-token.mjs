// Netlify Function: GET /api/assistant/token. Starts the visitor's session with the site's
// free demo model: an HttpOnly cookie for /api/llm, and the same token in the body for
// local development, where the page passes it to the runtime as its key.

import { issueAssistantToken, sessionCookie } from "../../wrapper/llm.mjs";
import { json } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "GET") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = issueAssistantToken(process.env);
  const response = json(body, status);
  if (body.available) {
    const secure = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
    response.headers.append("Set-Cookie", sessionCookie(body.token, secure));
  }
  return response;
};

// Per visitor IP: a page load asks once; this leaves room for reloads.
export const config = {
  path: "/api/assistant/token",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
