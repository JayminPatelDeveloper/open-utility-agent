// Desert Peak Gas: the page object and the page's own controls.
//
// App.page holds what the page shows and wraps GasStore's rules. The page's controls,
// the assistant's actions (site-actions.js) and site.js all use App.page, so the page and
// the assistant share one set of rules. Imports use the URL index.html uses, so there is
// one copy of the page state.
import { GasData } from "./gas-data.js";
import { GasStore } from "./gas-store.js";

const SECTIONS = Object.freeze({
  home: "Home: services, contact",
  account: "My gas account (signed in)",
  move: "Move gas service to another home in our area (signed in)",
  lookup: "Service lookup by address",
  fees: "Fees, rules and gas safety",
});

/**
 * What the page shows and the operations its controls and the assistant use.
 */
export class GasPage {
  constructor(store = new GasStore()) {
    this.store = store;
    this.section = "home";
    this.signInOpen = false;
    this.lastReceipt = null;
    this.listeners = [];
  }

  onChange(listener) {
    this.listeners.push(listener);
  }

  notify() {
    for (const listener of this.listeners) {
      listener(this);
    }
  }

  get account() {
    return this.store.accountView();
  }

  /**
   * The page state for the assistant: sign-in, the masked account, the section, what the
   * site offers and contacts.
   */
  getState() {
    const account = this.account;
    return {
      site: "Desert Peak Gas, a fictional demo natural gas utility. All data is synthetic.",
      currentSection: this.section,
      sections: { ...SECTIONS },
      signedIn: Boolean(account),
      account: account,
      signIn: account ? null : "The visitor is not signed in. Only the visitor signs in, with the Sign in form at the top of this page, using their gas account email. Never ask for an email or password in chat.",
      availableNow: account
        ? ["the gas account summary: balance, past due, service address", "moving gas service to another home in our area, with a turn-on appointment (see moveDates and appointmentWindows)", "service lookup for any address", "fees, rules and gas safety"]
        : ["service lookup for any address", "fees, rules and gas safety", "signing in on the page to see the gas account and move service"],
      notAvailable: ["starting service for a new customer", "stopping service when leaving our area", "paying a gas bill online"],
      moveDates: this.store.moveDates(),
      appointmentWindows: { ...GasData.APPOINTMENTS },
      gasLeak: GasData.CONTACT.gasLeak,
      contact: { ...GasData.CONTACT },
      homePage: GasPage.homeUrl(),
    };
  }

  static homeUrl() {
    return typeof location === "undefined" ? "" : new URL("./", location.href).href;
  }

  publicInfo() {
    return { ...this.store.publicInfo(), homePage: GasPage.homeUrl() };
  }

  goTo(section) {
    if (!Object.hasOwn(SECTIONS, section)) {
      return { ok: false, reason: `There is no "${section}" section. Sections: ${Object.keys(SECTIONS).join(", ")}.`, field: "section" };
    }
    this.section = section;
    this.notify();
    return { ok: true, currentSection: section };
  }

  openSignIn() {
    const account = this.account;
    if (account) {
      return { ok: false, reason: `The visitor is already signed in as ${account.name}.` };
    }
    this.signInOpen = true;
    this.notify();
    return { ok: true, message: "The gas account sign-in form is open at the top of the page. The visitor types their gas account email and password there, or picks a demo customer." };
  }

  signIn(email, password) {
    const result = this.store.signIn(email, password);
    if (result.ok) {
      this.signInOpen = false;
    }
    this.notify();
    return result;
  }

  signOut() {
    this.store.signOut();
    this.lastReceipt = null;
    this.notify();
    return { ok: true };
  }

  findAddress(query) {
    return this.store.findAddress(query);
  }

  quoteTransfer(moveDate, addressId, appointment) {
    return this.store.quoteTransfer({ moveDate, addressId, appointment });
  }

  transfer(moveDate, addressId, appointment) {
    const result = this.store.transfer({ moveDate, addressId, appointment });
    if (result.ok) {
      this.lastReceipt = result.receipt;
      this.section = "move";
    }
    this.notify();
    return result;
  }

  resetDemo() {
    this.store.resetDemo();
    this.lastReceipt = null;
    this.notify();
  }
}

export class App {
  static page = new GasPage();
}

/**
 * Draws App.page into index.html and wires the page's own controls.
 */
class GasUi {
  static start() {
    const page = App.page;
    page.onChange(() => GasUi.render());
    // Another window of this site (the partner window) can sign in or move services.
    window.addEventListener("storage", () => page.notify());
    window.addEventListener("hashchange", GasUi.fromHash);
    GasUi.wire();
    GasUi.fromHash();
    GasUi.render();
  }

