// The portal's page object: state plus one method per operation.
//
// The page's own buttons and the AI agent's site actions (site-actions.js) call these
// same methods, so both follow one set of rules. Operations refuse bad input with
// { ok: false, reason } and change nothing. This module does not touch the DOM; ui.js
// renders it, so tests can import it in Node.

import { ApiClient } from "./api-client.js";
import { ImpactModel } from "./impact-model.js";

const SECTIONS = Object.freeze({
  home: "Home",
  account: "My account",
  bill: "My bill",
  pay: "Pay",
  savings: "Save money",
  move: "Move",
  outages: "Outages",
  impact: "Impact",
});

export const PROGRAMS = Object.freeze({
  autopay: "AutoPay",
  paperless: "Paperless billing",
  budget_billing: "Budget billing",
  outage_alerts: "Outage alerts",
  time_of_day: "Time-of-Day rate",
});

const PROGRAM_KEYS = Object.freeze({ autopay: "autopay", paperless: "paperless", budget_billing: "budgetBilling", outage_alerts: "outageAlerts", time_of_day: "timeOfDay" });

const COMING_SOON = Object.freeze([
  "photo reports of streetlight and tree hazards",
  "starting service for a brand-new customer (it needs an identity check)",
]);

const CONTACT = Object.freeze({
  customerCare: "1-800-555-0123 (fictional), weekdays 7 am to 7 pm",
  emergency: "For downed, sparking or damaged lines: stay at least 35 feet away and call 911, then 1-800-555-0199 (fictional, 24/7).",
});

// Partner sites whose assistants this site's assistant can ask, after the visitor agrees.
// One list for the assistant (getState().partnerSites) and the page (the home page's
// "Connected services" panel and the Move page note), so both always agree.
export const PARTNERS = Object.freeze([
  Object.freeze({
    name: "City of Sunvale Utilities",
    offers: "Water, sewer, trash and recycling inside Sunvale; moving an existing City customer's services to a new Sunvale home. A separate demo site with its own sign-in.",
    link: "https://city-of-sunvale.netlify.app/",
    services: "Water, sewer, trash and recycling inside Sunvale",
    assistantCan: "Give the City's moving fees and rules, and move your City services when you move within Sunvale. You sign in to your City account in the City's own window.",
    tryAsking: "I'm moving. Can you move my electricity and my City water too?",
  }),
  Object.freeze({
    name: "Desert Peak Gas",
    offers: "Natural gas in Sunvale and Copper Creek; moving an existing gas customer's service to a new home, with a turn-on appointment there. A separate demo site with its own sign-in.",
    link: "https://desert-peak-gas.netlify.app/",
    services: "Natural gas in Sunvale and Copper Creek",
    assistantCan: "Give the gas company's moving fees and rules, and move your gas service with a turn-on appointment at your new home. You sign in to your gas account in the gas company's own window.",
    tryAsking: "I'm moving. Please move my electricity, water and gas.",
  }),
]);

const PROGRAM_LABELS = Object.freeze({
  autopay: "AutoPay",
  paperless: "Paperless billing",
  budgetBilling: "Budget billing",
  outageAlerts: "Outage alerts",
  timeOfDay: "Time-of-Day rate",
});

/** The account summary as the agent reads it: programs in plain words, not field names. */
function agentCustomer(customer) {
  const copy = structuredClone(customer);
  copy.programs = Object.fromEntries(Object.entries(PROGRAM_LABELS).map(([key, label]) => [label, customer.programs?.[key] ? "On" : "Off"]));
  copy.budgetBillingAvailability = customer.budgetBilling?.note ?? null;
  delete copy.budgetBilling;
  return copy;
}

/** A quote without its signed token: what the page shows and the agent may read. */
function publicQuote(quote) {
  const { token, ...rest } = quote;
  return rest;
}

class PortalPage {
  constructor() {
    this.section = "home";
    this.customer = null;
    this.bills = null;
    this.billsError = null;
    this.signInOpen = false;
    this.pending = null;        // the quote the visitor is reviewing
    this.lastReceipt = null;    // the latest receipt, shown on the page
    this.addressSearch = null;  // { query, matches, message } from the Move page or the agent
    this.newHome = null;        // the new home the visitor chose on the Move page (kept from the assistant)
    this.outageSearch = null;   // the same, for the Outages page
    this.outages = null;        // the public outage list
    this.outageStatus = null;   // status for the address being checked
    this.localActivity = [];    // tasks done while signed out (outage reports), for the Impact page
    this.impact = new ImpactModel();
    this.listeners = new Set();
  }

