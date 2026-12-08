// Netlify Function: GET /esb/ping on the mock TIBCO site.
// Thin handler: the logic lives in ../../services so it can run anywhere.

import { requireServiceKey } from "../../services/service-key.mjs";
import { ping } from "../../services/ping.mjs";

export default async (req) => {
  const denied = requireServiceKey(req, process.env, "Ping");
  if (denied) return denied;
  return Response.json(ping());
};

export const config = { path: "/esb/ping" };