  static $(selector) {
    return document.querySelector(selector);
  }

  static fromHash() {
    const name = (location.hash.match(/^#\/(\w+)/) || [])[1] || "home";
    if (Object.hasOwn(SECTIONS, name) && name !== App.page.section) {
      App.page.goTo(name);
    }
  }

  static wire() {
    const $ = GasUi.$;
    $("#signin-toggle").addEventListener("click", () => {
      App.page.signInOpen = !App.page.signInOpen;
      App.page.notify();
      if (App.page.signInOpen) {
        $("#signin-email").focus();
      }
    });
    for (const button of document.querySelectorAll("[data-open-signin]")) {
      button.addEventListener("click", () => {
        App.page.openSignIn();
        $("#signin-email").focus();
      });
    }
    $("#signin-demo").addEventListener("change", (event) => {
      const email = event.target.value;
      if (!email) {
        return;
      }
      const account = GasData.ACCOUNTS.find((a) => a.email === email);
      $("#signin-email").value = email;
      $("#signin-password").value = account ? account.password : "";
    });
    $("#signin-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const result = App.page.signIn($("#signin-email").value, $("#signin-password").value);
      $("#signin-error").textContent = result.ok ? "" : result.reason;
      if (result.ok) {
        $("#signin-form").reset();
      }
    });
    $("#signout").addEventListener("click", () => App.page.signOut());
    $("#demo-reset").addEventListener("click", () => {
      App.page.resetDemo();
      $("#demo-reset-note").textContent = "Done: signed out of the gas site and gas moves in this browser cleared.";
    });
    GasUi.wireMove();
    $("#lookup-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const result = App.page.findAddress($("#lookup-address").value);
      const box = $("#lookup-result");
      box.replaceChildren();
      if (!result.ok || result.matches.length === 0) {
        box.append(GasUi.el("p", result.ok ? result.note : result.reason, "error"));
        return;
      }
      for (const match of result.matches) {
        box.append(GasUi.el("p", `${match.address}: ${match.note}`));
      }
    });
  }

  static wireMove() {
    const $ = GasUi.$;
    const state = { addressId: "" };
    const update = () => {
      const quoteBox = $("#move-quote");
      quoteBox.replaceChildren();
      $("#move-error").textContent = "";
      $("#move-submit").disabled = true;
      if (!state.addressId || !$("#move-date").value) {
        return;
      }
      const review = App.page.quoteTransfer($("#move-date").value, state.addressId, GasUi.appointment());
      if (!review.ok) {
        $("#move-error").textContent = review.reason;
        return;
      }
      quoteBox.append(GasUi.quoteList(review.quote));
      $("#move-submit").disabled = !$("#move-adult").checked;
    };
    $("#move-address").addEventListener("input", (event) => {
      state.addressId = "";
      const list = $("#move-matches");
      list.replaceChildren();
      const result = App.page.findAddress(event.target.value);
      if (result.ok) {
        for (const match of result.matches) {
          const item = GasUi.el("li", "");
          const button = GasUi.el("button", match.inServiceArea ? match.address : `${match.address} (outside our service area)`, "match");
          button.type = "button";
          button.addEventListener("click", () => {
            state.addressId = match.addressId;
            $("#move-address").value = match.address;
            list.replaceChildren();
            update();
          });
          item.append(button);
          list.append(item);
        }
      }
      update();
    });
    $("#move-date").addEventListener("change", update);
    for (const input of document.querySelectorAll("#move-form input[name=appointment], #move-adult")) {
      input.addEventListener("change", update);
    }
    $("#move-form").addEventListener("submit", (event) => {
      event.preventDefault();
      if (!$("#move-adult").checked) {
        return;
      }
      const result = App.page.transfer($("#move-date").value, state.addressId, GasUi.appointment());
      if (!result.ok) {
        $("#move-error").textContent = result.reason;
      }
    });
  }

  static appointment() {
    return document.querySelector("#move-form input[name=appointment]:checked")?.value || "";
  }

  static quoteList(quote) {
    return GasUi.summary([
      ["From", quote.from],
      ["To", quote.to],
      ["Move date", quote.moveDateText],
      ["Old home", quote.oldHome],
      ["New home", quote.newHome],
      ["Turn-on appointment", quote.appointmentText],
      ["Connection fee", `${quote.connectionFee}. ${quote.payment}`],
      ["Deposit", quote.depositNote ? `${quote.deposit}. ${quote.depositNote}` : quote.deposit],
    ]);
  }

