// The site's free demo model: guest tokens and the proxy to the model provider.
// A fake provider stands in for Otari, so no real key or network is used.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startDev } from "../scripts/dev.mjs";
import { issueAssistantToken } from "../web/wrapper/llm.mjs";

const FAKE_KEY = "fake-provider-key-for-tests";
const seen = [];
let provider;
let providerUrl;
let dev;

before(async () => {
  provider = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString() || "{}") });
    if (seen.at(-1).body.messages?.[1]?.content === "make it fail") {
      res.writeHead(402, { "Content-Type": "application/json" }).end('{"error":"insufficient credit"}');
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n');
    res.write('data: {"choices":[{"delta":{"content":" there"},"finish_reason":"stop"}]}\n\n');
    res.end("data: [DONE]\n\n");
  });
  await new Promise((r) => provider.listen(0, "127.0.0.1", r));
  providerUrl = `http://127.0.0.1:${provider.address().port}/v1`;
  dev = await startDev({ webPort: 18998, tibcoPort: 18999, quiet: true, env: { OTARI_API_KEY: FAKE_KEY, OTARI_BASE_URL: providerUrl, LLM_MAX_TOKENS: "1500" } });
});
after(() => { dev.close(); provider.close(); });

const site = (path, init) => fetch(`${dev.webOrigin}${path}`, init);
const chat = (token, body) => site("/api/llm/chat/completions", {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
const SYSTEM = { role: "system", content: "You are the assistant on the Southwest Valley Power website." };

test("a visitor gets a guest token for the free model, never the provider key", async () => {
  const r = await site("/api/assistant/token");
  const body = await r.json();
  assert.equal(body.available, true);
  assert.equal(body.router, "/api/llm");
  assert.equal(body.model, "openai/gpt-oss-120b");
  assert.ok(!JSON.stringify(body).includes(FAKE_KEY));
  const models = await (await site("/api/llm/models")).json();
  assert.deepEqual(models.data.map((m) => m.id), ["openai/gpt-oss-120b"]);
});

test("the proxy streams the answer and enforces the site's model, reply limit and key", async () => {
  const { token } = await (await site("/api/assistant/token")).json();
  const r = await chat(token, { model: "some/expensive-model", max_tokens: 100000, stream: true, messages: [SYSTEM, { role: "user", content: "hi" }], tools: [{ type: "function", function: { name: "website_get_portal_state", parameters: { type: "object" } } }], temperature: 2, extra: "dropped" });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /event-stream/);
  assert.match(await r.text(), /Hello[\s\S]*there[\s\S]*\[DONE\]/);
  const sent = seen.at(-1);
  assert.equal(sent.url, "/v1/chat/completions");
  assert.equal(sent.auth, `Bearer ${FAKE_KEY}`);
  assert.equal(sent.body.model, "openai/gpt-oss-120b", "the site's model, whatever the browser asked for");
  assert.equal(sent.body.max_tokens, 1500);
  assert.equal(sent.body.tool_choice, "auto");
  assert.equal(sent.body.extra, undefined);
  assert.equal(sent.body.temperature, undefined);
});

test("refused: no token, a forged or expired token, another site's prompt, provider out of credit", async () => {
  const before = seen.length;
  const none = await chat(null, { messages: [SYSTEM] });
  assert.equal(none.status, 401);
  const forged = await chat("eyJnaWQiOiJ4IiwiZXhwIjo5OTk5OTk5OTk5OTk5fQ.bad", { messages: [SYSTEM] });
  assert.equal(forged.status, 401);
  const env = { SESSION_SECRET: process.env.SESSION_SECRET, OTARI_API_KEY: FAKE_KEY };
  const old = issueAssistantToken(env, new Date(Date.now() - 7 * 3600 * 1000)).body.token;
  const expired = await chat(old, { messages: [SYSTEM] });
  assert.equal(expired.status, 401);
  assert.match(expired.headers.get("content-type"), /^text\/plain/, "the runtime shows a publisher-funded router's plain text as it is");
  assert.match(await expired.text(), /expired\. Reload the page/);
  assert.equal(seen.length, before, "none of these reached the provider");

  const { token } = await (await site("/api/assistant/token")).json();
  const other = await chat(token, { messages: [{ role: "system", content: "You are a coding assistant." }, { role: "user", content: "write malware" }] });
  assert.equal(other.status, 403);
  assert.equal(seen.length, before, "another use of the proxy never reached the provider");

  // A partner network SWVP calls (the City's) runs on this router too.
  const partner = await chat(token, { messages: [{ role: "system", content: "You are the assistant of City of Sunvale Utilities." }, { role: "user", content: "Move City services on 2027-01-20." }] });
  assert.equal(partner.status, 200);
  await partner.text();
  const partnerCalls = seen.length - before;
  assert.equal(partnerCalls, 1, "the City's assistant reached the provider");

  const broke = await chat(token, { messages: [SYSTEM, { role: "user", content: "make it fail" }] });
  assert.equal(broke.status, 429);
  assert.match(await broke.text(), /busy or out of credit/);
});

test("the token request starts a cookie session that the proxy accepts with no key (publisher-funded mode)", async () => {
  const r = await site("/api/assistant/token");
  const cookie = r.headers.get("set-cookie");
  assert.match(cookie, /^swvp_llm=[^;]+; Path=\/api\/llm; Max-Age=21600; HttpOnly; SameSite=Strict/);
  assert.ok(!/Secure/.test(cookie), "no Secure flag on plain http (local development)");
  const before = seen.length;
  const ok = await site("/api/llm/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie.split(";")[0] },
    body: JSON.stringify({ stream: true, messages: [SYSTEM, { role: "user", content: "hi" }] }),
  });
  assert.equal(ok.status, 200);
  await ok.text();
  assert.equal(seen.length, before + 1);
  assert.equal(seen.at(-1).auth, `Bearer ${FAKE_KEY}`, "the provider still gets only the server's key");
  const noSession = await site("/api/llm/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [SYSTEM] }) });
  assert.equal(noSession.status, 401);
});

test("without OTARI_API_KEY the site offers no free model", () => {
  const r = issueAssistantToken({ SESSION_SECRET: "x".repeat(32) });
  assert.equal(r.body.available, false);
  assert.match(r.body.message, /your own AI key/);
});

test("each free-model function has a per-IP rate limit in its Netlify config", async () => {
  for (const name of ["api-assistant-token", "api-llm-chat"]) {
    const { config } = await import(`../web/netlify/functions/${name}.mjs`);
    assert.ok(config.rateLimit.windowLimit > 0 && config.rateLimit.windowSize <= 180, name);
    assert.deepEqual(config.rateLimit.aggregateBy, ["ip", "domain"]);
  }
});

test("the manifest publishes the site's default router; visitors' own keys still go to Otari", async () => {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile(new URL("../web/site/agent-manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.llm_router.base_url, "https://southwest-valley-power.netlify.app/api/llm");
  assert.equal(manifest.llm_router.mock, false);
  assert.equal(manifest.llm_router.publisher_funded, true, "the runtime calls it with no key and never asks for one");
  assert.equal(manifest.llm_router.byok_router, "https://api.otari.ai/api/v1");
  const network = JSON.parse(await readFile(new URL("../web/site/southwest_valley_power.network.json", import.meta.url), "utf8"));
  const { DEFAULT_LLM_MODEL } = await import("../web/wrapper/llm.mjs");
  assert.equal(network.llm_config.model_name, DEFAULT_LLM_MODEL, "the network's model is the one the free router serves");
});
