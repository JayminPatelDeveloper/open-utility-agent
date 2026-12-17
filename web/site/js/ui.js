// Renders the portal from App.page and wires the page's own controls to it.
// The assistant (site.js + site-actions.js) calls the same App.page methods, and every
// change re-renders through App.page.onChange, so page and chat always agree.

import { App, PARTNERS } from "./app.js";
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
  renderSavings(page);
  renderMove(page);
  renderOutages(page);
  renderImpact(page.impact);

  // Load savings advice the first time the savings section is shown while signed in.
  if (page.section === "savings" && c && !page.savings && !page.savingsError && !savingsLoading) {
    savingsLoading = true;
    $("savings-status").textContent = "Comparing rates with your usage…";
    page.getSavings().finally(() => { savingsLoading = false; });
  }

  // Load bills the first time the bill section is shown while signed in.
  if (page.section === "bill" && c && !page.bills && !page.billsError && !billsLoading) {
    billsLoading = true;
    $("bill-status").textContent = "Loading your bills…";
    page.loadBills().finally(() => { billsLoading = false; });
  }
}

let billsLoading = false;
let savingsLoading = false;
let outagesLoading = false;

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
  const busy = ["payment", "arrangement", "extension"].includes(page.pending?.kind) || ["payments", "arrangements", "extensions"].includes(page.lastReceipt?.kind);
  $("pay-form-card").hidden = busy;
  renderArrangement(page, busy);
  renderExtension(page, busy);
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

