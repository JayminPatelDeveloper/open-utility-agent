// The assistant's network, manifest and site actions, driven through the real Cognizant
// runtime with a scripted model (no LLM provider is called). The page object talks to a
// real local wrapper and mock TIBCO started by scripts/dev.mjs.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../web/site/runtime/actions.js";
import { AgentNetwork } from "../web/site/runtime/kernel.js";
import { runAgent } from "../web/site/runtime/runner.js";
import { TraceBus } from "../web/site/runtime/trace.js";
import { ScriptedModel } from "./support/scripted_model.mjs";
import { startDev } from "../scripts/dev.mjs";
import { ApiClient } from "../web/site/js/api-client.js";
import { App } from "../web/site/js/app.js";
import { registerActions } from "../web/site/site-actions.js";
import { AssistantMount } from "../web/site/site.js";

const NETWORK = "southwest_valley_power";
const BASE = "http://localhost:8888";
const CALL_BUDGET = 16000;
const SITE = new URL("../web/site/", import.meta.url);

let dev;
before(async () => {
  dev = await startDev({ webPort: 28888, tibcoPort: 28889, quiet: true });
  ApiClient.base = dev.webOrigin;
});
after(() => dev.close());

async function load() {
  const config = JSON.parse(await readFile(new URL(`${NETWORK}.network.json`, SITE), "utf8"));
  const manifest = JSON.parse(await readFile(new URL("agent-manifest.json", SITE), "utf8"));
  return { config, manifest, network: new AgentNetwork(config, NETWORK) };
}

async function registry() {
  const r = new ActionRegistry();
  await registerActions({ register: r.register.bind(r, { base: BASE, network: NETWORK }) });
  return r;
}

function context(loaded, reg, model) {
  return {
    network: loaded.network,
    manifest: loaded.manifest,
    actions: reg,
    baseOrigin: BASE,
    displayOrigin: new URL(BASE).host,
    trace: new TraceBus(),
    isTop: true,
    frontMan: loaded.network.findFrontMan(),
    history: [],
    llm: model,
    confirmWebsiteActions: async () => true,
  };
}

async function runAction(reg, name, args = {}) {
  const entry = reg.catalog({ base: BASE, network: NETWORK }).find((e) => e.name === name);
  const plan = reg.prepare({ kind: "action", action: entry.ref, arguments: args });
  const receipts = await reg.execute(plan, async () => true, `test-${name}`);
  return receipts[0].result;
}

test("the manifest lists exactly the registered actions", async () => {
  const { manifest } = await load();
  const reg = await registry();
  const names = reg.catalog({ base: BASE, network: NETWORK }).map((e) => e.name).sort();
  assert.deepEqual(names, [...manifest.actions.agentTools].sort());
  assert.equal(manifest.networks[0].front_man, "swvp_service_desk");
});

test("signed out: the state says so and offers the sign-in form", async () => {
  App.page.signOut();
  const reg = await registry();
  const state = await runAction(reg, "get_portal_state");
  assert.equal(state.signedIn, false);
  assert.equal(state.customer, null);
  assert.match(state.signIn, /Never ask for a username or password/);
  assert.ok(state.comingSoon.some((s) => /photo/.test(s)));
  assert.ok(!state.comingSoon.some((s) => /arrangement|stopping|transferring|outage/.test(s)), "arrangements, moves and outages are available now");
});

test("the front agent reads state through the runtime, within the call budget", async (t) => {
  const loaded = await load();
  const reg = await registry();
  const model = new ScriptedModel([{ tool: "website_get_portal_state", arguments: {} }, { text: "You are not signed in yet." }]);
  const ctx = context(loaded, reg, model);
  const result = await runAgent(ctx, ctx.frontMan, "What do I owe?", null, []);
  assert.ok(model.toolNames(0).includes("website_get_portal_state"));
  assert.ok(model.toolNames(0).includes("website_open_sign_in"));
  assert.equal(model.toolResults(1)[0].status, "succeeded");
  assert.match(result.text, /not signed in/);
  checkCallSize(t, ctx.frontMan, model.calls[0]);
});

/** Fail when one model call sends more than CALL_BUDGET characters of prompt and tools. */
function checkCallSize(t, agent, sent) {
  const size = sent.messages[0].content.length + JSON.stringify(sent.tools).length;
  t.diagnostic(`${agent}: each model call sends ${size} characters of prompt and tool definitions.`);
  if (process.env.BUDGET_DETAIL) {
    t.diagnostic(`prompt ${sent.messages[0].content.length}`);
    for (const tool of sent.tools) t.diagnostic(`${JSON.stringify(tool).length} ${tool.function?.name ?? tool.name}`);
  }
  assert.ok(size <= CALL_BUDGET, `${agent}: each model call sends ${size} characters, more than ${CALL_BUDGET}.`);
}

const SPECIALISTS = ["swvp_billing", "swvp_service_orders", "swvp_outages"];

