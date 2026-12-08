import { test } from "node:test";
import assert from "node:assert/strict";
import { callTibco } from "../web/wrapper/tibco-client.mjs";
import { getHealth } from "../web/wrapper/health.mjs";

const ENV = { TIBCO_BASE_URL: "https://tibco.test/", TIBCO_SERVICE_KEY: "k-1" };

/** A fake fetch that records the call and returns the given status and JSON. */
function fakeFetch(status, json, calls = []) {
  return async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
  };
}

const PING_OK = {
  header: { transactionId: "t-1", system: "ESB" },
  status: { code: "0000", message: "SUCCESS" },
  body: { systems: { CIS: "UP", OMS: "UP", MDMS: "UP", GIS: "UP" } },
};

test("callTibco sends the service key and unwraps the body", async () => {
  const calls = [];
  const result = await callTibco(ENV, "/esb/ping", { fetchImpl: fakeFetch(200, PING_OK, calls) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.body, PING_OK.body);
  assert.equal(calls[0].url, "https://tibco.test/esb/ping");
  assert.equal(calls[0].init.headers["X-Service-Key"], "k-1");
});

test("callTibco reports a missing configuration without calling out", async () => {
  const calls = [];
  const result = await callTibco({}, "/esb/ping", { fetchImpl: fakeFetch(200, PING_OK, calls) });
  assert.equal(result.ok, false);
  assert.equal(result.error.kind, "not_configured");
  assert.equal(calls.length, 0);
});

test("callTibco maps 401 to unauthorized", async () => {
  const result = await callTibco(ENV, "/esb/ping", {
    fetchImpl: fakeFetch(401, { status: { code: "4010", message: "Missing or invalid service key." }, body: null }),
  });
  assert.equal(result.error.kind, "unauthorized");
  assert.equal(result.error.code, "4010");
});

test("callTibco maps a non-0000 status to tibco_error", async () => {
  const result = await callTibco(ENV, "/esb/ping", {
    fetchImpl: fakeFetch(200, { status: { code: "2001", message: "Account not found" }, body: null }),
  });
  assert.equal(result.error.kind, "tibco_error");
  assert.equal(result.error.message, "Account not found");
});

test("callTibco maps a network failure to unavailable", async () => {
  const result = await callTibco(ENV, "/esb/ping", { fetchImpl: async () => { throw new TypeError("fetch failed"); } });
  assert.equal(result.error.kind, "unavailable");
});

test("callTibco times out", async () => {
  const hang = (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
  });
  const result = await callTibco(ENV, "/esb/ping", { fetchImpl: hang, timeoutMs: 20 });
  assert.equal(result.error.kind, "timeout");
});

test("getHealth reports every tier up and hides internal details", async () => {
  const health = await getHealth(ENV, { fetchImpl: fakeFetch(200, PING_OK) });
  assert.equal(health.ok, true);
  assert.equal(health.tiers.tibco.status, "up");
  assert.equal(health.tiers.tibco.systems.CIS, "UP");
  const text = JSON.stringify(health);
  assert.ok(!text.includes("tibco.test"), "no TIBCO URL in the browser response");
  assert.ok(!text.includes("k-1"), "no service key in the browser response");
  assert.ok(!text.includes("t-1"), "no ESB transaction id in the browser response");
});

test("getHealth reports TIBCO down when it cannot be reached", async () => {
  const health = await getHealth(ENV, { fetchImpl: async () => { throw new TypeError("fetch failed"); } });
  assert.equal(health.ok, false);
  assert.equal(health.tiers.tibco.status, "down");
  assert.equal(health.tiers.tibco.reason, "unavailable");
});
