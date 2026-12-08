import { test } from "node:test";
import assert from "node:assert/strict";
import esbPing from "../tibco-mock/netlify/functions/esb-ping.mjs";

const URL = "http://mock.test/esb/ping";

test("mock TIBCO rejects a request without the service key", async (t) => {
  t.after(() => delete process.env.TIBCO_SERVICE_KEY);
  process.env.TIBCO_SERVICE_KEY = "secret-123";
  const res = await esbPing(new Request(URL));
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.status.code, "4010");
  assert.equal(body.body, null);
});

test("mock TIBCO rejects a wrong service key", async (t) => {
  t.after(() => delete process.env.TIBCO_SERVICE_KEY);
  process.env.TIBCO_SERVICE_KEY = "secret-123";
  const res = await esbPing(new Request(URL, { headers: { "X-Service-Key": "secret-124" } }));
  assert.equal(res.status, 401);
});

test("mock TIBCO answers ping with the ESB envelope", async (t) => {
  t.after(() => delete process.env.TIBCO_SERVICE_KEY);
  process.env.TIBCO_SERVICE_KEY = "secret-123";
  const res = await esbPing(new Request(URL, { headers: { "X-Service-Key": "secret-123" } }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status.code, "0000");
  assert.equal(body.header.system, "ESB");
  assert.match(body.header.transactionId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(Object.keys(body.body.systems).sort(), ["CIS", "GIS", "MDMS", "OMS"]);
});

test("mock TIBCO reports a missing key configuration as a server error", async () => {
  delete process.env.TIBCO_SERVICE_KEY;
  const res = await esbPing(new Request(URL, { headers: { "X-Service-Key": "anything" } }));
  assert.equal(res.status, 500);
  assert.equal((await res.json()).status.code, "5000");
});