test("each specialist's model call is within the call budget and names the site for the free model", async (t) => {
  const loaded = await load();
  const reg = await registry();
  const marker = /Southwest Valley Power/;
  for (const name of SPECIALISTS) {
    const model = new ScriptedModel([{ text: "Nothing to do." }]);
    const ctx = context(loaded, reg, model);
    await runAgent(ctx, name, "Say what is missing.", null, []);
    const sent = model.calls[0];
    // The site's free model serves only prompts that name the site (web/wrapper/llm.mjs).
    assert.match(sent.messages[0].content, marker, `${name} names the site`);
    assert.doesNotMatch(sent.messages[0].content, /PRESENTATION:/, `${name} gets no widget rules: only the front desk's presentation is shown`);
    assert.match(sent.messages[0].content, /cannot see the chat/, `${name} knows it works from its request alone`);
    checkCallSize(t, name, sent);
  }
});

test("permissions: the front desk changes nothing on the account; each irreversible action belongs to one specialist", async () => {
  const loaded = await load();
  const reg = await registry();
  const irreversible = reg.catalog({ base: BASE, network: NETWORK }).filter((e) => e.effect === "irreversible").map((e) => `website_${e.name}`);
  const agents = loaded.config.tools.filter((tool) => tool.instructions);
  const desk = agents.find((a) => a.name === "swvp_service_desk");
  assert.deepEqual(desk.tools.filter((tool) => irreversible.includes(tool)), [], "the front desk lists no irreversible action");
  for (const name of SPECIALISTS) assert.ok(desk.tools.includes(name), `the front desk can hand over to ${name}`);
  for (const action of irreversible) {
    const owners = agents.filter((a) => a.tools.includes(action)).map((a) => a.name);
    assert.equal(owners.length, 1, `${action} has exactly one owner, not ${owners.join(", ")}`);
    assert.ok(SPECIALISTS.includes(owners[0]), `${action} belongs to a specialist`);
  }
  for (const name of SPECIALISTS) {
    const spec = agents.find((a) => a.name === name);
    assert.deepEqual(spec.function.parameters.required, ["request"], `${name} takes plain text`);
    assert.ok(!spec.tools.some((tool) => /^https:/.test(tool)), `${name} calls no partner site`);
    assert.equal(spec.allow, undefined, `${name} sends nothing private anywhere`);
    assert.match(spec.instructions, /\{specialist_rules\}/);
  }
  // Partner calls stay on the front desk, so a partner's answer takes no extra hop.
  assert.ok(desk.tools.some((tool) => /city_of_sunvale_utilities$/.test(tool)));
  assert.ok(desk.tools.some((tool) => /desert_peak_gas$/.test(tool)));
});

test("the timing line counts model calls and names the agents a message used", async () => {
  const loaded = await load();
  const reg = await registry();
  const model = new ScriptedModel([
    { tool: "swvp_billing", arguments: { request: "Turn on paperless billing." } },
    { text: "Paperless needs a signed-in visitor." },
    { text: "Please sign in first." },
  ]);
  const trace = new TraceBus();
  const lines = [];
  const show = AssistantMount.showTiming;
  AssistantMount.showTiming = (text) => lines.push(text);
  try {
    AssistantMount.watchTiming(trace);
    // The runtime's LLM client opens a model_call span for each call; the scripted model does not.
    const llm = { chat: async (request) => {
      const span = trace.start("model_call", { parent: request.parentSpan });
      try { return await model.chat(request); } finally { trace.end(span); }
    } };
    const ctx = { ...context(loaded, reg, model), trace, llm };
    const run = trace.start("run", { input: "Turn on paperless billing." });
    await runAgent(ctx, ctx.frontMan, "Turn on paperless billing.", run, []);
    trace.end(run);
  } finally {
    AssistantMount.showTiming = show;
  }
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Answered in \d+\.\d s · 3 model calls \(\d+\.\d s\) · front desk → billing$/);
  assert.equal(AssistantMount.timingText({ startedAt: 0, calls: 1, modelMs: 1500, agents: [] }, 2000, "error"), "Stopped after 2.0 s · 1 model call (1.5 s)");
});

test("a copied CRUSE record line is recognised so the page can hide it", () => {
  assert.ok(AssistantMount.RECORD_LINE.test("CRUSE presentation turn: s1605"));
  assert.ok(AssistantMount.RECORD_LINE.test("  CRUSE presentation turn: s370 "));
  assert.ok(!AssistantMount.RECORD_LINE.test("Your CRUSE presentation turn: s1 was fine, and more text"));
  const lines = new RegExp(AssistantMount.RECORD_LINE.source, "gm");
  assert.equal("Tips below.\nCRUSE presentation turn: s9\nWant to switch?".replace(lines, ""), "Tips below.\n\nWant to switch?");
});

/** Confirm a website action the way the browser does: the site's review first, then yes. */
function confirmLikeTheBrowser(shownList) {
  return async (items) => {
    const shown = await AssistantMount.dialogContent({ ...items[0], origin: BASE });
    shownList.push(shown);
    if (shown.refusal) throw new Error(shown.refusal);
    return true;
  };
}

