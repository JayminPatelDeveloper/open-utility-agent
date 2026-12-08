// Netlify Function: GET /api/health on the SWVP web site.
// Thin handler: the logic lives in ../../wrapper so it can move to any Node server.

import { getHealth } from "../../wrapper/health.mjs";

export default async () => {
  const health = await getHealth(process.env);
  return Response.json(health, {
    status: health.ok ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
};

export const config = { path: "/api/health" };
