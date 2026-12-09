// SWVP API wrapper: the site's free demo model.
//
// Visitors without their own AI key get a short-lived guest token from
// /api/assistant/token. The browser runtime sends it to this site's router at /api/llm
// instead of to a provider, and this proxy forwards the call to Otari with the server's
// key (OTARI_API_KEY), which never reaches the browser.
//
// Limits: one fixed model, a cap on reply tokens and request size, calls only from this
// site's assistant (its system prompt must be present), a token that expires, and
// per-IP rate limits in the functions' Netlify config. The real money cap is the Otari
// wallet or spending limit on the key.

import { randomUUID } from "node:crypto";
import { signPayload, verifyPayload } from "./session.mjs";

export const DEFAULT_LLM_BASE_URL = "https://api.otari.ai/api/v1";
export const DEFAULT_LLM_MODEL = "openai/gpt-oss-120b";
export const TOKEN_HOURS = 6;
const DEFAULT_MAX_TOKENS = 2048;
const MAX_BODY_BYTES = 300 * 1024;
const UPSTREAM_TIMEOUT_MS = 90 * 1000;
/** The front agent's prompt always names the site; other uses of the proxy are refused. */
const SITE_MARKER = "Southwest Valley Power";

function settings(env) {
  const maxTokens = Number(env.LLM_MAX_TOKENS);
  return {
    enabled: Boolean(env.OTARI_API_KEY) && env.LLM_FREE_MODEL !== "off",
    baseUrl: String(env.OTARI_BASE_URL || DEFAULT_LLM_BASE_URL).replace(/\/$/, ""),
    model: env.LLM_MODEL || DEFAULT_LLM_MODEL,
    maxTokens: Number.isInteger(maxTokens) && maxTokens > 0 ? maxTokens : DEFAULT_MAX_TOKENS,
  };
}

function problem(status, reason, message) {
  return new Response(JSON.stringify({ error: { type: reason, message } }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/**
 * GET /api/assistant/token: a guest token for the free model, or { available: false }
 * when the site has no model configured (the visitor then uses their own key).
 */
export function issueAssistantToken(env, now = new Date()) {
  const s = settings(env);
  if (!s.enabled) {
    return { status: 200, body: { ok: true, available: false, message: "The free demo model is not available. Add your own AI key in AI model settings." } };
  }
  const exp = now.getTime() + TOKEN_HOURS * 60 * 60 * 1000;
  const token = signPayload({ gid: randomUUID(), exp }, env, "llm");
  return {
    status: 200,
    body: { ok: true, available: true, token, expiresAt: new Date(exp).toISOString(), router: "/api/llm", model: s.model },
  };
}

function checkToken(env, req, now) {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  const payload = m ? verifyPayload(m[1].trim(), env, "llm") : null;
  if (!payload) return "This site's free assistant needs a fresh start. Reload the page.";
  if (typeof payload.exp !== "number" || payload.exp <= now.getTime()) {
    return "This site's free assistant session expired. Reload the page.";
  }
  return null;
}

/** GET /api/llm/models: the one model this router serves. */
export function listModels(env) {
  const s = settings(env);
  return new Response(JSON.stringify({ object: "list", data: s.enabled ? [{ id: s.model, object: "model", owned_by: "southwest-valley-power-demo" }] : [] }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** POST /api/llm/chat/completions: checks the call, then streams Otari's answer back. */
export async function proxyChatCompletions(env, req, { fetchImpl = fetch, now = new Date() } = {}) {
  const s = settings(env);
  if (!s.enabled) return problem(503, "not_configured", "The free demo model is not available. Add your own AI key in AI model settings.");
  if (req.method !== "POST") return problem(405, "method_not_allowed", "Use POST.");
  const tokenProblem = checkToken(env, req, now);
  if (tokenProblem) return problem(401, "invalid_token", tokenProblem);

  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return problem(413, "too_large", "The conversation is too long for the free demo model. Start a new chat.");
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return problem(400, "bad_request", "The request is not valid JSON.");
  }
  const messages = Array.isArray(input?.messages) ? input.messages : null;
  if (!messages?.length) return problem(400, "bad_request", "No messages.");
  const fromThisSite = messages.some((m) => m?.role === "system" && typeof m.content === "string" && m.content.includes(SITE_MARKER));
  if (!fromThisSite) return problem(403, "not_this_site", "This free model serves only the Southwest Valley Power assistant.");

  // Only these fields pass through; the model and the reply limit are the site's.
  const body = {
    model: s.model,
    messages,
    stream: input.stream !== false,
    max_tokens: Math.min(Number(input.max_tokens) || s.maxTokens, s.maxTokens),
    ...(Array.isArray(input.tools) && input.tools.length ? { tools: input.tools, tool_choice: input.tool_choice ?? "auto" } : {}),
  };

  let upstream;
  try {
    upstream = await fetchImpl(`${s.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.OTARI_API_KEY}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return problem(502, "upstream_unavailable", "The free demo model did not answer. Try again in a moment.");
  }
  if (!upstream.ok) {
    const detail = (await upstream.text().catch(() => "")).slice(0, 300);
    const busy = upstream.status === 429 || upstream.status === 402;
    return problem(busy ? 429 : 502, busy ? "busy" : "upstream_error",
      busy ? "The free demo model is busy or out of credit right now. Try later, or use your own AI key in AI model settings." : `The free demo model failed (${upstream.status}). ${detail}`);
  }
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "text/event-stream",
      "Cache-Control": "no-store",
    },
  });
}