test("a payment through the billing specialist: one hand-over, the browser confirms, the front desk gives the confirmation", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("james.carter", "demo-james")).ok, true);
  const pastDue = App.page.customer.pastDueCents / 100;
  const loaded = await load();
  const reg = await registry();
  const model = new ScriptedModel([
    { tool: "swvp_billing", arguments: { request: "Pay the past-due balance." } },
    { tool: "website_get_portal_state", arguments: {} },
    { tool: "website_pay_bill", arguments: { amount: pastDue } },
    { text: "Paid. Confirmation PMT-000000." },
    { text: "Your past-due balance is paid." },
  ]);
  const shown = [];
  const ctx = { ...context(loaded, reg, model), confirmWebsiteActions: confirmLikeTheBrowser(shown) };
  await runAgent(ctx, ctx.frontMan, "Pay my past-due balance.", null, []);
  assert.ok(!model.toolNames(0).includes("website_pay_bill"), "the front desk cannot pay");
  assert.ok(model.toolNames(1).includes("website_pay_bill"), "the billing specialist can");
  assert.equal(model.calls[1].messages.length, 2, "the specialist sees only its own request, not the chat");
  assert.match(model.calls[1].messages[1].content, /Pay the past-due balance/);
  assert.equal(shown[0].title, "Make this payment?", "the browser still asks the visitor");
  const receipt = model.toolResults(3).at(-1);
  assert.equal(receipt.status, "succeeded");
  assert.match(receipt.result.receipt.confirmation, /^PMT-\d{6}$/);
  assert.equal(App.page.customer.pastDueCents, 0);
});

test("an outage through the outage specialist, then the breaker follow-up in a later message", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("maria.lopez", "demo-maria")).ok, true);
  const loaded = await load();
  const reg = await registry();
  const model = new ScriptedModel([
    { tool: "swvp_outages", arguments: { request: "Power out at the visitor's home." } },
    { tool: "website_report_outage", arguments: {} },
    { text: "The meter has power. Check the main breaker." },
    { text: "Your meter has power. Please check your main breaker." },
    { tool: "swvp_outages", arguments: { request: "Power still out at home, breaker checked." } },
    { tool: "website_report_outage", arguments: { breakerChecked: true } },
    { text: "A crew will check the connection." },
    { text: "A crew will check the connection at your meter." },
  ]);
  const shown = [];
  const ctx = { ...context(loaded, reg, model), confirmWebsiteActions: confirmLikeTheBrowser(shown) };
  await runAgent(ctx, ctx.frontMan, "My power is out.", null, []);
  const first = model.toolResults(2)[0];
  assert.equal(first.result.report.outcome, "meter_has_power");
  assert.match(first.result.nextForAssistant, /breakerChecked true/, "the next step reaches the specialist");
  await runAgent(ctx, ctx.frontMan, "I checked the breaker and it is still out.", null, []);
  const second = model.toolResults(6)[0];
  assert.equal(second.result.report.outcome, "customer_side");
  assert.match(shown[1].details.Breaker, /Checked/);
});

test("open_sign_in opens the page's form and never signs in", async () => {
  App.page.signOut();
  const reg = await registry();
  const result = await runAction(reg, "open_sign_in");
  assert.equal(result.ok, true);
  assert.equal(App.page.signInOpen, true);
  assert.equal(App.page.customer, null);
  App.page.closeSignIn();
});

test("go_to_section shows a section; the page refuses an unknown one", async () => {
  const reg = await registry();
  const result = await runAction(reg, "go_to_section", { section: "impact" });
  assert.deepEqual(result, { ok: true, currentSection: "impact" });
  assert.equal(App.page.section, "impact");
  const refused = App.page.goTo("billing-history");
  assert.equal(refused.ok, false);
  assert.equal(App.page.section, "impact", "a refused call changes nothing");
});

test("signed in: the agent gets a masked summary only", async () => {
  const signedIn = await App.page.signIn("maria.lopez", "demo-maria");
  assert.equal(signedIn.ok, true);
  const reg = await registry();
  const state = await runAction(reg, "get_portal_state");
  assert.equal(state.signedIn, true);
  assert.equal(state.customer.name, "Maria L.");
  assert.equal(state.customer.account, "••2177");
  assert.match(state.customer.balance, /^\$\d+\.\d\d$/);
  const text = JSON.stringify(state);
  for (const secret of ["4421002177", "7731004421", "maria.lopez@example.com", "555-0101", "SM-88213440", "Lopez", "token"]) {
    assert.ok(!text.includes(secret), `agent state must not contain ${secret}`);
  }
  assert.deepEqual(state.customer.programs, { "AutoPay": "Off", "Paperless billing": "Off", "Budget billing": "Off", "Outage alerts": "On", "Time-of-Day rate": "Off" });
  assert.equal(App.page.customer.programs.budgetBilling, false, "the page keeps its own field names");
  const again = await runAction(reg, "open_sign_in");
  assert.equal(again.ok, false);
  assert.match(again.reason, /already signed in/);
});