  static summary(pairs) {
    const list = GasUi.el("dl", "", "summary");
    for (const [term, value] of pairs) {
      list.append(GasUi.el("dt", term), GasUi.el("dd", String(value)));
    }
    return list;
  }

  static el(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }

  static render() {
    const $ = GasUi.$;
    const page = App.page;
    const account = page.account;
    for (const section of document.querySelectorAll("[data-section]")) {
      section.hidden = section.dataset.section !== page.section;
    }
    for (const link of document.querySelectorAll("[data-nav]")) {
      if (link.dataset.nav === page.section) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    }
    if (location.hash !== `#/${page.section}`) {
      history.replaceState(null, "", `#/${page.section}`);
    }
    $("#auth-signed-out").hidden = Boolean(account);
    $("#auth-signed-in").hidden = !account;
    $("#auth-who").textContent = account ? `${account.name} · Account ${account.account}` : "";
    $("#signin-panel").hidden = Boolean(account) || !page.signInOpen;
    $("#signin-toggle").setAttribute("aria-expanded", String(!account && page.signInOpen));
    const c = GasData.CONTACT;
    $("#contact-line").textContent = `Customer service ${c.phone}, ${c.hours}.`;
    $("#gas-leak-line").textContent = c.gasLeak;
    // Account
    $("#account-signed-out").hidden = Boolean(account);
    $("#account-signed-in").hidden = !account;
    if (account) {
      $("#account-summary").replaceChildren(...GasUi.summary([
        ["Name", account.name],
        ["Account", account.account],
        ["Email", account.email],
        ["Service address", account.serviceAddress],
        ["Service", account.services.join(", ")],
        ["Balance", account.balance],
        ["Past due", account.pastDue],
        ["Last bill", account.lastBill],
        ["AutoPay", account.autopay ? "On" : "Off"],
        ["Paperless", account.paperless ? "On" : "Off"],
      ]).children);
      const t = account.scheduledTransfer;
      $("#account-transfer").hidden = !t;
      if (t) {
        $("#account-transfer").replaceChildren(GasUi.el("h2", `Move ${t.status.toLowerCase()}: ${t.confirmation}`), GasUi.el("p", `${t.from} → ${t.to} on ${t.moveDateText}. Turn-on appointment: ${t.appointmentText}.`));
      }
    }
    // Move
    const dates = page.store.moveDates();
    const scheduled = account?.scheduledTransfer?.status === "Scheduled" ? account.scheduledTransfer : null;
    $("#move-signed-out").hidden = Boolean(account);
    $("#move-scheduled").hidden = !scheduled || Boolean(page.lastReceipt);
    $("#move-form").hidden = !account || Boolean(scheduled);
    if (scheduled) {
      $("#move-scheduled").replaceChildren(GasUi.el("h2", `Your move is scheduled: ${scheduled.confirmation}`), GasUi.el("p", `${scheduled.from} → ${scheduled.to} on ${scheduled.moveDateText}. To change it, call customer service at ${c.phone}.`));
    }
    if (account) {
      $("#move-from").textContent = `Moving gas service from ${account.serviceAddress} (account ${account.account}).`;
    }
    $("#move-date").min = dates.earliest;
    $("#move-date").max = dates.latest;
    $("#move-date-help").textContent = `A weekday from ${GasStore.readableDate(dates.earliest)} to ${GasStore.readableDate(dates.latest)}.`;
    const receipt = page.lastReceipt;
    $("#move-receipt").hidden = !receipt;
    if (receipt) {
      $("#move-receipt").replaceChildren(GasUi.el("h2", `Scheduled: ${receipt.confirmation}`), GasUi.quoteList(receipt));
    }
    // Fees
    const info = page.publicInfo();
    $("#fees-list").replaceChildren(...GasUi.summary([
      ["Who can move services online", info.moving.whoCanUseIt],
      ["Connection fee", info.moving.connectionFee],
      ["Deposit", info.moving.deposit],
      ["Move dates", `Weekdays, ${GasData.RULES.minDaysAhead} to ${GasData.RULES.maxDaysAhead} days ahead`],
      ["Turn-on appointments", Object.values(GasData.APPOINTMENTS).join(" or ")],
      ["On moving day", info.moving.howItWorks],
      ["Final bill", info.moving.finalBill],
      ["The new home", info.moving.newHomeMustBe],
      ["Service area", info.serviceArea],
      ["New customers", info.startForNewCustomers],
      ["Smell gas?", info.safety],
    ]).children);
  }
}

if (typeof document !== "undefined" && document.querySelector("#main")) {
  GasUi.start();
}
