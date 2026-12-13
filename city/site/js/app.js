// City of Sunvale Utilities: the page object and the page's own controls.
//
// App.page holds what the page shows and wraps CityStore's rules. The page's controls,
// the assistant's actions (site-actions.js) and site.js all use App.page, so the page and
// the assistant share one set of rules. Imports use the URL index.html uses, so there is
// one copy of the page state.
import { CityData } from "./city-data.js";
import { CityStore } from "./city-store.js";

const SECTIONS = Object.freeze({
  home: "Home: services, contact",
  account: "My City account (signed in)",
  move: "Move City services to another Sunvale home (signed in)",
  trash: "Trash day lookup by address",
  fees: "Fees and rules for moving",
});

/**
 * What the page shows and the operations its controls and the assistant use.
 */
export class CityPage {
  constructor(store = new CityStore()) {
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
      site: "City of Sunvale Utilities, a fictional demo city water, sewer and trash utility. All data is synthetic.",
      currentSection: this.section,
      sections: { ...SECTIONS },
      signedIn: Boolean(account),
      account: account,
      signIn: account ? null : "The visitor is not signed in. Only the visitor signs in, with the Sign in form at the top of this page, using their City account email. Never ask for an email or password in chat.",
      availableNow: account
        ? ["the City account summary: balance, past due, services, trash day", "moving City services to another home inside Sunvale (see moveDates)", "trash day lookup for any Sunvale address", "fees and rules for moving"]
        : ["trash day lookup for any Sunvale address", "fees and rules for moving", "signing in on the page to see the City account and move services"],
      notAvailable: ["starting service for someone new to Sunvale", "stopping service when leaving Sunvale", "paying a City bill online"],
      moveDates: this.store.moveDates(),
      contact: { ...CityData.CONTACT },
      homePage: CityPage.homeUrl(),
    };
  }

  static homeUrl() {
    return typeof location === "undefined" ? "" : new URL("./", location.href).href;
  }

  publicInfo() {
    return { ...this.store.publicInfo(), homePage: CityPage.homeUrl() };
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
    return { ok: true, message: "The City sign-in form is open at the top of the page. The visitor types their City account email and password there, or picks a demo customer." };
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

  quoteTransfer(moveDate, addressId) {
    return this.store.quoteTransfer({ moveDate, addressId });
  }

  transfer(moveDate, addressId) {
    const result = this.store.transfer({ moveDate, addressId });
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
  static page = new CityPage();
}

/**
 * Draws App.page into index.html and wires the page's own controls.
 */
class CityUi {
  static start() {
    const page = App.page;
    page.onChange(() => CityUi.render());
    // Another window of this site (the partner window) can sign in or move services.
    window.addEventListener("storage", () => page.notify());
    window.addEventListener("hashchange", CityUi.fromHash);
    CityUi.wire();
    CityUi.fromHash();
    CityUi.render();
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
    const $ = CityUi.$;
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
      const account = CityData.ACCOUNTS.find((a) => a.email === email);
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
      $("#demo-reset-note").textContent = "Done: signed out of the City site and City moves in this browser cleared.";
    });
    CityUi.wireMove();
    $("#trash-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const result = App.page.findAddress($("#trash-address").value);
      const box = $("#trash-result");
      box.replaceChildren();
      if (!result.ok || result.matches.length === 0) {
        box.append(CityUi.el("p", result.ok ? result.note : result.reason, "error"));
        return;
      }
      for (const match of result.matches) {
        const line = match.insideCityLimits
          ? `${match.address}: trash every ${match.trashDay}. Recycling: ${match.recycling}.`
          : `${match.address}: ${match.note}`;
        box.append(CityUi.el("p", line));
      }
    });
  }

  static wireMove() {
    const $ = CityUi.$;
    const state = { addressId: "" };
    const update = () => {
      const quoteBox = $("#move-quote");
      quoteBox.replaceChildren();
      $("#move-error").textContent = "";
      $("#move-submit").disabled = true;
      if (!state.addressId || !$("#move-date").value) {
        return;
      }
      const review = App.page.quoteTransfer($("#move-date").value, state.addressId);
      if (!review.ok) {
        $("#move-error").textContent = review.reason;
        return;
      }
      quoteBox.append(CityUi.quoteList(review.quote));
      $("#move-submit").disabled = false;
    };
    $("#move-address").addEventListener("input", (event) => {
      state.addressId = "";
      const list = $("#move-matches");
      list.replaceChildren();
      const result = App.page.findAddress(event.target.value);
      if (result.ok) {
        for (const match of result.matches) {
          const item = CityUi.el("li", "");
          const button = CityUi.el("button", match.insideCityLimits ? match.address : `${match.address} (outside City limits)`, "match");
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
    $("#move-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const result = App.page.transfer($("#move-date").value, state.addressId);
      if (!result.ok) {
        $("#move-error").textContent = result.reason;
      }
    });
  }

  static quoteList(quote) {
    return CityUi.summary([
      ["From", quote.from],
      ["To", quote.to],
      ["Move date", quote.moveDateText],
      ["Services", quote.services.join(", ")],
      ["Old home", quote.oldHome],
      ["New home", quote.newHome],
      ["Trash day at the new home", `${quote.trashDay}; first pickup ${quote.firstPickup}`],
      ["Recycling", quote.recycling],
      ["Transfer fee", `${quote.transferFee}. ${quote.payment}`],
      ["Deposit", quote.depositNote ? `${quote.deposit}. ${quote.depositNote}` : quote.deposit],
    ]);
  }

  static summary(pairs) {
    const list = CityUi.el("dl", "", "summary");
    for (const [term, value] of pairs) {
      list.append(CityUi.el("dt", term), CityUi.el("dd", String(value)));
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
    const $ = CityUi.$;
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
    const c = CityData.CONTACT;
    $("#contact-line").textContent = `Customer service ${c.phone}, ${c.hours}. Water emergencies after hours: ${c.afterHoursWaterEmergency}.`;
    // Account
    $("#account-signed-out").hidden = Boolean(account);
    $("#account-signed-in").hidden = !account;
    if (account) {
      $("#account-summary").replaceChildren(...CityUi.summary([
        ["Name", account.name],
        ["Account", account.account],
        ["Email", account.email],
        ["Service address", account.serviceAddress],
        ["Services", account.services.join(", ")],
        ["Trash day", account.trashDay],
        ["Recycling", account.recycling],
        ["Balance", account.balance],
        ["Past due", account.pastDue],
        ["Last bill", account.lastBill],
        ["AutoPay", account.autopay ? "On" : "Off"],
        ["Paperless", account.paperless ? "On" : "Off"],
      ]).children);
      const t = account.scheduledTransfer;
      $("#account-transfer").hidden = !t;
      if (t) {
        $("#account-transfer").replaceChildren(CityUi.el("h2", `Move ${t.status.toLowerCase()}: ${t.confirmation}`), CityUi.el("p", `${t.from} → ${t.to} on ${t.moveDateText}. Trash day at the new home: ${t.trashDay}.`));
      }
    }
    // Move
    const dates = page.store.moveDates();
    const scheduled = account?.scheduledTransfer?.status === "Scheduled" ? account.scheduledTransfer : null;
    $("#move-signed-out").hidden = Boolean(account);
    $("#move-scheduled").hidden = !scheduled || Boolean(page.lastReceipt);
    $("#move-form").hidden = !account || Boolean(scheduled);
    if (scheduled) {
      $("#move-scheduled").replaceChildren(CityUi.el("h2", `Your move is scheduled: ${scheduled.confirmation}`), CityUi.el("p", `${scheduled.from} → ${scheduled.to} on ${scheduled.moveDateText}. To change it, call customer service at ${c.phone}.`));
    }
    if (account) {
      $("#move-from").textContent = `Moving City services from ${account.serviceAddress} (account ${account.account}).`;
    }
    $("#move-date").min = dates.earliest;
    $("#move-date").max = dates.latest;
    $("#move-date-help").textContent = `A weekday from ${CityStore.readableDate(dates.earliest)} to ${CityStore.readableDate(dates.latest)}.`;
    const receipt = page.lastReceipt;
    $("#move-receipt").hidden = !receipt;
    if (receipt) {
      $("#move-receipt").replaceChildren(CityUi.el("h2", `Scheduled: ${receipt.confirmation}`), CityUi.quoteList(receipt));
    }
    // Fees
    const info = page.publicInfo();
    $("#fees-list").replaceChildren(...CityUi.summary([
      ["Who can move services online", info.moving.whoCanUseIt],
      ["Transfer fee", info.moving.transferFee],
      ["Deposit", info.moving.deposit],
      ["Move dates", `Weekdays, ${CityData.RULES.minDaysAhead} to ${CityData.RULES.maxDaysAhead} days ahead`],
      ["On moving day", info.moving.howItWorks],
      ["Final bill", info.moving.finalBill],
      ["The new home", info.moving.newHomeMustBe],
      ["Service area", info.serviceArea],
      ["New to Sunvale", info.startForNewResidents],
    ]).children);
  }
}

if (typeof document !== "undefined" && document.querySelector("#main")) {
  CityUi.start();
}
