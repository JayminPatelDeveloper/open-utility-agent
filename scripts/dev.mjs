// Local development server: runs both tiers on your laptop with no extra installs.
//
//   node scripts/dev.mjs
//
//   SWVP Web + API wrapper  → http://127.0.0.1:8888
//   Mock TIBCO              → http://127.0.0.1:8889
//   City of Sunvale (partner, static) → http://localhost:8890
//   Desert Peak Gas (partner, static) → http://localhost:8891
//
// The partners are opened under another host name (localhost, not 127.0.0.1), each on its
// own port, so the browser treats each as a different site, as on the web: the consent card shows, and each site
// keeps its own storage and sign-in. The repository's files name the live sites; this
// server swaps in the local addresses as it serves them (LOCAL_REWRITES below).
//
// It mimics what Netlify does: serves each site's publish folder and routes requests to
// the Netlify Functions whose `config.path` matches. Settings come from web/.env.local and
// tibco-mock/.env.local when present; otherwise it makes a random local service key and
// points the wrapper at the local mock TIBCO, so it works on first run.

import http from "node:http";
import { randomBytes } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

/** Reads KEY=value lines from a .env file into an object. */
function readEnvFile(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

/** Loads every function module in a folder and returns [{ pattern, handler }]. */
async function loadFunctions(dir) {
  const routes = [];
  if (!existsSync(dir)) return routes;
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".mjs"))) {
    const mod = await import(pathToFileURL(path.join(dir, name)).href);
    const routePath = mod.config?.path;
    if (!routePath || typeof mod.default !== "function") continue;
    for (const p of [].concat(routePath)) routes.push({ pattern: toRegex(p), handler: mod.default, name });
  }
  return routes;
}

/** Turns a Netlify path such as /api/bills/:id into a RegExp with named groups. */
function toRegex(routePath) {
  const source = routePath
    .split("/")
    .map((part) => (part.startsWith(":") ? `(?<${part.slice(1)}>[^/]+)` : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("/");
  return new RegExp(`^${source}/?$`);
}

/** Builds a Web Request from a Node request. */
async function toWebRequest(req, origin) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  return new Request(new URL(req.url, origin), {
    method: req.method,
    headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
  });
}

async function sendWebResponse(res, response) {
  res.statusCode = response.status;
  response.headers.forEach((v, k) => res.setHeader(k, v));
  if (!response.body) return res.end();
  // Stream the body, so model answers (server-sent events) arrive as they are written.
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(Buffer.from(value));
  }
  res.end();
}

// Same headers as web/site/_headers on Netlify: other agent sites may read the public
// agent files, and the runtime's sandbox worker gets a locked-down policy.
const PUBLIC_AGENT_FILES = /^\/(agent-manifest\.json|[a-z0-9_]+\.network\.json|links\.json|agent-mcp\.json|\.well-known\/nsdeploy(-agent)?\.json)$/;
const SANDBOX_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

function extraHeaders(rel) {
  if (PUBLIC_AGENT_FILES.test(rel)) return { "Access-Control-Allow-Origin": "*" };
  if (rel === "/runtime/sandbox-worker.js") return { "Content-Security-Policy": SANDBOX_CSP };
  return {};
}

// Live addresses in the repository's files, and the local ones this server serves instead.
export const LIVE = Object.freeze({
  swvp: "https://southwest-valley-power.netlify.app",
  city: "https://city-of-sunvale.netlify.app",
  gas: "https://desert-peak-gas.netlify.app",
});
const TEXT_TYPES = new Set([".html", ".js", ".mjs", ".json", ".css"]);

/** Applies [from, to] pairs to a text file's content. */
function rewrite(buffer, rewrites, ext) {
  if (!rewrites?.length || !TEXT_TYPES.has(ext)) return buffer;
  let text = buffer.toString("utf8");
  for (const [from, to] of rewrites) text = text.split(from).join(to);
  return Buffer.from(text, "utf8");
}

async function serveStatic(res, publishDir, urlPath, rewrites = []) {
  let rel = decodeURIComponent(urlPath.split("?")[0]);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.resolve(publishDir, "." + rel);
  if (!file.startsWith(publishDir + path.sep) && file !== publishDir) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error("not a file");
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store", ...extraHeaders(rel) });
    res.end(rewrite(await readFile(file), rewrites, path.extname(file)));
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
  }
}