  /** Stores a fresh account summary and the session's completed tasks. */
  setCustomer(customer) {
    if (!customer || customer.account !== this.customer?.account) this.newHome = null;
    this.customer = customer;
    this.impact.setEvents([...(customer?.activity ?? []), ...this.localActivity]);
  }

  /**
   * The visitor chose a new home on the Move page. The assistant is told only that one is
   * chosen, never the address, and a move it schedules goes there.
   * @param {string|null} addressId From the page's address search.
   * @param {{silent?: boolean}} [options] silent: do not re-render (used while rendering).
   */
  chooseNewHome(addressId, { silent = false } = {}) {
    const match = this.addressSearch?.matches?.find((m) => m.addressId === addressId && m.availableForMoveIn);
    const next = match ? { addressId: match.addressId, address: match.address, meter: match.meter } : null;
    if (next?.addressId === this.newHome?.addressId) return;
    this.newHome = next;
    if (!silent) this.notify();
  }

  /** What the assistant may know about the chosen new home: that it is chosen, not where. */
  newHomeView() {
    if (!this.newHome) return null;
    return {
      chosen: true,
      meter: this.newHome.meter,
      note: "The visitor chose their new home on the Move page. Its address is private: call it \"your new home\", never ask for it, and leave out newAddressId to move there.",
    };
  }

  /** Section ids the page offers today. */
  sectionIds() {
    return Object.keys(SECTIONS);
  }

