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
  impact: "Impact",
});

const COMING_SOON = Object.freeze([
  "outage status and outage reporting",
  "paying a bill",
  "AutoPay, paperless billing and budget billing enrollment",
  "payment arrangements for past-due balances",
  "starting, stopping or transferring service",
]);

const CONTACT = Object.freeze({
  customerCare: "1-800-555-0123 (fictional), weekdays 7 am to 7 pm",
  emergency: "For downed, sparking or damaged lines: stay at least 35 feet away and call 911, then 1-800-555-0199 (fictional, 24/7).",
});

const PROGRAM_LABELS = Object.freeze({
  autopay: "AutoPay",
  paperless: "Paperless billing",
  budgetBilling: "Budget billing",
  outageAlerts: "Outage alerts",
});

/** The account summary as the agent reads it: programs in plain words, not field names. */
function agentCustomer(customer) {
  const copy = structuredClone(customer);
  copy.programs = Object.fromEntries(Object.entries(PROGRAM_LABELS).map(([key, label]) => [label, customer.programs?.[key] ? "On" : "Off"]));
  copy.budgetBillingAvailability = customer.budgetBilling?.note ?? null;
  delete copy.budgetBilling;
  return copy;
}

class PortalPage {
  constructor() {
    this.section = "home";
    this.customer = null;
    this.bills = null;
    this.billsError = null;
    this.signInOpen = false;
    this.impact = new ImpactModel();
    this.listeners = new Set();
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
    else this.customer = null;
    const signedIn = Boolean(this.customer);
    return {
      site: "Southwest Valley Power, a fictional demo electric utility. All data is synthetic.",
      currentSection: this.section,
      sections: { ...SECTIONS },
      signedIn,
      customer: signedIn ? agentCustomer(this.customer) : null,
      signIn: signedIn
        ? null
        : "The visitor is not signed in. Only the visitor can sign in, with the Sign in form at the top of this page. Never ask for a username or password in chat.",
      availableNow: signedIn
        ? ["account summary: balance, due date, past-due amount, meter type, rate plan, programs", "bill details, 13 months of usage and why the latest bill changed", "the Impact page"]
        : ["the Impact page", "signing in on the page to see an account summary"],
      comingSoon: [...COMING_SOON],
      contact: { ...CONTACT },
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
      this.customer = result.customer;
      this.bills = null;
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
      if (result.reason === "sign_in_required") this.customer = null;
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

  /** Signs out and forgets the account. */
  signOut() {
    ApiClient.clearSession();
    this.customer = null;
    this.bills = null;
    if (this.section === "account" || this.section === "bill") this.section = "home";
    this.notify();
    return { ok: true };
  }

  /** Reloads the signed-in customer's summary from the wrapper. */
  async refreshAccount() {
    const result = await ApiClient.accountSummary();
    if (result.ok) {
      this.customer = result.customer;
    } else if (result.reason === "sign_in_required") {
      this.customer = null;
    }
    return result;
  }
}

export class App {
  static SECTIONS = SECTIONS;
  static page = new PortalPage();
}