test("get_bill_details explains Maria's latest bill with masked data", async () => {
  const reg = await registry();
  const details = await runAction(reg, "get_bill_details");
  assert.equal(details.ok, true);
  assert.equal(details.latest.days, 33);
  assert.equal(details.history.length, 13);
  const keys = details.explanation.drivers.map((d) => d.key);
  for (const k of ["usage", "days", "tier", "weather"]) assert.ok(keys.includes(k), `driver ${k}`);
  assert.equal(details.explanation.budgetBilling.eligible, true);
  const text = JSON.stringify(details);
  for (const secret of ["4421002177", "7731004421", "maria.lopez@example.com", "Lopez"]) {
    assert.ok(!text.includes(secret), `bill details must not contain ${secret}`);
  }
});

test("James's account summary says why budget billing is not available yet", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("james.carter", "demo-james")).ok, true);
  const reg = await registry();
  const state = await runAction(reg, "get_portal_state");
  assert.match(state.customer.budgetBillingAvailability, /past-due balance paid or on a payment arrangement/);
  const bills = await runAction(reg, "get_bill_details");
  assert.equal(bills.explanation.budgetBilling.note, state.customer.budgetBillingAvailability, "both tools give the same rule");
});

test("get_bill_details refuses when signed out", async () => {
  App.page.signOut();
  const reg = await registry();
  const details = await runAction(reg, "get_bill_details");
  assert.equal(details.ok, false);
  assert.match(details.reason, /not signed in/);
});

test("a wrong password is refused on the page with a plain message", async () => {
  App.page.signOut();
  const result = await App.page.signIn("maria.lopez", "wrong");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "invalid_credentials");
  assert.equal(App.page.customer, null);
});

test("a different signed-in customer is a different chat identity", () => {
  assert.equal(AssistantMount.identityOf({ customer: null }), null);
  const maria = AssistantMount.identityOf({ customer: { name: "Maria L.", account: "••2177" } });
  const james = AssistantMount.identityOf({ customer: { name: "James C.", account: "••2208" } });
  assert.notEqual(maria, james);
  assert.equal(maria, AssistantMount.identityOf({ customer: { name: "Maria L.", account: "••2177" } }));
});

test("site.js has a greeting and a dialog for each irreversible action", async () => {
  assert.ok(AssistantMount.GREETING.length > 20);
  const reg = await registry();
  const irreversible = reg.catalog({ base: BASE, network: NETWORK }).filter((e) => e.effect === "irreversible").map((e) => e.name).sort();
  assert.deepEqual(irreversible, ["extend_due_date", "pay_bill", "report_outage", "request_move", "set_program", "set_up_payment_arrangement"]);
  assert.deepEqual(Object.keys(AssistantMount.DIALOGS).sort(), irreversible);
});

/** Runs an irreversible action the way the browser does: dialog content first, then the visitor's answer. */
async function runConfirmed(reg, name, args, answer) {
  const entry = reg.catalog({ base: BASE, network: NETWORK }).find((e) => e.name === name);
  const plan = reg.prepare({ kind: "action", action: entry.ref, arguments: args });
  let shown = null;
  try {
    const receipts = await reg.execute(plan, async (items) => {
      shown = await AssistantMount.dialogContent({ ...items[0], origin: BASE });
      // site.js review() throws the site's reason; the runtime reports it to the agent.
      if (shown.refusal) throw new Error(shown.refusal);
      return answer;
    }, `test-${name}`);
    return { receipt: receipts?.[0], shown };
  } catch (error) {
    return { receipt: null, shown, error };
  }
}

test("pay_bill: the dialog shows the site's review, and declining pays nothing", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("james.carter", "demo-james")).ok, true);
  const before = App.page.customer;
  const reg = await registry();
  const pastDue = before.pastDueCents / 100;
  const { receipt, shown } = await runConfirmed(reg, "pay_bill", { amount: pastDue }, false);
  assert.equal(shown.title, "Make this payment?");
  assert.equal(shown.details.Amount, before.pastDue);
  assert.equal(shown.details.From, "Bank account ••7310");
  assert.match(shown.details.Disconnection, /Cancelled/);
  assert.notEqual(receipt?.status, "succeeded");
  await App.page.refreshAccount();
  assert.equal(App.page.customer.balance, before.balance, "declining changes nothing");
});

test("pay_bill: confirming pays, cancels the disconnection and counts the impact", async () => {
  const before = App.page.customer;
  const reg = await registry();
  const { receipt } = await runConfirmed(reg, "pay_bill", { amount: before.pastDueCents / 100 }, true);
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.ok, true);
  assert.match(receipt.result.receipt.confirmation, /^PMT-\d{6}$/);
  assert.equal(App.page.customer.pastDueCents, 0);
  assert.equal(App.page.customer.disconnectNotice, null);
  const totals = App.page.impact.totals();
  assert.equal(totals.callsAvoided, 1);
  assert.equal(totals.disconnects, 1);
  assert.equal(totals.truckRolls, 2, "standard meter: field disconnect and reconnect avoided");
  assert.ok(!JSON.stringify(receipt.result).includes("token"), "no tokens reach the agent");
});

