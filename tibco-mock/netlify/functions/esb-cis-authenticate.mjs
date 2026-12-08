// Netlify Function: POST /esb/cis/authenticate on the mock TIBCO site.

import { requireServiceKey } from "../../services/service-key.mjs";
import { authenticateCustomer } from "../../services/cis.mjs";
import { readJson, sendEnvelope } from "../../services/http.mjs";

export default async (req) => {
  const denied = requireServiceKey(req, process.env, "AuthenticateCustomer");
  if (denied) return denied;
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  return sendEnvelope(authenticateCustomer(await readJson(req)));
};

export const config = { path: "/esb/cis/authenticate" };
