// Netlify Function: POST /api/llm/chat/completions (the site's free demo model router).

import { proxyChatCompletions } from "../../wrapper/llm.mjs";

export default async (req) => proxyChatCompletions(process.env, req);

// Per visitor IP: one chat turn takes a few model calls, so 30 a minute is plenty.
export const config = {
  path: "/api/llm/chat/completions",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