test("set_program: budget billing becomes available once past due is paid", async () => {
  const reg = await registry();
  const { receipt, shown } = await runConfirmed(reg, "set_program", { program: "budget_billing", enroll: true }, true);
  assert.equal(shown.details.Program, "Budget billing");
  assert.match(shown.details["Terms 1"], /Monthly budget amount: \$\d+\.00/);
  assert.equal(receipt.status, "succeeded");
  assert.equal(App.page.customer.programs.budgetBilling, true);
});

test("set_program: refused budget billing opens no dialog and explains why", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("james.carter", "demo-james")).ok, true);
  const reg = await registry();
  const { receipt, shown, error } = await runConfirmed(reg, "set_program", { program: "budget_billing", enroll: true }, true);
  assert.match(shown.refusal, /past-due balance/);
  assert.match(error.message, /past-due balance/);
  assert.notEqual(receipt?.status, "succeeded");
  assert.equal(App.page.customer.programs.budgetBilling, false);
});

test("an irreversible action without a review is refused", async () => {
  App.page.cancelPending();
  const result = await App.page.payBill(1000);
  assert.equal(result.ok, false);
  assert.match(result.reason, /Review the payment first/);
});

test("set_up_payment_arrangement: state offers choices, the dialog shows the schedule, confirming cancels the disconnection", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("james.carter", "demo-james")).ok, true);
  const state = await App.page.getState();
  const offer = state.customer.arrangementOptions;
  assert.equal(offer.available, true);
  assert.deepEqual(offer.choices.map((c) => c.months), [2, 3, 4, 6]);
  assert.equal(offer.downPayment, "$38.00");
  assert.ok(!JSON.stringify(offer).includes("Cents"), "the offer is money as text");

  const reg = await registry();
  const declined = await runConfirmed(reg, "set_up_payment_arrangement", { months: 3 }, false);
  assert.equal(declined.shown.title, "Set up this payment arrangement?");
  assert.match(declined.shown.details["Down payment today"], /^\$38\.00 from Bank account ••7310$/);
  assert.match(declined.shown.details["Installment 3"], /^\$49\.09, added to the bill due /);
  assert.match(declined.shown.details.Disconnection, /Cancelled/);
  await App.page.refreshAccount();
  assert.equal(App.page.customer.paymentArrangement, null, "declining sets up nothing");

  const { receipt } = await runConfirmed(reg, "set_up_payment_arrangement", { months: 3 }, true);
  assert.equal(receipt.status, "succeeded");
  assert.match(receipt.result.receipt.confirmation, /^ARR-\d{6}$/);
  const c = App.page.customer;
  assert.equal(c.pastDueCents, 0);
  assert.equal(c.disconnectNotice, null);
  assert.equal(c.paymentArrangement.status, "Active");
  assert.equal(c.paymentArrangement.remaining, "$147.23");
  assert.equal(c.arrangementOptions.available, false);
  const totals = App.page.impact.totals();
  assert.equal(totals.disconnects, 1);
  assert.equal(totals.truckRolls, 2);
  assert.equal(totals.minutes, 9, "an arrangement call is a long call");
});

test("set_up_payment_arrangement: a second arrangement and an invalid length are refused without a dialog", async () => {
  const reg = await registry();
  const again = await runConfirmed(reg, "set_up_payment_arrangement", { months: 3 }, true);
  assert.match(again.shown.refusal, /already has an active payment arrangement/);
  App.page.signOut();
  assert.equal((await App.page.signIn("maria.lopez", "demo-maria")).ok, true);
  const none = await runConfirmed(reg, "set_up_payment_arrangement", { months: 3 }, true);
  assert.match(none.shown.refusal, /no past-due balance/);
  assert.match((await App.page.getState()).customer.arrangementOptions.note, /no past-due balance/);
});

test("the widget example in the instructions renders as a widget", async () => {
  const { parseAgentResponse } = await import("../web/site/runtime/cruse.js");
  const { network } = await load();
  const instructions = network.getAgentSpec("swvp_service_desk").instructions;
  const fence = instructions.match(/```cruse-ui\n[\s\S]*?\n```/);
  assert.ok(fence, "the example fence is in the front agent's instructions");
  // A reply written the way the instructions show becomes text plus one choice widget.
  const reply = parseAgentResponse(`Pick how many months.\n\n${fence[0]}`);
  assert.equal(reply.text, "Pick how many months.");
  assert.equal(reply.presentation.components[0].kind, "choice");
  assert.equal(reply.presentationIssues, undefined);
  assert.match(instructions, /Never write a tool call as text/);
});

