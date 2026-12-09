// The page's client for the SWVP API wrapper (/api/*).
//
// It keeps the session token in sessionStorage (one browser tab) and adds it to each
// request. The token is never put in page state, so the AI agent never sees it.
// Every method resolves to { ok: true, ... } or { ok: false, reason, message }; none throw.

const STORAGE_KEY = "swvp.session";

export class ApiClient {
  /** Prefix for API URLs. Empty in the browser; tests set the local server's origin. */
  static base = "";

  /** In-memory fallback where sessionStorage is missing (Node tests) or blocked. */
  static memory = null;

  static readSession() {
    try {
      const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* storage blocked */ }
    return ApiClient.memory;
  }

  static writeSession(session) {
    ApiClient.memory = session;
    try {
      if (session) globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(session));
      else globalThis.sessionStorage?.removeItem(STORAGE_KEY);
    } catch { /* storage blocked */ }
  }

  /** True when a session token is stored and not past its expiry. */
  static hasSession() {
    const s = ApiClient.readSession();
    return Boolean(s?.token) && Date.parse(s.expiresAt) > Date.now();
  }

  /** Forgets the session (sign out). */
  static clearSession() {
    ApiClient.writeSession(null);
  }

  static async request(path, { method = "GET", body, auth = false } = {}) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (auth) {
      const s = ApiClient.readSession();
      if (s?.token) headers.Authorization = `Bearer ${s.token}`;
    }
    let res;
    try {
      res = await fetch(ApiClient.base + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    } catch {
      return { ok: false, reason: "network", message: "The site could not be reached. Check your connection and try again." };
    }
    let data;
    try {
      data = await res.json();
    } catch {
      return { ok: false, reason: "bad_response", message: `The site answered with HTTP ${res.status}.` };
    }
    if (res.status === 401 && auth) ApiClient.clearSession();
    return data;
  }

  /** Signs in and stores the session token. */
  static async login(username, password) {
    const result = await ApiClient.request("/api/auth/login", { method: "POST", body: { username, password } });
    if (result.ok) ApiClient.writeSession(result.session);
    return result.ok ? { ok: true, customer: result.customer } : result;
  }

  /** Asks the wrapper to review a request. kind: "payments", "programs", "arrangements" or "moves". */
  static async quote(kind, body) {
    return ApiClient.request(`/api/${kind}/quote`, { method: "POST", body, auth: true });
  }

  /** Commits a reviewed request and stores the refreshed session token. */
  static async commit(kind, quoteToken) {
    const result = await ApiClient.request(`/api/${kind}`, { method: "POST", body: { quoteToken }, auth: true });
    if (result.ok && result.session) ApiClient.writeSession(result.session);
    if (result.ok) delete result.session;
    return result;
  }

  /** Public service-address search. */
  static async addresses(query) {
    return ApiClient.request(`/api/addresses?q=${encodeURIComponent(String(query ?? ""))}`);
  }

  /** The signed-in customer's bills, history and explanation. */
  static async bills() {
    return ApiClient.request("/api/bills", { auth: true });
  }

  /** The signed-in customer's masked account summary. */
  static async accountSummary() {
    return ApiClient.request("/api/account/summary", { auth: true });
  }
}
