// Netlify Function: GET /api/assistant/token (a guest token for the site's free demo model).

import { issueAssistantToken } from "../../wrapper/llm.mjs";
import { json } from "../../wrapper/http.mjs";

export default async (req) => {
  if (req.method !== "GET") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const { status, body } = issueAssistantToken(process.env);
  return json(body, status);
};

// Per visitor IP: a page load asks once; this leaves room for reloads.
export const config = {
  path: "/api/assistant/token",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