test("find_service_address and request_move: lookup, dialog with both addresses, confirm schedules the move", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("priya.shah", "demo-priya")).ok, true);
  const reg = await registry();
  const entry = (n) => reg.catalog({ base: BASE, network: NETWORK }).find((e) => e.name === n);
  assert.equal(entry("find_service_address").effect, "read");
  const [found] = await reg.execute(reg.prepare({ kind: "action", action: entry("find_service_address").ref, arguments: { query: "2210 willow" } }), async () => true);
  assert.equal(found.status, "succeeded");
  assert.equal(found.result.matches[0].addressId, "P-2210");
  assert.equal(found.result.matches[0].availableForMoveIn, true);

  const state = await App.page.getState();
  const moveDate = state.customer.moveDates.earliest;
  const declined = await runConfirmed(reg, "request_move", { type: "transfer", moveDate, newAddressId: "P-2210" }, false);
  assert.equal(declined.shown.title, "Schedule this move?");
  assert.match(declined.shown.details["Stop at 512 Juniper Ridge Rd, Sunvale"], /remotely at 12:01 am/);
  assert.match(declined.shown.details["Start at 2210 Willow Bend Ct, Sunvale"], /remotely/);
  assert.equal(declined.shown.details.Deposit, "None");
  assert.match(declined.shown.details["Moves with you"], /AutoPay/);
  await App.page.refreshAccount();
  assert.equal(App.page.customer.scheduledMove, null, "declining schedules nothing");

  const { receipt } = await runConfirmed(reg, "request_move", { type: "transfer", moveDate, newAddressId: "P-2210" }, true);
  assert.equal(receipt.status, "succeeded");
  assert.match(receipt.result.receipt.confirmation, /^SO-\d{6}$/);
  assert.match(receipt.result.receipt.dateNote, /earliest date/, "the earliest date is said to be the earliest");
  assert.equal(App.page.customer.scheduledMove.start.address, "2210 Willow Bend Ct, Sunvale");
  // The new home and date also go into private context (sly_data), outside the result.
  assert.deepEqual(receipt.slyData, { new_home_address: "2210 Willow Bend Ct, Sunvale", move_date: moveDate });
  assert.equal(Object.hasOwn(receipt.result, "sly_data"), false, "the result the model reads has no sly_data");
  const [read] = await reg.execute(reg.prepare({ kind: "action", action: entry("get_portal_state").ref, arguments: {} }), async () => true);
  assert.deepEqual(read.slyData, { new_home_address: "2210 Willow Bend Ct, Sunvale", move_date: moveDate }, "a later chat turn gets it from the state too");
  const totals = App.page.impact.totals();
  assert.equal(totals.truckRolls, 2);
  assert.equal(totals.minutes, 10);
});

test("request_move: occupied, out-of-area and second moves are refused without a dialog", async () => {
  const reg = await registry();
  // With a move scheduled, no move dates are offered, and a second move is refused.
  assert.equal(App.page.customer.moveDates, null);
  assert.match(App.page.customer.scheduledMove.changes, /customer care/i);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const again = await runConfirmed(reg, "request_move", { type: "stop", moveDate: tomorrow }, true);
  assert.match(again.shown.refusal, /already a move scheduled/);
  App.page.signOut();
  assert.equal((await App.page.signIn("maria.lopez", "demo-maria")).ok, true);
  const moveDate = App.page.customer.moveDates.earliest;
  const taken = await runConfirmed(reg, "request_move", { type: "transfer", moveDate, newAddressId: "P-1105" }, true);
  assert.match(taken.shown.refusal, /active under another customer/);
  const away = await runConfirmed(reg, "request_move", { type: "transfer", moveDate, newAddressId: "X-0018" }, true);
  assert.match(away.shown.refusal, /outside the Southwest Valley Power service area/);
});

test("get_outage_status and report_outage: Maria's meter has power, so breaker steps and no crew", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("maria.lopez", "demo-maria")).ok, true);
  const reg = await registry();
  const status = await runAction(reg, "get_outage_status", {});
  assert.equal(status.address, "1420 Cedar Ln, Sunvale");
  assert.equal(status.yourAddress, true);
  assert.equal(status.activeOutage, null);
  assert.equal(status.allActiveOutages[0].outageId, "OUT-2041");
  assert.equal(App.page.section, "outages");

  const { shown, receipt } = await runConfirmed(reg, "report_outage", {}, true);
  assert.equal(shown.title, "Report this outage?");
  assert.equal(shown.details.Address, "1420 Cedar Ln, Sunvale");
  assert.match(shown.details["What happens"], /check your smart meter first/);
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.report.outcome, "meter_has_power");
  assert.equal(receipt.result.report.crewSent, false);
  assert.equal(App.page.impact.totals().truckRolls, 1);
  assert.match(receipt.result.nextForAssistant, /call website_report_outage again right away with breakerChecked true/);
  assert.match(receipt.result.nextForAssistant, /give report\.nextSteps as written/);
  const after = await runAction(reg, "get_outage_status", {});
  assert.match(after.nextForAssistant, /breakerChecked true/, "the next step is there in a later turn too");

  const second = await runConfirmed(reg, "report_outage", { breakerChecked: true }, true);
  assert.equal(second.receipt.result.report.outcome, "customer_side");
  assert.match(second.shown.details.Breaker, /Checked/);
});

