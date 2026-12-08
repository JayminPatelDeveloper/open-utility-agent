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
    ? `Past-due balance of ${c.pastDue}. Service is scheduled for disconnection on ${formatDate(c.disconnectNotice.scheduledDate)} unless it is paid or a payment arrangement is made.`
    : "";

  const labels = { autopay: "AutoPay", paperless: "Paperless billing", budgetBilling: "Budget billing", outageAlerts: "Outage alerts" };
  const list = $("acct-programs");
  list.replaceChildren(...Object.entries(labels).map(([key, label]) => {
    const li = document.createElement("li");
    const on = Boolean(c.programs[key]);
    li.className = on ? "on" : "off";
    li.textContent = `${label}: ${on ? "On" : "Off"}`;
    return li;
  }));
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
