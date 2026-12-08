// Renders the portal from App.page and wires the page's own controls to it.
// The assistant (site.js + site-actions.js) calls the same App.page methods, and every
// change re-renders through App.page.onChange, so page and chat always agree.

import { App } from "./app.js";
import { TASK_LABELS } from "./impact-model.js";
import { checkSystem } from "./status.js";

/** Demo credentials for "Use a demo customer". The customers are fictional. */
const DEMO_LOGINS = {
  "maria.lopez": "demo-maria",
  "james.carter": "demo-james",
  "priya.shah": "demo-priya",
};

const $ = (id) => document.getElementById(id);
const usd = (n) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n >= 1000 ? 0 : 2 });
const num = (n) => Math.round(n).toLocaleString("en-US");

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function sectionFromHash() {
  const id = location.hash.replace(/^#\/?/, "");
  return App.page.sectionIds().includes(id) ? id : "home";
}

function render(page) {
  // Navigation and views
  for (const id of page.sectionIds()) {
    const view = $(`view-${id}`);
    if (view) view.hidden = id !== page.section;
  }
  for (const link of document.querySelectorAll("[data-nav]")) {
    if (link.dataset.nav === page.section) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (sectionFromHash() !== page.section) history.replaceState(null, "", `#/${page.section}`);

  // Header sign-in state
  const c = page.customer;
  $("auth-signed-out").hidden = Boolean(c);
  $("auth-signed-in").hidden = !c;
  $("auth-who").textContent = c ? `${c.name} · Acct ${c.account}` : "";
  $("signin-panel").hidden = Boolean(c) || !page.signInOpen;
  $("signin-toggle").setAttribute("aria-expanded", String(!$("signin-panel").hidden));

  renderAccount(c);
  renderBill(page);
  renderPay(page);
  renderImpact(page.impact);

  // Load bills the first time the bill section is shown while signed in.
  if (page.section === "bill" && c && !page.bills && !page.billsError && !billsLoading) {
    billsLoading = true;
    $("bill-status").textContent = "Loading your bills…";
    page.loadBills().finally(() => { billsLoading = false; });
  }
}

let billsLoading = false;

const SVG_NS = "http://www.w3.org/2000/svg";

function svg(tag, attrs, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text != null) el.textContent = text;
  return el;
}

/** Simple bar chart of kWh per bill; the latest bar is highlighted. */
function drawUsageChart(container, history) {
  const W = 720, H = 220, pad = { l: 44, r: 8, t: 12, b: 34 };
  const max = Math.max(...history.map((h) => h.kwh)) * 1.1;
  const step = (W - pad.l - pad.r) / history.length;
  const bw = step * 0.66;
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", "aria-hidden": "true" });
  for (const v of [0, 0.5, 1].map((f) => Math.round((max / 1.1) * f / 100) * 100)) {
    root.append(svg("line", { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: "grid" }));
    root.append(svg("text", { x: pad.l - 6, y: y(v) + 4, "text-anchor": "end", class: "axis" }, v.toLocaleString("en-US")));
  }
  history.forEach((h, i) => {
    const x = pad.l + i * step + (step - bw) / 2;
    const latest = i === history.length - 1;
    const bar = svg("rect", { x, y: y(h.kwh), width: bw, height: H - pad.b - y(h.kwh), rx: 3, class: latest ? "bar latest" : "bar" });
    bar.append(svg("title", {}, `${h.month}: ${h.kwh.toLocaleString("en-US")} kWh, ${h.amount}`));
    root.append(bar);
    root.append(svg("text", { x: x + bw / 2, y: H - pad.b + 14, "text-anchor": "middle", class: "axis" }, h.month.slice(0, 3)));
    if (i === 0 || latest) root.append(svg("text", { x: x + bw / 2, y: H - pad.b + 27, "text-anchor": "middle", class: "axis" }, h.month.slice(-4)));
  });
  container.replaceChildren(root);
}

function renderBill(page) {
  const c = page.customer;
  $("bill-signed-out").hidden = Boolean(c);
  const b = page.bills;
  $("bill-details").hidden = !(c && b);
  if (!c) { $("bill-status").textContent = ""; return; }
  if (!b) { if (page.billsError) $("bill-status").textContent = page.billsError; return; }
  $("bill-status").textContent = "";

  const L = b.latest;
  $("bill-amount").textContent = L.amount;
  $("bill-period").textContent = `${L.period} (${L.days} days)`;
  $("bill-usage").textContent = `${L.kwh.toLocaleString("en-US")} kWh · ${L.avgDailyKwh} kWh a day`;
  $("bill-due").textContent = formatDate(L.dueDate);
  $("bill-state").textContent = L.status;
  $("bill-rate").textContent = L.ratePlan;

  const e = b.explanation;
  const up = e.change.amountCents >= 0;
  $("bill-change").textContent = `${up ? "Up" : "Down"} ${e.change.amount.replace(/^[+−]/, "")} (${e.change.percent >= 0 ? "+" : ""}${e.change.percent}%) from your last bill of ${b.previous.amount}.`;
  $("bill-drivers").replaceChildren(...e.drivers.map((d) => {
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = d.title;
    const span = document.createElement("span");
    span.textContent = ` ${d.detail}${d.estimatedImpact ? ` Estimated effect: ${d.estimatedImpact}.` : ""}`;
    li.append(strong, span);
    return li;
  }));
  const ly = e.change.versusLastYear;
  $("bill-lastyear").textContent = `Same time last year (${ly.period}): ${ly.amount}, ${ly.kwh.toLocaleString("en-US")} kWh. This bill's usage is ${ly.kwhPercent >= 0 ? "+" : ""}${ly.kwhPercent}% versus last year.`;

  $("bill-lines").replaceChildren(...L.lineItems.map((l) => {
    const tr = document.createElement("tr");
    const a = document.createElement("td");
    a.textContent = l.label;
    const v = document.createElement("td");
    v.textContent = l.amount;
    tr.append(a, v);
    return tr;
  }), (() => {
    const tr = document.createElement("tr");
    tr.className = "total";
    const a = document.createElement("td");
    a.textContent = "Total";
    const v = document.createElement("td");
    v.textContent = L.amount;
    tr.append(a, v);
    return tr;
  })());

  const bb = e.budgetBilling;
  $("bill-budget").textContent = bb.enrolled
    ? "You're on budget billing."
    : bb.eligible
      ? `Budget billing would make your monthly payment about ${bb.estimatedMonthlyAmount}. ${bb.note}`
      : bb.note;
  $("bill-tips").replaceChildren(...e.tips.map((t) => {
    const li = document.createElement("li");
    li.textContent = t;
    return li;
  }));
  drawUsageChart($("bill-chart"), b.history);
}

function renderAccount(c) {
  $("account-signed-out").hidden = Boolean(c);
  $("account-details").hidden = !c;
  if (!c) return;
  $("acct-balance").textContent = c.balance;
  $("acct-due").textContent = formatDate(c.dueDate);
  $("acct-pastdue").textContent = c.pastDueCents > 0 ? c.pastDue : "None";
  $("acct-lastpay").textContent = `${c.lastPayment.amount} on ${formatDate(c.lastPayment.date)}`;
  $("acct-method").textContent = c.paymentMethod;
  $("acct-name").textContent = c.name;
  $("acct-number").textContent = c.account;
  $("acct-address").textContent = c.serviceAddress;
  $("acct-meter").textContent = c.meterType;
  $("acct-rate").textContent = c.ratePlan;

  const alert = $("acct-disconnect");
  alert.hidden = !c.disconnectNotice;
  alert.textContent = c.disconnectNotice
    ? `Past-due balance of ${c.pastDue}. Service is scheduled for disconnection on ${formatDate(c.disconnectNotice.scheduledDate)} unless it is paid or a payment arrangement is made on the Pay page.`
    : "";
  const arr = c.paymentArrangement;
  $("acct-arr-label").hidden = !arr;
  $("acct-arr").hidden = !arr;
  $("acct-arr").textContent = arr ? `${arr.status}: ${arr.remaining} left over ${arr.months} months` : "";

  renderPrograms(App.page);
}

function renderPrograms(page) {
  const c = page.customer;
  const list = $("acct-programs");
  list.replaceChildren(...Object.entries(App.PROGRAMS).map(([id, label]) => {
    const on = Boolean(c.programs[App.PROGRAM_KEYS[id]]);
    const li = document.createElement("li");
    li.className = on ? "on" : "off";
    const text = document.createElement("span");
    text.textContent = `${label}: ${on ? "On" : "Off"}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "small-button";
    btn.textContent = on ? "Turn off" : "Turn on";
    btn.addEventListener("click", async () => {
      $("prog-error").textContent = "";
      btn.disabled = true;
      const r = await page.quoteProgram(id, !on);
      btn.disabled = false;
      if (!r.ok) $("prog-error").textContent = r.reason;
    });
    li.append(text, btn);
    return li;
  }));

  const pending = page.pending?.kind === "program" ? page.pending : null;
  $("prog-review").hidden = !pending;
  if (pending) {
    const q = pending.quote;
    $("prog-review-title").textContent = `${q.change} ${q.program}?`;
    $("prog-review-terms").replaceChildren(...(q.terms.length ? q.terms : ["No other changes to your account."]).map((t) => {
      const li = document.createElement("li");
      li.textContent = t;
      return li;
    }));
    $("prog-confirm").textContent = `${q.change} ${q.program}`;
  }
  const r = page.lastReceipt?.kind === "programs" ? page.lastReceipt : null;
  $("prog-receipt").hidden = !r;
  $("prog-receipt").textContent = r ? `Done: ${r.program} ${r.change === "Turn on" ? "turned on" : "turned off"}. Confirmation ${r.confirmation}.${r.duplicate ? " (It was already done.)" : ""}` : "";
}

function cents(amountText) {
  const n = Number(String(amountText).replace(/[$,]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

function facts(dl, rows) {
  dl.replaceChildren(...rows.filter(Boolean).flatMap(([k, v]) => {
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    return [dt, dd];
  }));
}

function renderPay(page) {
  const c = page.customer;
  $("pay-signed-out").hidden = Boolean(c);
  $("pay-area").hidden = !c;
  if (!c) return;

  const pending = page.pending?.kind === "payment" ? page.pending : null;
  const receipt = page.lastReceipt?.kind === "payments" ? page.lastReceipt : null;
  const busy = Boolean((page.pending && page.pending.kind !== "program") || (page.lastReceipt && page.lastReceipt.kind !== "programs"));
  $("pay-form-card").hidden = busy;
  renderArrangement(page, busy);
  $("pay-review").hidden = !pending;
  $("pay-receipt").hidden = !receipt;

  $("pay-full-amount").textContent = c.balance;
  $("pay-full-note").textContent = c.paymentArrangement?.status === "Active" ? `(includes ${c.paymentArrangement.remaining} on your arrangement; paying it all pays the arrangement off)` : "";
  $("pay-pastdue-amount").textContent = c.pastDue;
  $("pay-pastdue-row").hidden = !(c.pastDueCents > 0 && c.pastDueCents < c.balanceCents);
  $("pay-method").textContent = c.paymentMethod;
  const nothingDue = c.balanceCents <= 0;
  $("pay-review-btn").disabled = nothingDue;
  if (nothingDue && !receipt) $("pay-error").textContent = "Nothing is due right now. Thank you!";

  if (pending) {
    const q = pending.quote;
    facts($("pay-review-facts"), [
      ["Amount", q.amount],
      ["From", q.from],
      ["Payment date", formatDate(q.postDate)],
      ["Balance after payment", q.balanceAfter],
      q.pastDueBefore !== "$0.00" ? ["Past due after payment", q.pastDueAfter] : null,
    ]);
    $("pay-review-note").textContent = q.clearsDisconnectNotice
      ? "This payment clears the past-due balance, so the scheduled disconnection is cancelled."
      : "";
    $("pay-confirm").textContent = `Pay ${q.amount} now`;
  }
  if (receipt) {
    facts($("pay-receipt-facts"), [
      ["Confirmation", receipt.confirmation],
      ["Amount", receipt.amount],
      receipt.from ? ["From", receipt.from] : null,
      ["Date", formatDate(receipt.postDate)],
      ["Balance now", c.balance],
    ]);
    $("pay-receipt-note").textContent = receipt.duplicate
      ? receipt.note
      : receipt.clearsDisconnectNotice ? "Your past-due balance is paid and the scheduled disconnection is cancelled." : "";
  }
}

function renderImpact(impact) {
  const t = impact.totals();
  $("imp-calls").textContent = num(t.callsAvoided);
  $("imp-hours").textContent = num(t.minutes);
  $("imp-trucks").textContent = num(t.truckRolls);
  $("imp-paper").textContent = num(t.paperBills);
  $("imp-disconnects").textContent = num(t.disconnects);
  $("imp-dollars").textContent = usd(t.dollars);

  const events = $("imp-events");
  if (!impact.events.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "No self-service tasks yet. Payments, enrollments and outage reports will appear here as they are completed.";
    events.replaceChildren(li);
  } else {
    events.replaceChildren(...impact.events.slice().reverse().map((e) => {
      const li = document.createElement("li");
      li.textContent = `${TASK_LABELS[e.task] ?? e.task}${e.label ? `: ${e.label}` : ""}`;
      return li;
    }));
  }

  const p = impact.projection();
  $("proj-contacts").textContent = num(p.contacts);
  $("proj-avg").textContent = `${p.avgMinutes.toFixed(1)} minutes`;
  $("proj-hours").textContent = `${num(p.hours)} hours`;
  $("proj-dollars").textContent = usd(p.dollars);

  const form = $("imp-form");
  for (const input of form.querySelectorAll("input")) {
    if (document.activeElement !== input) input.value = impact.assumptions[input.name];
  }
}

function wire() {
  const page = App.page;

  window.addEventListener("hashchange", () => page.goTo(sectionFromHash()));

  $("signin-toggle").addEventListener("click", () => (page.signInOpen ? page.closeSignIn() : page.openSignIn()));
  $("signin-close").addEventListener("click", () => page.closeSignIn());
  $("account-signin").addEventListener("click", () => {
    page.openSignIn();
    $("signin-username").focus();
  });
  $("signout").addEventListener("click", () => page.signOut());
  $("pay-signin").addEventListener("click", () => {
    page.openSignIn();
    $("signin-username").focus();
  });
  $("pay-other-amount").addEventListener("focus", () => { $("pay-other").checked = true; });
  $("pay-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const choice = document.querySelector('input[name="pay-amount"]:checked')?.value;
    const c = page.customer;
    const amount = choice === "full" ? c.balanceCents : choice === "pastdue" ? c.pastDueCents : cents($("pay-other-amount").value);
    $("pay-error").textContent = "";
    if (!Number.isInteger(amount) || amount <= 0) {
      $("pay-error").textContent = "Enter an amount to pay.";
      return;
    }
    $("pay-review-btn").disabled = true;
    const r = await page.quotePayment(amount);
    $("pay-review-btn").disabled = false;
    if (!r.ok) $("pay-error").textContent = r.reason;
  });
  $("pay-confirm").addEventListener("click", async () => {
    $("pay-confirm").disabled = true;
    const r = await page.payBill(page.pending?.amountCents);
    $("pay-confirm").disabled = false;
    if (!r.ok) $("pay-error").textContent = r.reason;
  });
  $("pay-change").addEventListener("click", () => page.cancelPending());
  $("arr-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const months = Number(document.querySelector('input[name="arr-months"]:checked')?.value);
    $("arr-error").textContent = "";
    if (!months) {
      $("arr-error").textContent = "Choose how many months.";
      return;
    }
    $("arr-review-btn").disabled = true;
    const r = await page.quoteArrangement(months);
    $("arr-review-btn").disabled = false;
    if (!r.ok) $("arr-error").textContent = r.reason;
  });
  $("arr-confirm").addEventListener("click", async () => {
    $("arr-confirm").disabled = true;
    const r = await page.setUpArrangement(page.pending?.months);
    $("arr-confirm").disabled = false;
    if (!r.ok) $("arr-error").textContent = r.reason;
  });
  $("arr-change").addEventListener("click", () => page.cancelPending());
  $("arr-done").addEventListener("click", () => page.clearReceipt());
  $("pay-done").addEventListener("click", () => page.clearReceipt());
  $("prog-confirm").addEventListener("click", async () => {
    const p = page.pending;
    if (!p) return;
    $("prog-confirm").disabled = true;
    const r = await page.setProgram(p.program, p.enroll);
    $("prog-confirm").disabled = false;
    if (!r.ok) $("prog-error").textContent = r.reason;
  });
  $("prog-cancel").addEventListener("click", () => page.cancelPending());
  $("bill-signin").addEventListener("click", () => {
    page.openSignIn();
    $("signin-username").focus();
  });

  $("signin-demo").addEventListener("change", (e) => {
    const user = e.target.value;
    if (!user) return;
    $("signin-username").value = user;
    $("signin-password").value = DEMO_LOGINS[user];
    $("signin-submit").focus();
  });

  $("signin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const error = $("signin-error");
    error.textContent = "";
    $("signin-submit").disabled = true;
    const result = await page.signIn($("signin-username").value, $("signin-password").value);
    $("signin-submit").disabled = false;
    if (result.ok) {
      $("signin-form").reset();
      if (page.section === "home") page.goTo("account");
    } else {
      error.textContent = result.message || "Sign-in failed.";
    }
  });

  $("account-refresh").addEventListener("click", async () => {
    await page.refreshAccount();
    page.notify();
  });

  $("imp-form").addEventListener("input", (e) => {
    if (page.impact.setAssumption(e.target.name, e.target.value)) page.notify();
  });
  $("imp-reset").addEventListener("click", () => {
    page.impact.resetAssumptions();
    page.notify();
  });

  $("status-refresh").addEventListener("click", checkSystem);

  // When the agent opens the sign-in form, put the cursor in it.
  let wasOpen = false;
  page.onChange((p) => {
    if (p.signInOpen && !wasOpen) setTimeout(() => $("signin-username").focus(), 0);
    wasOpen = p.signInOpen;
  });
}

App.page.onChange(render);
wire();
App.page.section = sectionFromHash();
await App.page.init();
checkSystem();

function scheduleRows(tbody, installments) {
  tbody.replaceChildren(...installments.map((i) => {
    const tr = document.createElement("tr");
    const a = document.createElement("td");
    a.textContent = `Added to the bill due ${i.addedToBillDue}`;
    const b = document.createElement("td");
    b.textContent = i.amount;
    tr.append(a, b);
    return tr;
  }));
}

/** The payment arrangement offer, review, receipt and active plan on the Pay page. */
function renderArrangement(page, busy) {
  const c = page.customer;
  const offer = c.arrangementOptions;
  const active = c.paymentArrangement;
  const pending = page.pending?.kind === "arrangement" ? page.pending : null;
  const receipt = page.lastReceipt?.kind === "arrangements" ? page.lastReceipt : null;

  $("arr-active").hidden = !active || busy;
  if (active) {
    facts($("arr-active-facts"), [
      ["Status", active.status],
      ["Confirmation", active.confirmation],
      ["Down payment", active.downPayment],
      ["Remaining", active.remaining],
    ]);
    scheduleRows($("arr-active-schedule"), active.installments);
  }

  const showOffer = Boolean(offer?.available) && !busy;
  $("arr-card").hidden = !showOffer;
  if (showOffer) {
    $("arr-intro").textContent = `Pay ${offer.downPayment} today and spread the other ${offer.arranged} of your ${offer.pastDue} past-due balance over your next bills. A scheduled disconnection is cancelled while you keep the arrangement.`;
    const chosen = document.querySelector('input[name="arr-months"]:checked')?.value ?? String(offer.choices[1]?.months ?? offer.choices[0].months);
    const fieldset = $("arr-choices");
    const legend = fieldset.querySelector("legend");
    fieldset.replaceChildren(legend, ...offer.choices.map((x) => {
      const label = document.createElement("label");
      label.className = "choice";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "arr-months";
      input.value = String(x.months);
      input.checked = String(x.months) === chosen;
      const span = document.createElement("span");
      span.append(`${x.months} months `);
      const strong = document.createElement("strong");
      strong.textContent = `${x.perMonth} a month`;
      span.append(strong);
      if (x.lastMonth) span.append(` (last month ${x.lastMonth})`);
      label.append(input, " ", span);
      return label;
    }));
  }

  $("arr-review").hidden = !pending;
  if (pending) {
    const q = pending.quote;
    facts($("arr-review-facts"), [
      ["Down payment today", `${q.downPayment} from ${q.from}`],
      ["Spread over", `${q.months} months`],
      ["Amount spread", q.arranged],
      ["Current bill", `${q.currentBill.amount}, still due ${formatDate(q.currentBill.dueDate)}`],
      ["Balance after down payment", q.balanceAfter],
    ]);
    scheduleRows($("arr-review-schedule"), q.installments);
    $("arr-review-note").textContent = q.clearsDisconnectNotice ? "The scheduled disconnection is cancelled when you set this up." : "";
    $("arr-review-terms").textContent = q.terms;
    $("arr-confirm").textContent = `Pay ${q.downPayment} and set up arrangement`;
  }

  $("arr-receipt").hidden = !receipt;
  if (receipt) {
    facts($("arr-receipt-facts"), [
      ["Confirmation", receipt.confirmation],
      ["Down payment", receipt.downPayment],
      ["Spread over", `${receipt.months} months`],
      ["Balance now", c.balance],
    ]);
    $("arr-receipt-note").textContent = receipt.duplicate
      ? receipt.note
      : receipt.clearsDisconnectNotice ? "Your scheduled disconnection is cancelled. Each installment is added to your next bills." : "Each installment is added to your next bills.";
  }
}