/** "Need a few more days?": move the current bill's due date, once in 12 months. */
function renderExtension(page, busy) {
  const c = page.customer;
  const x = c.dueDateExtension ?? { available: false };
  const pending = page.pending?.kind === "extension" ? page.pending : null;
  const receipt = page.lastReceipt?.kind === "extensions" ? page.lastReceipt : null;
  $("ext-card").hidden = busy || !x.available;
  $("ext-unavailable").hidden = busy || x.available || !x.note;
  $("ext-unavailable").textContent = x.status === "Extended" ? `Due date extended to ${formatDate(x.newDueDate)} (confirmation ${x.confirmation}). ${x.note}` : `Due date extension: ${x.note ?? ""}`;
  if (x.available) {
    $("ext-intro").textContent = `Your bill of ${x.amountDue} is due ${formatDate(x.currentDueDate)}. ${x.note}`;
    const date = $("ext-date");
    date.min = new Date(Date.parse(`${x.currentDueDate}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
    date.max = x.latestNewDueDate;
    if (!date.value || date.value < date.min || date.value > date.max) date.value = x.latestNewDueDate;
  }
  $("ext-review").hidden = !pending;
  if (pending) {
    const q = pending.quote;
    facts($("ext-review-facts"), [
      ["Amount due", q.amountDue],
      ["Due date now", formatDate(q.currentDueDate)],
      ["New due date", formatDate(q.newDueDate)],
      ["Late fee", q.lateFee],
      q.autopay ? ["AutoPay", q.autopay] : null,
    ]);
    $("ext-review-terms").textContent = q.terms;
  }
  $("ext-receipt").hidden = !receipt;
  if (receipt) {
    facts($("ext-receipt-facts"), [
      ["Confirmation", receipt.confirmation],
      ["New due date", formatDate(receipt.newDueDate)],
      receipt.amountDue ? ["Amount due", receipt.amountDue] : null,
      receipt.duplicate ? ["Note", receipt.note] : null,
    ]);
  }
}

/** The savings advisor: Time-of-Day compared with the current rate, by appliance. */
function renderSavings(page) {
  const c = page.customer;
  $("savings-signed-out").hidden = Boolean(c);
  $("savings-area").hidden = !c;
  if (!c) return;
  const sv = page.savings;
  $("savings-status").textContent = sv ? "" : page.savingsError ?? "";
  for (const id of ["savings-verdict-card", "savings-appliances-card", "savings-periods-card"]) $(id).hidden = !sv;
  const pending = page.pending?.kind === "program" && page.pending.program === "time_of_day" ? page.pending : null;
  const receipt = page.lastReceipt?.kind === "programs" && /Time-of-Day/.test(page.lastReceipt.program ?? "") ? page.lastReceipt : null;
  $("savings-review").hidden = !pending;
  if (pending) {
    $("savings-review-terms").replaceChildren(...pending.quote.terms.map((t) => {
      const li = document.createElement("li");
      li.textContent = t;
      return li;
    }));
  }
  $("savings-receipt").hidden = !receipt;
  $("savings-receipt").textContent = receipt ? `Done: the Time-of-Day rate starts with your next bill. Confirmation ${receipt.confirmation}.` : "";
  if (!sv) return;
  $("savings-verdict").textContent = sv.verdict;
  facts($("savings-year"), [
    ["Last 12 months on your current rate", `${sv.year.onCurrentRate} (${sv.currentRate})`],
    ["On Time-of-Day, using power as you do now", sv.year.onTimeOfDayNoChanges],
    ["On Time-of-Day, with the tips below", sv.year.onTimeOfDayWithTips],
  ]);
  $("savings-tips").replaceChildren(...sv.topTips.map((t) => {
    const li = document.createElement("li");
    li.textContent = t;
    return li;
  }));
  $("savings-switch").hidden = !sv.canSwitch || Boolean(pending) || Boolean(receipt);
  $("savings-switch").textContent = sv.recommendSwitch ? "Switch to Time-of-Day" : "Switch to Time-of-Day anyway";
  $("savings-period").textContent = `Latest bill: ${sv.latestBill.period}. ${sv.latestBill.onCurrentRate} on your current rate; ${sv.latestBill.onTimeOfDayNoChanges} on Time-of-Day as you use power now; ${sv.latestBill.onTimeOfDayWithTips} with the tips. ${sv.basedOn}`;
  $("savings-rows").replaceChildren(...sv.appliances.map((a) => {
    const tr = document.createElement("tr");
    for (const text of [a.name, a.costNow, a.onTimeOfDayAsUsedNow, a.onTimeOfDayWithTip ? `${a.onTimeOfDayWithTip} (save ${a.monthlySavingWithTip})` : "—", a.tip ?? "Little to shift"]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    return tr;
  }));
  facts($("savings-periods"), sv.timeOfDayRate.periods.map((p) => [p.name, `${p.hours}: ${p.price}`]));
  $("savings-switchback").textContent = sv.timeOfDayRate.switchBack;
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
  $("proj-trucks").textContent = num(p.truckRolls);
  $("proj-field").textContent = usd(p.fieldDollars);
  $("proj-paper").textContent = num(p.paperBills);
  $("proj-paper-dollars").textContent = usd(p.paperDollars);
  $("proj-total").textContent = usd(p.totalDollars);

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
  $("move-signin").addEventListener("click", () => {
    page.openSignIn();
    $("signin-username").focus();
  });
  const search = async () => {
    const q = $("move-address").value.trim();
    $("move-search-status").textContent = "Searching…";
    const r = await page.findAddress(q);
    $("move-search-status").textContent = r.ok ? (r.matches.length ? "" : r.note) : r.reason;
  };
  $("move-search").addEventListener("click", search);
  $("move-address").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      search();
    }
  });
  // Choosing a new home on the page lets the assistant move there without seeing the address.
  $("move-matches").addEventListener("change", (e) => {
    if (e.target?.name === "move-addr") page.chooseNewHome(e.target.value);
  });
  for (const radio of document.querySelectorAll('input[name="move-type"]')) {
    radio.addEventListener("change", () => renderMove(page));
  }
  $("move-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("move-error").textContent = "";
    const type = document.querySelector('input[name="move-type"]:checked').value;
    const addressId = document.querySelector('input[name="move-addr"]:checked')?.value;
    const date = $("move-date").value;
    if (type === "transfer" && !addressId) {
      $("move-error").textContent = "Find and choose your new address.";
      return;
    }
    if (!date) {
      $("move-error").textContent = "Choose a move date.";
      return;
    }
    $("move-review-btn").disabled = true;
    const r = await page.quoteMove(type, date, addressId);
    $("move-review-btn").disabled = false;
    if (!r.ok) $("move-error").textContent = r.reason;
  });
  $("move-confirm").addEventListener("click", async () => {
    const p = page.pending;
    $("move-confirm").disabled = true;
    const r = await page.requestMove(p?.type, p?.moveDate, p?.newAddressId);
    $("move-confirm").disabled = false;
    if (!r.ok) $("move-error").textContent = r.reason;
  });
  $("move-change").addEventListener("click", () => page.cancelPending());
  $("move-done").addEventListener("click", () => page.clearReceipt());
  // Outages
  const outageSearch = async () => {
    $("outage-error").textContent = "";
    const r = await page.findOutageAddress($("outage-address").value.trim());
    if (!r.ok) $("outage-error").textContent = r.reason;
    else if (!r.matches.length) $("outage-error").textContent = "No address in our directory matches. Check the street number and name.";
  };
  $("outage-search").addEventListener("click", outageSearch);
  $("outage-address").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      outageSearch();
    }
  });
  $("outage-matches").addEventListener("change", async (e) => {
    if (e.target.name !== "outage-addr") return;
    $("outage-error").textContent = "";
    const r = await page.getOutageStatus(e.target.value);
    if (!r.ok) $("outage-error").textContent = r.reason;
  });
  $("outage-use-mine").addEventListener("click", async () => {
    $("outage-error").textContent = "";
    const r = await page.getOutageStatus("");
    if (!r.ok) $("outage-error").textContent = r.reason;
  });
  $("outage-report-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("outage-error").textContent = "";
    const r = await page.reviewOutageReport(page.outageStatus?.addressId, $("outage-hazard").checked, $("outage-breaker").checked);
    if (!r.ok) $("outage-error").textContent = r.reason;
  });
  $("outage-confirm").addEventListener("click", async () => {
    const p = page.pending;
    $("outage-confirm").disabled = true;
    const r = await page.reportOutage(p?.addressId, p?.hazard, p?.breakerChecked);
    $("outage-confirm").disabled = false;
    if (!r.ok) $("outage-error").textContent = r.reason;
    $("outage-hazard").checked = false;
    $("outage-breaker").checked = false;
  });
  $("outage-change").addEventListener("click", () => page.cancelPending());
  $("outage-done").addEventListener("click", () => page.clearReceipt());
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
  // Due date extension
  $("ext-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("ext-error").textContent = "";
    $("ext-review-btn").disabled = true;
    const r = await page.quoteExtension($("ext-date").value);
    $("ext-review-btn").disabled = false;
    if (!r.ok) $("ext-error").textContent = r.reason;
  });
  $("ext-confirm").addEventListener("click", async () => {
    $("ext-confirm").disabled = true;
    const r = await page.extendDueDate(page.pending?.newDueDate);
    $("ext-confirm").disabled = false;
    if (!r.ok) $("ext-error").textContent = r.reason;
  });
  $("ext-change").addEventListener("click", () => page.cancelPending());
  $("ext-done").addEventListener("click", () => page.clearReceipt());
  // Savings advisor
  $("savings-signin").addEventListener("click", () => {
    page.openSignIn();
    $("signin-username").focus();
  });
  $("savings-switch").addEventListener("click", async () => {
    $("savings-error").textContent = "";
    $("savings-switch").disabled = true;
    const r = await page.quoteProgram("time_of_day", true);
    $("savings-switch").disabled = false;
    if (!r.ok) $("savings-error").textContent = r.reason;
  });
  $("savings-confirm").addEventListener("click", async () => {
    $("savings-confirm").disabled = true;
    const r = await page.setProgram("time_of_day", true);
    $("savings-confirm").disabled = false;
    if (!r.ok) $("savings-error").textContent = r.reason;
  });
  $("savings-cancel").addEventListener("click", () => page.cancelPending());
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

/** The home page's "Connected services" panel, from the same list the assistant reads. */
function renderPartners() {
  const list = $("partner-list");
  if (!list) return;
  list.replaceChildren(...PARTNERS.map((p) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = p.link;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = p.name;
    const services = document.createElement("span");
    services.className = "muted";
    services.textContent = ` · ${p.services}`;
    const can = document.createElement("p");
    can.textContent = p.assistantCan;
    const ask = document.createElement("p");
    ask.className = "muted small";
    ask.textContent = `Try asking our assistant: “${p.tryAsking}”`;
    const head = document.createElement("strong");
    head.append(link);
    item.append(head, services, can, ask);
    return item;
  }));
}

App.page.onChange(render);
renderPartners();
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

/** "2026-12-21" → "Mon, Dec 21, 2026" */
function longDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** A move (review, receipt or scheduled order) as page content. */
function moveNode(m, confirmation) {
  const wrap = document.createElement("div");
  const steps = document.createElement("ol");
  steps.className = "move-steps";
  for (const [label, v] of [["Stop", m.stop], ["Start", m.start]]) {
    if (!v) continue;
    const li = document.createElement("li");
    li.className = v.remote ? "remote" : "field";
    const strong = document.createElement("strong");
    strong.textContent = `${label} at ${v.address}`;
    const meter = document.createElement("span");
    meter.className = "meter-tag";
    meter.textContent = v.meter;
    const how = document.createElement("p");
    how.textContent = v.how;
    li.append(strong, " ", meter, how);
    steps.append(li);
  }
  const dl = document.createElement("dl");
  dl.className = "facts";
  facts(dl, [
    confirmation ? ["Service order", confirmation] : null,
    ["Type", m.type === "Transfer" ? "Move to a new address" : "Stop service"],
    ["Move date", longDate(m.moveDate)],
    ["Final bill (estimate)", `${m.finalBill.estimate}. ${m.finalBill.delivery}.`],
    m.deposit ? ["Deposit", m.deposit.required ? `${m.deposit.amount}, added to your first bill at the new address` : "None"] : null,
    m.programs.carryOver.length ? ["Moves with you", m.programs.carryOver.join(", ")] : null,
  ]);
  const notes = document.createElement("p");
  notes.className = "muted small";
  notes.textContent = [m.finalBill.note, m.deposit?.note, ...m.programs.notes].filter(Boolean).join(" ");
  wrap.append(steps, dl, notes);
  return wrap;
}

/** The Move page: form with address search, review, receipt and any scheduled move. */
function renderMove(page) {
  const c = page.customer;
  $("move-signed-out").hidden = Boolean(c);
  $("move-area").hidden = !c;
  if (!c) return;
  const pending = page.pending?.kind === "move" ? page.pending : null;
  const receipt = page.lastReceipt?.kind === "moves" ? page.lastReceipt : null;
  const scheduled = c.scheduledMove;

  $("move-scheduled").hidden = !scheduled || Boolean(receipt);
  if (scheduled) $("move-scheduled-body").replaceChildren(moveNode(scheduled, scheduled.confirmation));
  $("move-form-card").hidden = Boolean(scheduled || pending || receipt);

  const type = document.querySelector('input[name="move-type"]:checked')?.value ?? "transfer";
  $("move-address-block").hidden = type !== "transfer";
  if (c.moveDates) {
    $("move-date").min = c.moveDates.earliest;
    $("move-date").max = c.moveDates.latest;
    $("move-date-help").textContent = `From ${longDate(c.moveDates.earliest)} to ${longDate(c.moveDates.latest)}. Standard meters need a technician on a business day.`;
  }

  const search = page.addressSearch;
  const box = $("move-matches");
  box.hidden = !search?.matches?.length;
  if (search?.matches?.length) {
    const chosen = document.querySelector('input[name="move-addr"]:checked')?.value;
    const legend = box.querySelector("legend");
    box.replaceChildren(legend, ...search.matches.map((m) => {
      const label = document.createElement("label");
      label.className = "choice";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "move-addr";
      input.value = m.addressId;
      input.disabled = !m.availableForMoveIn;
      input.checked = m.availableForMoveIn && (m.addressId === chosen || search.matches.filter((x) => x.availableForMoveIn).length === 1);
      const span = document.createElement("span");
      const strong = document.createElement("strong");
      strong.textContent = m.address;
      span.append(strong, ` · ${[m.meter, m.note].filter(Boolean).join(" · ")}`);
      label.append(input, " ", span);
      if (!m.availableForMoveIn) label.classList.add("unavailable");
      return label;
    }));
    page.chooseNewHome(document.querySelector('input[name="move-addr"]:checked')?.value ?? null, { silent: true });
    if (page.addressSearch.query && $("move-address").value !== page.addressSearch.query && document.activeElement !== $("move-address")) {
      $("move-address").value = page.addressSearch.query;
    }
  }

  $("move-review").hidden = !pending;
  if (pending) $("move-review-body").replaceChildren(moveNode(pending.quote));
  $("move-confirm").textContent = pending?.quote?.type === "Stop" ? "Schedule stop" : "Schedule move";

  $("move-receipt").hidden = !receipt;
  if (receipt) {
    $("move-receipt-title").textContent = receipt.duplicate ? "Move already scheduled" : receipt.type === "Stop" ? "Stop scheduled" : "Move scheduled";
    $("move-receipt-body").replaceChildren(receipt.stop ? moveNode(receipt, receipt.confirmation) : document.createTextNode(`${receipt.confirmation}. ${receipt.note ?? ""}`));
  }
}


/** The Outages page: public outage list, address status, report review and receipt. */
function renderOutages(page) {
  if (page.section === "outages" && !page.outages && !outagesLoading) {
    outagesLoading = true;
    page.loadOutages().finally(() => { outagesLoading = false; });
  }
  const list = $("outage-list");
  if (page.outages?.error) {
    list.replaceChildren(Object.assign(document.createElement("p"), { className: "error", textContent: page.outages.error }));
  } else if (page.outages) {
    const items = [];
    for (const o of page.outages.active) {
      const div = document.createElement("div");
      div.className = "outage-item active";
      const h = document.createElement("strong");
      h.textContent = `${o.area} · ${o.outageId}`;
      const p = document.createElement("p");
      p.textContent = `${o.cause}. About ${o.customersAffected} customers out since ${o.started}. ${o.crewStatus}; estimated restoration about ${o.estimatedRestoration}.`;
      div.append(h, p);
      items.push(div);
    }
    for (const o of page.outages.planned) {
      const div = document.createElement("div");
      div.className = "outage-item planned";
      const h = document.createElement("strong");
      h.textContent = `Planned: ${o.area} · ${o.outageId}`;
      const p = document.createElement("p");
      p.textContent = `${o.reason}, ${o.when}. About ${o.customersAffected} customers.`;
      div.append(h, p);
      items.push(div);
    }
    if (!items.length) items.push(Object.assign(document.createElement("p"), { textContent: "No outages right now." }));
    items.push(Object.assign(document.createElement("p"), { className: "muted small", textContent: `Checked at ${page.outages.checkedAt}.` }));
    list.replaceChildren(...items);
  }

  const c = page.customer;
  $("outage-own-row").hidden = !c;
  if (c) $("outage-use-mine").textContent = `Use my address: ${c.serviceAddress}`;

  const search = page.outageSearch;
  const box = $("outage-matches");
  box.hidden = !search?.matches?.length;
  if (search?.matches?.length) {
    const legend = box.querySelector("legend");
    box.replaceChildren(legend, ...search.matches.map((m) => {
      const label = document.createElement("label");
      label.className = "choice";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "outage-addr";
      input.value = m.addressId;
      input.checked = page.outageStatus?.addressId === m.addressId;
      const span = document.createElement("span");
      const strong = document.createElement("strong");
      strong.textContent = m.address;
      span.append(strong, m.meter ? ` · ${m.meter}` : ` · ${m.note}`);
      label.append(input, " ", span);
      return label;
    }));
  }

  const pending = page.pending?.kind === "outage" ? page.pending : null;
  const receipt = page.lastReceipt?.kind === "outages" ? page.lastReceipt : null;
  const s = page.outageStatus;
  $("outage-status-card").hidden = !s || Boolean(pending || receipt);
  if (s) {
    $("outage-status-title").textContent = `Status for ${s.address}${s.yourAddress ? " (your address)" : ""}`;
    $("outage-status-summary").textContent = s.summary;
    facts($("outage-status-facts"), [
      s.meter ? ["Meter", s.meter] : null,
      s.activeOutage ? ["Customers affected", `About ${s.activeOutage.customersAffected}`] : null,
      s.activeOutage ? ["Crew", s.activeOutage.crewStatus] : null,
      s.activeOutage ? ["Estimated restoration", `About ${s.activeOutage.estimatedRestoration}`] : null,
      ...s.planned.map((p) => ["Planned outage", `${p.reason}, ${p.when}`]),
    ]);
    $("outage-your-report").textContent = !s.yourReport
      ? ""
      : s.yourReport.outcome === "meter_has_power"
        ? `We checked your meter at ${s.yourReport.reportedAt} (${s.yourReport.reference}): it had power. Check your main breaker; if it is on and you still have no power, tick the box below and report again.`
        : `You reported this at ${s.yourReport.reportedAt} (${s.yourReport.reference}).`;
    $("outage-report-form").hidden = !s.hasService;
    $("outage-breaker-row").hidden = !(s.yourAddress && s.yourReport?.outcome === "meter_has_power");
  }

  $("outage-review").hidden = !pending;
  if (pending) {
    const q = pending.quote;
    facts($("outage-review-facts"), [
      ["Address", q.address],
      ["Status now", q.summary],
      q.hazard ? ["Hazard", "Downed or sparking lines"] : null,
      q.breakerChecked ? ["Breaker", "Checked, still no power"] : null,
    ]);
    $("outage-review-next").textContent = q.whatHappens;
  }

  $("outage-receipt").hidden = !receipt;
  if (receipt) {
    $("outage-receipt-title").textContent = receipt.headline;
    $("outage-receipt-message").textContent = receipt.duplicate ? `${receipt.note} ${receipt.message}` : receipt.message;
    $("outage-receipt-steps").replaceChildren(...(receipt.nextSteps ?? []).map((t) => Object.assign(document.createElement("li"), { textContent: t })));
    $("outage-receipt-steps").hidden = !receipt.nextSteps?.length;
    facts($("outage-receipt-facts"), [
      ["Reference", receipt.reference],
      ["Address", receipt.address],
      ["Reported", receipt.reportedAt],
      ["Crew sent", receipt.crewSent ? (receipt.priority === "Emergency" ? "Yes, emergency crew" : "Yes") : "No"],
    ]);
  }
}