test("report_outage while signed out: Copper Creek links to the known outage; a hazard goes first", async () => {
  App.page.signOut();
  const reg = await registry();
  const [found] = await reg.execute(reg.prepare({ kind: "action", action: reg.catalog({ base: BASE, network: NETWORK }).find((e) => e.name === "find_service_address").ref, arguments: { query: "sage hill" } }), async () => true);
  const id = found.result.matches[0].addressId;
  const status = await runAction(reg, "get_outage_status", { addressId: id });
  assert.equal(status.activeOutage.outageId, "OUT-2041");

  const merged = await runConfirmed(reg, "report_outage", { addressId: id }, true);
  assert.match(merged.shown.details["What happens"], /linked to outage OUT-2041/);
  assert.equal(merged.receipt.result.report.outcome, "merged");

  const hazard = await runConfirmed(reg, "report_outage", { addressId: id, hazard: true }, true);
  assert.equal(hazard.shown.details.Hazard, "Downed or sparking lines");
  assert.equal(hazard.receipt.result.report.outcome, "hazard");
  assert.equal(App.page.impact.totals().tasks, 2, "signed-out reports still count on the Impact page");

  const noAddress = await runConfirmed(reg, "report_outage", {}, true);
  assert.match(noAddress.shown.refusal, /sign in/);
});

test("private context: a scheduled move's new home goes to partners as sly_data, outside the model's messages", async () => {
  const loaded = await load();
  const desk = loaded.config.tools.find((tool) => tool.name === "swvp_service_desk");
  assert.deepEqual(desk.allow.to_downstream.sly_data, ["new_home_address", "move_date"], "partners get the new home and date");
  assert.deepEqual(desk.allow.to_upstream.sly_data, ["new_home_address", "move_date"], "the chat keeps them and shows them to the visitor");
  assert.equal(desk.allow.from_downstream, undefined, "nothing private comes back from partners");
  assert.match(JSON.stringify(desk.instructions), /Never add a date, address, name or account/);

  // Through the runtime: the front desk hands the move to the service orders specialist,
  // whose action writes the private fields. They come back to the front desk, which sends
  // them to partners, and no model ever reads them.
  App.page.signOut();
  assert.equal((await App.page.signIn("priya.shah", "demo-priya")).ok, true);
  const moveDate = (await App.page.getState()).customer.moveDates.earliest;
  const reg = await registry();
  const model = new ScriptedModel([
    { tool: "swvp_service_orders", arguments: { request: `Transfer on ${moveDate}.` } },
    { tool: "website_request_move", arguments: { type: "transfer", moveDate, newAddressId: "P-2210" } },
    { text: "Scheduled: service order SO-000000." },
    { text: "Your move is scheduled." },
  ]);
  const shown = [];
  const ctx = { ...context(loaded, reg, model), slyData: {}, confirmWebsiteActions: confirmLikeTheBrowser(shown) };
  await runAgent(ctx, ctx.frontMan, "Move my service to 2210 Willow Bend Ct.", null, []);
  assert.equal(shown[0].title, "Schedule this move?");
  assert.deepEqual(ctx.slyData, { new_home_address: "2210 Willow Bend Ct, Sunvale", move_date: moveDate }, "the front desk holds the new home for partners");
  const seen = JSON.stringify(model.calls.map((call) => call.messages));
  assert.ok(seen.includes("SO-"), "the model gets the service order number");
  assert.ok(!seen.includes("sly_data") && !seen.includes("new_home_address"), "the model never gets the private field");
});

/** The visitor in SWVP's move window: find and choose a home, pick a date, review, schedule. */
function moveWindowVisitor(choice, seen) {
  return async (items) => {
    const args = items[0].arguments;
    const refusal = AssistantMount.moveWindowRefusal(args);
    if (refusal) throw new Error(refusal);
    if (choice.search) await App.page.findAddress(choice.search);
    const addressId = choice.addressId ?? App.page.newHome?.addressId;
    const review = await AssistantMount.prepareMove(args, { type: choice.type, addressId, moveDate: choice.moveDate });
    assert.equal(review.ok, true, review.reason);
    seen.push(AssistantMount.moveDetails(review.quote));
    return true;
  };
}