  /** Subscribes to changes. Returns an unsubscribe function. */
  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) listener(this);
  }

  /** Restores a stored session when the page loads. */
  async init() {
    if (ApiClient.hasSession()) await this.refreshAccount();
    this.notify();
  }

  /**
   * The state the agent reads. Refreshes the account first, because the visitor may
   * have signed in, signed out or changed something on the page.
   */
  async getState() {
    if (ApiClient.hasSession()) await this.refreshAccount();
    else this.setCustomer(null);
    const signedIn = Boolean(this.customer);
    return {
      site: "Southwest Valley Power, a fictional demo electric utility. All data is synthetic.",
      currentSection: this.section,
      sections: { ...SECTIONS },
      signedIn,
      customer: signedIn ? { ...agentCustomer(this.customer), newHomeOnPage: this.newHomeView() } : null,
      signIn: signedIn
        ? null
        : "The visitor is not signed in. Only the visitor can sign in, with the Sign in form at the top of this page. Never ask for a username or password in chat.",
      availableNow: signedIn
        ? ["account summary: balance, due date, past-due amount, meter type, rate plan, programs", "bill details, 13 months of usage and why the latest bill changed", "paying the bill from the bank account on file", "turning AutoPay, paperless billing, budget billing and outage alerts on or off", "saving money: the Time-of-Day rate compared with the current rate using the customer's own usage, with what each appliance costs and how much moving it to cheaper hours saves", "a due date extension for a bill that is not yet past due (see dueDateExtension)", "a payment arrangement that spreads a past-due balance over a few months (see arrangementOptions)", "moving: transfer service to a new address in our service area, or stop service (dates within moveDates; see scheduledMove)", "outages: the current outage list, outage status for an address, and reporting an outage (their own address by default, with a smart meter check)", "the Impact page"]
        : ["outages: the current outage list, outage status for any address in our area, and reporting an outage at an address", "looking up whether a service address is in our area", "the Impact page", "signing in on the page to see an account summary"],
      comingSoon: [...COMING_SOON],
      contact: { ...CONTACT },
      partnerSites: PARTNERS.map((p) => ({ name: p.name, offers: p.offers, link: p.link })),
    };
  }

  /** Shows a section of the page. */
  goTo(section) {
    if (!Object.hasOwn(SECTIONS, section)) {
      return { ok: false, reason: `There is no "${section}" section. Sections: ${Object.keys(SECTIONS).join(", ")}.`, field: "section" };
    }
    this.section = section;
    this.notify();
    return { ok: true, currentSection: section };
  }

  /** Opens the page's sign-in form for the visitor. It never signs anyone in. */
  openSignIn() {
    if (this.customer) {
      return { ok: false, reason: `The visitor is already signed in as ${this.customer.name}.` };
    }
    this.signInOpen = true;
    this.notify();
    return { ok: true, message: "The sign-in form is open at the top of the page. The visitor types their username and password there, or picks a demo customer." };
  }

  closeSignIn() {
    this.signInOpen = false;
    this.notify();
  }

  /** Page form only: signs in with username and password. Not an agent action. */
  async signIn(username, password) {
    const result = await ApiClient.login(username, password);
    if (result.ok) {
      this.setCustomer(result.customer);
      this.bills = null;
      this.pending = null;
      this.lastReceipt = null;
      this.signInOpen = false;
    }
    this.notify();
    return result;
  }

  /**
   * Loads the signed-in customer's bills and the explanation of the latest one.
   * @returns {Promise<object>} The wrapper's answer, or { ok: false, reason }.
   */
  async loadBills() {
    if (!ApiClient.hasSession()) {
      this.bills = null;
      return { ok: false, reason: "sign_in_required", message: "Please sign in at the top of the page to see your bills." };
    }
    const result = await ApiClient.bills();
    if (result.ok) {
      this.bills = result;
      this.billsError = null;
    } else {
      if (result.reason === "sign_in_required") this.setCustomer(null);
      this.billsError = result.message || "Bills could not be loaded.";
    }
    this.notify();
    return result;
  }

  /**
   * The agent's view of the latest bill: details, line items, 13 periods of history and
   * why it changed. Reads fresh data each time.
   */
  async getBillDetails() {
    const result = await this.loadBills();
    if (!result.ok) {
      return { ok: false, reason: result.reason === "sign_in_required" ? "The visitor is not signed in. Bills need sign-in on the page." : result.message };
    }
    return {
      ok: true,
      latest: structuredClone(result.latest),
      previous: structuredClone(result.previous),
      explanation: structuredClone(result.explanation),
      history: result.history.map(({ month, days, kwh, amount, status }) => ({ month, days, kwh, amount, status })),
    };
  }

  /**
   * The savings advisor: the Time-of-Day rate compared with the current rate, using the
   * visitor's own usage, and what each appliance would cost at cheaper hours.
   */
  async getSavings() {
    if (!ApiClient.hasSession()) {
      this.savings = null;
      return { ok: false, reason: "The visitor is not signed in. Savings advice needs sign-in on the page." };
    }
    const result = await ApiClient.savings();
    if (result.ok) {
      this.savings = result.savings;
      this.savingsError = null;
    } else {
      if (result.reason === "sign_in_required") this.setCustomer(null);
      this.savingsError = result.message || "Savings advice could not be loaded.";
    }
    this.notify();
    return result.ok ? { ok: true, savings: structuredClone(result.savings) } : { ok: false, reason: this.savingsError };
  }

  /**
   * Reviews moving the current bill's due date, with no side effects.
   * @param {string} newDueDate YYYY-MM-DD, after the due date and within customer.dueDateExtension.
   */
  async quoteExtension(newDueDate) {
    if (!this.customer) return { ok: false, reason: "The visitor is not signed in. Due date extensions need sign-in on the page." };
    const result = await ApiClient.quote("extensions", { newDueDate });
    if (!result.ok) {
      this.pending = null;
      this.notify();
      return { ok: false, reason: result.message || "The extension could not be reviewed." };
    }
    this.pending = { kind: "extension", newDueDate, quote: result.quote };
    this.notify();
    return { ok: true, quote: publicQuote(result.quote) };
  }

  /** Moves the due date after a review of the same date (quoteExtension). */
  async extendDueDate(newDueDate) {
    const p = this.pending;
    if (!p || p.kind !== "extension" || p.newDueDate !== newDueDate) {
      return { ok: false, reason: "Review the extension first, so the visitor sees the new due date." };
    }
    return this.commitPending("extensions");
  }

  /** Program ids for the agent's schema. */
  programIds() {
    return Object.keys(PROGRAMS);
  }

  /**
   * Reviews a payment with no side effects (the read-only check before payBill).
   * @param {number} amountCents
   * @returns {Promise<object>} { ok, quote } with customer-safe details, or { ok: false, reason }.
   */
  async quotePayment(amountCents) {
    if (!this.customer) return { ok: false, reason: "The visitor is not signed in. Paying needs sign-in on the page." };
    const result = await ApiClient.quote("payments", { amountCents });
    if (!result.ok) {
      this.pending = null;
      this.notify();
      return { ok: false, reason: result.message || "The payment could not be reviewed." };
    }
    this.pending = { kind: "payment", amountCents, quote: result.quote };
    this.notify();
    return { ok: true, quote: publicQuote(result.quote) };
  }

  /**
   * Pays the bill from the bank account on file. Needs a review of the same amount
   * first (quotePayment), which the page's review step and the assistant's
   * confirmation dialog both do.
   * @param {number} amountCents
   */
  async payBill(amountCents) {
    const p = this.pending;
    if (!p || p.kind !== "payment" || p.amountCents !== amountCents) {
      return { ok: false, reason: "Review the payment first, so the visitor sees the amount and account before paying." };
    }
    return this.commitPending("payments");
  }

  /**
   * Reviews turning a program on or off, with no side effects.
   * @param {string} program One of programIds().
   * @param {boolean} enroll
   */
  async quoteProgram(program, enroll) {
    if (!this.customer) return { ok: false, reason: "The visitor is not signed in. Programs need sign-in on the page." };
    if (!Object.hasOwn(PROGRAMS, program)) return { ok: false, reason: `Unknown program "${program}".`, field: "program" };
    const result = await ApiClient.quote("programs", { program, enroll });
    if (!result.ok) {
      this.pending = null;
      this.notify();
      return { ok: false, reason: result.message || "The change could not be reviewed." };
    }
    this.pending = { kind: "program", program, enroll, quote: result.quote };
    this.notify();
    return { ok: true, quote: publicQuote(result.quote) };
  }

  /** Turns a program on or off after a review of the same change (quoteProgram). */
  async setProgram(program, enroll) {
    const p = this.pending;
    if (!p || p.kind !== "program" || p.program !== program || p.enroll !== enroll) {
      return { ok: false, reason: "Review the change first, so the visitor sees its terms." };
    }
    return this.commitPending("programs");
  }

  /**
   * Reviews a payment arrangement with no side effects: the down payment taken today and
   * the installments added to the next bills.
   * @param {number} months One of the lengths in customer.arrangementOptions.choices.
   */
  async quoteArrangement(months) {
    if (!this.customer) return { ok: false, reason: "The visitor is not signed in. Payment arrangements need sign-in on the page." };
    const result = await ApiClient.quote("arrangements", { months });
    if (!result.ok) {
      this.pending = null;
      this.notify();
      return { ok: false, reason: result.message || "The arrangement could not be reviewed." };
    }
    this.pending = { kind: "arrangement", months, quote: result.quote };
    this.notify();
    return { ok: true, quote: publicQuote(result.quote) };
  }

  /** Sets up the arrangement after a review of the same length (quoteArrangement). */
  async setUpArrangement(months) {
    const p = this.pending;
    if (!p || p.kind !== "arrangement" || p.months !== months) {
      return { ok: false, reason: "Review the arrangement first, so the visitor sees the down payment and installments." };
    }
    return this.commitPending("arrangements");
  }

  /**
   * Looks up service addresses in our directory (public; no account data).
   * @param {string} query Part of a street address, such as "2210 Willow".
   */
  async findAddress(query) {
    const result = await ApiClient.addresses(query);
    this.addressSearch = { query, matches: result.ok ? result.matches : [], message: result.ok ? null : result.message || "The address search is not available." };
    this.notify();
    return result.ok
      ? { ok: true, matches: structuredClone(result.matches), ...(result.matches.length ? {} : { note: "No address in our directory matches. Check the street number and name." }) }
      : { ok: false, reason: this.addressSearch.message };
  }

  /**
   * Reviews a move with no side effects: what happens at each address, the final bill
   * estimate, any deposit and which programs move with the customer.
   * @param {"transfer"|"stop"} type
   * @param {string} moveDate YYYY-MM-DD within customer.moveDates.
   * @param {string} [newAddressId] From findAddress, for a transfer.
   */
  async quoteMove(type, moveDate, newAddressId) {
    if (!this.customer) return { ok: false, reason: "The visitor is not signed in. Moves need sign-in on the page." };
    const t = String(type ?? "").toLowerCase();
    newAddressId = this.moveTarget(t, newAddressId);
    if (t === "transfer" && !newAddressId) return { ok: false, reason: "No new home yet: the visitor chooses it on the Move page, or gives the address." };
    const result = await ApiClient.quote("moves", { type: t, moveDate, newAddressId: t === "transfer" ? newAddressId : undefined });
    if (!result.ok) {
      this.pending = null;
      this.notify();
      return { ok: false, reason: result.message || "The move could not be reviewed." };
    }
    this.pending = { kind: "move", type: t, moveDate, newAddressId: t === "transfer" ? newAddressId : null, quote: result.quote };
    this.notify();
    return { ok: true, quote: publicQuote(result.quote) };
  }

  /** A transfer with no address given goes to the new home chosen on the Move page. */
  moveTarget(type, newAddressId) {
    if (type !== "transfer") return undefined;
    return newAddressId || this.newHome?.addressId || undefined;
  }

  /** Schedules the move after a review of the same request (quoteMove). */
  async requestMove(type, moveDate, newAddressId) {
    const p = this.pending;
    const t = String(type ?? "").toLowerCase();
    // Reviewed in the assistant's move window: the visitor's choice of home and date wins.
    // (including whether it is a transfer or a stop).
    if (p?.kind === "move" && p.fromWindow) return this.commitPending("moves");
    newAddressId = this.moveTarget(t, newAddressId);
    if (!p || p.kind !== "move" || p.type !== t || p.moveDate !== moveDate || (t === "transfer" && p.newAddressId !== newAddressId)) {
      return { ok: false, reason: "Review the move first, so the visitor sees what happens at each address." };
    }
    return this.commitPending("moves");
  }

  /** Loads the public outage list. */
  async loadOutages() {
    const result = await ApiClient.outages();
    this.outages = result.ok ? { active: result.active, planned: result.planned, checkedAt: result.checkedAt } : { error: result.message || "The outage list is not available." };
    this.notify();
    return result.ok ? { ok: true, active: structuredClone(result.active), planned: structuredClone(result.planned) } : { ok: false, reason: this.outages.error };
  }

  /** Looks up addresses for the Outages page (public). */
  async findOutageAddress(query) {
    const result = await ApiClient.addresses(query);
    this.outageSearch = { query, matches: result.ok ? result.matches : [], message: result.ok ? null : result.message || "The address search is not available." };
    this.notify();
    return result.ok ? { ok: true, matches: structuredClone(result.matches) } : { ok: false, reason: this.outageSearch.message };
  }

  /**
   * Outage status for an address: known outage, planned work and any earlier report.
   * @param {string} [addressId] From find_service_address; empty means the signed-in
   *   visitor's own address.
   */
  async getOutageStatus(addressId) {
    if (!addressId && !this.customer) {
      return { ok: false, reason: "Give an address (search for it first), or sign in on the page to use your own address." };
    }
    const result = await ApiClient.outageStatus(addressId ?? "");
    if (!result.ok) return { ok: false, reason: result.message || "The outage status is not available." };
    const { ok, ...status } = result;
    this.outageStatus = status;
    this.notify();
    if (!this.outages) await this.loadOutages();
    return { ok: true, ...structuredClone(status) };
  }

  /**
   * Reviews an outage report with no side effects: the address, its status and what
   * will happen when it is sent.
   */
  async reviewOutageReport(addressId, hazard = false, breakerChecked = false) {
    const status = await this.getOutageStatus(addressId);
    if (!status.ok) return status;
    if (!status.hasService) return { ok: false, reason: `There is no active service at ${status.address}, so there is nothing to restore there.` };
    let next;
    if (hazard) next = "An emergency crew is sent. Stay at least 35 feet away from the lines and call 911 if anyone is in danger.";
    else if (status.activeOutage) next = `Your report is linked to outage ${status.activeOutage.outageId}; no separate crew is needed.`;
    else if (status.yourAddress && status.meter === "Smart meter" && !breakerChecked) next = "We check your smart meter first. If it has power, we will help you check your breaker instead of sending a crew.";
    else next = "A ticket is created and a crew assesses it.";
    const review = { address: status.address, summary: status.summary, hazard: Boolean(hazard), breakerChecked: Boolean(breakerChecked), whatHappens: next };
    this.pending = { kind: "outage", addressId: status.addressId, ownAddress: status.yourAddress, hazard: Boolean(hazard), breakerChecked: Boolean(breakerChecked), requestId: (globalThis.crypto?.randomUUID?.() ?? `r-${Date.now()}-${Math.random().toString(36).slice(2)}`), quote: review };
    this.notify();
    return { ok: true, quote: structuredClone(review) };
  }

  /** Sends the outage report after a review of the same request (reviewOutageReport). */
  async reportOutage(addressId, hazard = false, breakerChecked = false) {
    const p = this.pending;
    if (!p || p.kind !== "outage" || (addressId && p.addressId !== addressId) || p.hazard !== Boolean(hazard) || p.breakerChecked !== Boolean(breakerChecked)) {
      return { ok: false, reason: "Review the outage report first, so the visitor sees the address and what will happen." };
    }
    const result = await ApiClient.reportOutage({ addressId: p.addressId, hazard: p.hazard, breakerChecked: p.breakerChecked, requestId: p.requestId });
    this.pending = null;
    if (!result.ok) {
      this.notify();
      return { ok: false, reason: result.message || "The report could not be sent." };
    }
    if (result.customer) this.setCustomer(result.customer);
    else if (result.impact && !this.customer) {
      this.localActivity.push({ date: new Date().toISOString().slice(0, 10), confirmation: result.report.reference, ...result.impact });
      this.setCustomer(null);
    }
    this.lastReceipt = { kind: "outages", ...result.report };
    const status = await ApiClient.outageStatus(p.addressId);
    if (status.ok) {
      const { ok, ...s } = status;
      this.outageStatus = s;
    }
    this.notify();
    return { ok: true, report: structuredClone(result.report), impact: result.impact ? result.impact.label : null };
  }

  /** Hides the latest receipt. */
  clearReceipt() {
    this.lastReceipt = null;
    this.notify();
  }

  /** Drops the review without doing anything. */
  cancelPending() {
    this.pending = null;
    this.notify();
    return { ok: true };
  }

  async commitPending(kind) {
    const result = await ApiClient.commit(kind, this.pending.quote.token);
    this.pending = null;
    if (!result.ok) {
      if (result.reason === "sign_in_required") this.setCustomer(null);
      this.notify();
      return { ok: false, reason: result.message || "It could not be completed." };
    }
    if (result.customer) this.setCustomer(result.customer);
    this.bills = null;
    this.savings = null;
    this.lastReceipt = { kind, ...result.receipt };
    if (kind === "moves") this.newHome = null;
    this.notify();
    return { ok: true, receipt: structuredClone(result.receipt), impact: result.impact ? result.impact.label : null };
  }

  /** Signs out and forgets the account. */
  signOut() {
    ApiClient.clearSession();
    this.setCustomer(null);
    this.bills = null;
    this.pending = null;
    this.lastReceipt = null;
    this.addressSearch = null;
    this.newHome = null;
    this.outageSearch = null;
    this.outageStatus = null;
    this.localActivity = [];
    this.impact.setEvents([]);
    this.savings = null;
    if (["account", "bill", "pay", "savings", "move"].includes(this.section)) this.section = "home";
    this.notify();
    return { ok: true };
  }

  /** Reloads the signed-in customer's summary from the wrapper. */
  async refreshAccount() {
    const result = await ApiClient.accountSummary();
    if (result.ok) {
      this.setCustomer(result.customer);
    } else if (result.reason === "sign_in_required") {
      this.setCustomer(null);
    }
    return result;
  }
}

export class App {
  static SECTIONS = SECTIONS;
  static PROGRAMS = PROGRAMS;
  static PROGRAM_KEYS = PROGRAM_KEYS;
  static page = new PortalPage();
}