async function startSite({ label, siteDir, publish, port, host, openAs = host, rewrites = [] }) {
  const publishDir = path.join(siteDir, publish);
  const routes = await loadFunctions(path.join(siteDir, "netlify", "functions"));
  const origin = `http://${openAs}:${port}`;
  const server = http.createServer(async (req, res) => {
    try {
      const urlPath = new URL(req.url, origin).pathname;
      const route = routes.find((r) => r.pattern.test(urlPath));
      if (route) {
        const params = urlPath.match(route.pattern).groups ?? {};
        const response = await route.handler(await toWebRequest(req, origin), { params });
        await sendWebResponse(res, response);
      } else {
        await serveStatic(res, publishDir, urlPath, rewrites);
      }
    } catch (err) {
      console.error(`[${label}]`, err);
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end("Function error (see terminal)");
    }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  return { server, origin, routes: routes.map((r) => r.name) };
}

/**
 * Starts both tiers. Used by `node scripts/dev.mjs` and by the end-to-end test.
 * @param {{webPort?: number, tibcoPort?: number, cityPort?: number, gasPort?: number, host?: string, quiet?: boolean, env?: object}} [opts]
 *   env: settings applied last, so tests can point the free model at a fake provider.
 */
export async function startDev(opts = {}) {
  const host = opts.host ?? "127.0.0.1";
  const webPort = opts.webPort ?? 8888;
  const tibcoPort = opts.tibcoPort ?? 8889;
  const cityPort = opts.cityPort ?? webPort + 2;
  const webOrigin = `http://${host}:${webPort}`;
  const cityOrigin = `http://localhost:${cityPort}`;
  const gasPort = opts.gasPort ?? webPort + 3;
  const gasOrigin = `http://localhost:${gasPort}`;

  const tibcoEnv = readEnvFile(path.join(ROOT, "tibco-mock", ".env.local"));
  const webEnv = readEnvFile(path.join(ROOT, "web", ".env.local"));
  const key = tibcoEnv.TIBCO_SERVICE_KEY || webEnv.TIBCO_SERVICE_KEY || randomBytes(24).toString("hex");
  // Both tiers share one process locally, so they share process.env.
  Object.assign(process.env, tibcoEnv, webEnv, {
    TIBCO_SERVICE_KEY: key,
    TIBCO_BASE_URL: webEnv.TIBCO_BASE_URL || `http://${host}:${tibcoPort}`,
    SESSION_SECRET: webEnv.SESSION_SECRET || process.env.SESSION_SECRET || randomBytes(32).toString("hex"),
  }, opts.env ?? {});

  const tibco = await startSite({ label: "tibco-mock", siteDir: path.join(ROOT, "tibco-mock"), publish: "public", port: tibcoPort, host });
  const web = await startSite({
    label: "web", siteDir: path.join(ROOT, "web"), publish: "site", port: webPort, host,
    rewrites: [[LIVE.city, cityOrigin], [LIVE.gas, gasOrigin]],
  });
  // The City binds to the same address but is opened as "localhost": another site.
  const city = await startSite({
    label: "city", siteDir: path.join(ROOT, "city"), publish: "site", port: cityPort, host, openAs: "localhost",
    rewrites: [[`"${LIVE.swvp}",`, `"${LIVE.swvp}",\n  "${webOrigin}",`]],
  });
  const gas = await startSite({
    label: "gas", siteDir: path.join(ROOT, "gas"), publish: "site", port: gasPort, host, openAs: "localhost",
    rewrites: [[`"${LIVE.swvp}",`, `"${LIVE.swvp}",\n  "${webOrigin}",`]],
  });

  if (!opts.quiet) {
    console.log(`SWVP Web + API wrapper → ${web.origin}   (functions: ${web.routes.join(", ")})`);
    console.log(`Mock TIBCO             → ${tibco.origin}   (functions: ${tibco.routes.join(", ")})`);
    console.log(`City of Sunvale        → ${city.origin}   (partner site, static)`);
    console.log(`Desert Peak Gas        → ${gas.origin}   (partner site, static)`);
    console.log(process.env.OTARI_API_KEY
      ? `Free demo model        → on (${process.env.LLM_MODEL || "openai/gpt-oss-120b"}; key from web/.env.local or your shell)`
      : "Free demo model        → off (add OTARI_API_KEY to web/.env.local to turn it on)");
    console.log("Press Ctrl+C to stop.");
  }
  return {
    webOrigin: web.origin,
    tibcoOrigin: tibco.origin,
    cityOrigin: city.origin,
    gasOrigin: gas.origin,
    close: () => Promise.all([web.server, tibco.server, city.server, gas.server].map((s) => new Promise((r) => s.close(r)))),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startDev().catch((err) => {
    console.error(err.code === "EADDRINUSE" ? `Port in use: ${err.message}. Stop the other server or change the port.` : err);
    process.exit(1);
  });
}