test("move window: the visitor chooses the new home and date on the page; no model ever reads the address", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("priya.shah", "demo-priya")).ok, true);
  const dates = (await App.page.getState()).customer.moveDates;
  const loaded = await load();
  const reg = await registry();
  const model = new ScriptedModel([
    { tool: "swvp_service_orders", arguments: { request: "Transfer, the earliest date." } },
    { tool: "website_request_move", arguments: { type: "transfer" } },
    { text: "Scheduled: service order SO-000000 to your new home." },
    { text: "Your move to your new home is scheduled." },
  ]);
  const shown = [];
  const ctx = { ...context(loaded, reg, model), slyData: {}, confirmWebsiteActions: moveWindowVisitor({ search: "2210 Willow Bend", addressId: "P-2210", moveDate: dates.earliest }, shown) };
  await runAgent(ctx, ctx.frontMan, "Move my electricity, water and gas to my new home.", null, []);
  assert.ok(model.toolNames(1).includes("website_request_move"));
  assert.ok(!model.toolNames(1).includes("website_find_service_address"), "service orders cannot search addresses: the visitor chooses in the window");
  assert.ok(Object.keys(shown[0]).some((k) => k.includes("2210 Willow Bend Ct")), "the visitor sees the address in the window");
  assert.match(shown[0]["Move date"], /earliest date available/);
  const receipt = model.toolResults(2).at(-1).result.receipt;
  assert.match(receipt.confirmation, /^SO-\d{6}$/);
  assert.match(JSON.stringify(receipt), /your new home/);
  assert.deepEqual(ctx.slyData, { new_home_address: "2210 Willow Bend Ct, Sunvale", move_date: dates.earliest }, "partners still get the new home privately");
  const seen = JSON.stringify(model.calls.map((call) => call.messages));
  assert.ok(!seen.includes("Willow Bend"), "no model ever reads the new home's address");
  // Later reads of the scheduled move hide it too, while still passing it privately.
  const entry = reg.catalog({ base: BASE, network: NETWORK }).find((e) => e.name === "get_portal_state");
  const [later] = await reg.execute(reg.prepare({ kind: "action", action: entry.ref, arguments: {} }), async () => true, "test-later");
  assert.ok(!JSON.stringify(later.result).includes("Willow Bend"), "the model's copy hides the address");
  assert.equal(later.slyData.new_home_address, "2210 Willow Bend Ct, Sunvale", "the private copy keeps it");
  // A second move is refused before any window opens.
  assert.match(AssistantMount.moveWindowRefusal({ type: "transfer" }), /already a move scheduled/);
});

test("move window: the visitor's date wins over the assistant's, and a home chosen on the Move page is used", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("priya.shah", "demo-priya")).ok, true);
  const dates = (await App.page.getState()).customer.moveDates;
  assert.equal((await App.page.findAddress("2210 Willow Bend")).ok, true);
  App.page.chooseNewHome("P-2210");
  assert.equal((await App.page.getState()).customer.newHomeOnPage.chosen, true);
  const reg = await registry();
  const later = new Date(Date.parse(`${dates.earliest}T12:00:00Z`) + 14 * 86400000).toISOString().slice(0, 10);
  const shown = [];
  const entry = reg.catalog({ base: BASE, network: NETWORK }).find((e) => e.name === "request_move");
  const plan = reg.prepare({ kind: "action", action: entry.ref, arguments: { type: "transfer", moveDate: dates.earliest } });
  const [done] = await reg.execute(plan, moveWindowVisitor({ moveDate: later }, shown), "test-window-date");
  assert.equal(done.status, "succeeded");
  assert.equal(done.result.receipt.moveDate, later, "the commit uses the window's review");
  assert.ok(!JSON.stringify(done.result).includes("Willow Bend"));
  assert.equal(done.slyData.move_date, later);
});

test("move window: the visitor can turn the assistant's transfer into a stop", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("maria.lopez", "demo-maria")).ok, true);
  const dates = (await App.page.getState()).customer.moveDates;
  const reg = await registry();
  const entry = reg.catalog({ base: BASE, network: NETWORK }).find((e) => e.name === "request_move");
  const plan = reg.prepare({ kind: "action", action: entry.ref, arguments: { type: "transfer" } });
  const shown = [];
  const [done] = await reg.execute(plan, moveWindowVisitor({ type: "stop", moveDate: dates.earliest }, shown), "test-window-stop");
  assert.equal(done.status, "succeeded");
  assert.equal(shown[0].Request, "Stop service");
  assert.match(done.result.receipt.confirmation, /^SO-\d{6}$/);
  assert.equal(done.result.receipt.start ?? null, null, "a stop starts nowhere");
});

test("showing the Move page says that nothing was moved and no window opened", async () => {
  const reg = await registry();
  const shown = await runAction(reg, "go_to_section", { section: "move" });
  assert.equal(shown.currentSection, "move");
  assert.match(shown.note, /nothing is scheduled and no move window is open/);
  assert.equal((await runAction(reg, "go_to_section", { section: "pay" })).note, undefined);
});

test("savings advice and a due date extension through the runtime (Maria)", async () => {
  App.page.signOut();
  assert.equal((await App.page.signIn("maria.lopez", "demo-maria")).ok, true);
  const reg = await registry();
  const advice = await runAction(reg, "get_savings_advice");
  assert.equal(advice.ok, true);
  assert.equal(advice.savings.recommendSwitch, true);
  assert.ok(advice.savings.topTips.some((t) => /after 10 pm/.test(t)));
  const state = await runAction(reg, "get_portal_state");
  const ext = state.customer.dueDateExtension;
  assert.equal(ext.available, true);
  const { receipt } = await runConfirmed(reg, "extend_due_date", { newDueDate: ext.latestNewDueDate }, true);
  assert.equal(receipt.status, "succeeded");
  assert.match(receipt.result.receipt.confirmation, /^EXT-\d{6}$/);
  assert.equal(App.page.customer.dueDate, ext.latestNewDueDate);
  assert.equal(App.page.customer.dueDateExtension.status, "Extended");
  const { receipt: tod } = await runConfirmed(reg, "set_program", { program: "time_of_day", enroll: true }, true);
  assert.equal(tod.status, "succeeded");
  assert.match(App.page.customer.ratePlan, /Time-of-Day \(TOD-1\) starts with the next bill/);
});
