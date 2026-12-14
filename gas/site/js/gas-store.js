// The Desert Peak Gas rules: sign-in, address lookup and gas service transfers.
//
// The page, its assistant's actions and the partner window (bridge/service-window.js)
// all use this one module, so they share one set of rules. It touches no page element.
//
// Storage: a successful sign-in and any transfer are kept in the browser's storage for
// this site's origin. The gas site's page and its window share it (same origin); other sites,
// including the one whose assistant asked, cannot read it. A real gas company would check the
// password on its own server and keep a session cookie there.
import { GasData } from "./gas-data.js";

const SESSION_KEY = "desertpeak.session";
const RECORDS_KEY = "desertpeak.records";

/**
 * Storage that lasts only as long as the object, for tests and for browsers that block
 * site storage.
 */
export class MemoryStorage {
  constructor() {
    this.items = new Map();
  }

  getItem(key) {
    return this.items.has(key) ? this.items.get(key) : null;
  }

  setItem(key, value) {
    this.items.set(key, String(value));
  }

  removeItem(key) {
    this.items.delete(key);
  }
}

/**
 * The gas company's account, address and transfer rules over the fixed data plus this
 * browser's saved changes.
 */
export class GasStore {
  /**
   * :param options: storage (with getItem/setItem/removeItem; default: this site's
   *     localStorage, or memory when it is blocked) and now (a function returning a Date).
   */
  constructor({ storage = GasStore.defaultStorage(), now = () => new Date() } = {}) {
    this.storage = storage;
    this.now = now;
  }

  /**
   * This site's localStorage, or memory storage when the browser blocks it.
   */
  static defaultStorage() {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.getItem(SESSION_KEY);
        return localStorage;
      }
    } catch {
      // Storage blocked: keep changes for this page only.
    }
    return new MemoryStorage();
  }

  // ---- dates (the gas company works in Mountain time) ----

  /**
   * Today's date in Sunvale as YYYY-MM-DD.
   */
  today() {
    return GasStore.localDate(this.now());
  }

  static localDate(date) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
    return parts;
  }

  static addDays(iso, days) {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  /**
   * The date itself when it is a weekday, else the next Monday.
   */
  static firstWeekday(iso) {
    let day = iso;
    while (["Saturday", "Sunday"].includes(GasStore.weekday(day))) {
      day = GasStore.addDays(day, 1);
    }
    return day;
  }

  /**
   * The date itself when it is a weekday, else the Friday before.
   */
  static lastWeekday(iso) {
    let day = iso;
    while (["Saturday", "Sunday"].includes(GasStore.weekday(day))) {
      day = GasStore.addDays(day, -1);
    }
    return day;
  }

  static weekday(iso) {
    return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  }

  static readableDate(iso) {
    return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }

  static money(cents) {
    return `$${(cents / 100).toFixed(2)}`;
  }

  /**
   * The first and last dates a transfer can be scheduled for, and today.
   */
  moveDates() {
    const today = this.today();
    return {
      today: today,
      todayWeekday: GasStore.weekday(today),
      // Both ends are weekdays, so the dates an assistant repeats are always allowed.
      earliest: GasStore.firstWeekday(GasStore.addDays(today, GasData.RULES.minDaysAhead)),
      latest: GasStore.lastWeekday(GasStore.addDays(today, GasData.RULES.maxDaysAhead)),
      weekdaysOnly: true,
    };
  }

  /**
   * Why a move date cannot be used, or "" when it can.
   *
   * :param iso: The date as YYYY-MM-DD.
   */
  dateProblem(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || "")) || Number.isNaN(Date.parse(`${iso}T12:00:00Z`))) {
      return "Give the move date as a calendar date.";
    }
    const dates = this.moveDates();
    if (iso < dates.earliest) {
      return `The earliest move date is ${GasStore.readableDate(dates.earliest)}: technicians need one day's notice and work Monday to Friday.`;
    }
    if (iso > dates.latest) {
      return `Desert Peak Gas schedules moves up to ${GasData.RULES.maxDaysAhead} days ahead, until ${GasStore.readableDate(dates.latest)}.`;
    }
    const day = GasStore.weekday(iso);
    if (day === "Saturday" || day === "Sunday") {
      return `${GasStore.readableDate(iso)} is a ${day}. Gas technicians work Monday to Friday, so pick a weekday.`;
    }
    return "";
  }

  // ---- public facts (shared with partner sites) ----

  /**
   * Public facts about moving gas service: fees, rules, dates and contacts. Nothing
   * about any one customer.
   */
  publicInfo() {
    const rules = GasData.RULES;
    return {
      site: "Desert Peak Gas, a fictional demo natural gas utility. All data is synthetic.",
      services: ["Natural gas"],
      serviceArea: "Homes in Sunvale and Copper Creek. Alta Pines has no gas main.",
      moveDates: this.moveDates(),
      appointmentWindows: { ...GasData.APPOINTMENTS },
      moving: {
        whoCanUseIt: "An existing Desert Peak Gas customer moving to another home in our service area. They sign in to their gas account on this site.",
        connectionFee: `${GasStore.money(rules.connectionFeeCents)}, added to the first bill at the new home`,
        deposit: `None for accounts with no past-due balance; ${GasStore.money(rules.depositCents)} when the account has a past-due balance`,
        howItWorks: "On the move date the gas at the old home is read and turned off; nobody needs to be there. At the new home a technician turns the gas on, checks for leaks and lights the pilot lights in the chosen appointment window, so an adult (18 or older) must be home.",
        finalBill: `Sent within ${rules.finalBillDays} days of the move date.`,
        newHomeMustBe: "In our service area and without an active gas account. If someone still has gas service there, they stop it first.",
      },
      startForNewCustomers: "Not available on this site yet: call customer service.",
      safety: GasData.CONTACT.gasLeak,
      contact: { ...GasData.CONTACT },
    };
  }

  // ---- addresses ----

  static normalize(text) {
    return String(text || "")
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase().replace(/[.,#]/g, " ").replace(/\s+/g, " ").trim();
  }

  /**
   * Find service addresses whose words start with the query's words.
   *
   * :param query: Part of a street address, at least 2 characters.
   * :return: {ok, matches: [address view]} or a refusal.
   */
  findAddress(query) {
    const words = GasStore.normalize(query).split(" ").filter(Boolean);
    if (words.join("").length < 2) {
      return { ok: false, reason: "Type at least part of the street address.", field: "query" };
    }
    const matches = [];
    for (const address of GasData.ADDRESSES) {
      const target = GasStore.normalize(`${address.line1} ${address.city}`).split(" ");
      if (words.every((w) => target.some((t) => t.startsWith(w)))) {
        matches.push(this.addressView(address));
      }
      if (matches.length === 5) {
        break;
      }
    }
    return {
      ok: true,
      matches: matches,
      note: matches.length ? "" : "No gas service address matches. Check the spelling, or call customer service.",
    };
  }

  static address(addressId) {
    return GasData.ADDRESSES.find((a) => a.addressId === addressId) || null;
  }

  static addressIds() {
    return GasData.ADDRESSES.map((a) => a.addressId);
  }

  /**
   * An address with what the gas company offers there.
   */
  addressView(address) {
    const served = address.status !== "OUTSIDE";
    const occupied = served && this.occupantOf(address.addressId) !== null;
    return {
      addressId: address.addressId,
      address: `${address.line1}, ${address.city}`,
      inServiceArea: served,
      availableForMoveIn: served && !occupied,
      note: served
        ? (occupied ? "A gas account is active here. The current resident stops service before a new one starts." : "Ready for a move-in: gas is turned on by a technician appointment.")
        : (GasData.OUTSIDE_NOTE[address.city] || "Outside our service area."),
    };
  }

  /**
   * The account active at an address, after this browser's saved transfers, or null.
   */
  occupantOf(addressId) {
    for (const account of GasData.ACCOUNTS) {
      if (this.currentAddressId(account) === addressId) {
        return account.accountId;
      }
      const pending = this.transferOf(account.accountId);
      if (pending && pending.toAddressId === addressId) {
        return account.accountId;
      }
    }
    const address = GasStore.address(addressId);
    return address && address.status === "OCCUPIED" && !GasData.ACCOUNTS.some((a) => a.addressId === addressId) ? "OTHER" : null;
  }

  // ---- sign-in ----

  /**
   * Check an email and password. On success, save a session for this site.
   *
   * :return: {ok: true, account} or {ok: false, reason, field}.
   */
  signIn(email, password) {
    const wanted = String(email || "").trim().toLowerCase();
    if (!wanted) {
      return { ok: false, reason: "Enter the email for your gas account.", field: "email" };
    }
    if (!password) {
      return { ok: false, reason: "Enter your password.", field: "password" };
    }
    const account = GasData.ACCOUNTS.find((a) => a.email === wanted);
    if (!account || account.password !== password) {
      return { ok: false, reason: "That email and password do not match a Desert Peak Gas account.", field: "password" };
    }
    const expires = this.now().getTime() + GasData.RULES.sessionHours * 3600 * 1000;
    this.storage.setItem(SESSION_KEY, JSON.stringify({ accountId: account.accountId, expires: expires }));
    return { ok: true, account: this.accountView() };
  }

  signOut() {
    this.storage.removeItem(SESSION_KEY);
    return { ok: true };
  }

  /**
   * The signed-in account's record, or null when nobody is signed in or the session ended.
   */
  signedInAccount() {
    let session = null;
    try {
      session = JSON.parse(this.storage.getItem(SESSION_KEY) || "null");
    } catch {
      session = null;
    }
    if (!session || typeof session.expires !== "number" || session.expires <= this.now().getTime()) {
      return null;
    }
    return GasData.ACCOUNTS.find((a) => a.accountId === session.accountId) || null;
  }

  static maskAccount(accountId) {
    return `••${accountId.slice(-4)}`;
  }

  static maskEmail(email) {
    const [name, domain] = email.split("@");
    return `${name.slice(0, 1)}•••@${domain}`;
  }

  /**
   * The signed-in customer's account for the page and the gas site's own assistant, or null.
   */
  accountView() {
    const account = this.signedInAccount();
    if (!account) {
      return null;
    }
    const address = GasStore.address(this.currentAddressId(account));
    const transfer = this.transferOf(account.accountId);
    return {
      name: `${account.firstName} ${account.lastName.slice(0, 1)}.`,
      account: GasStore.maskAccount(account.accountId),
      email: GasStore.maskEmail(account.email),
      serviceAddress: `${address.line1}, ${address.city}`,
      services: ["Natural gas"],
      balance: GasStore.money(account.balanceCents),
      pastDue: GasStore.money(account.pastDueCents),
      lastBill: GasStore.money(account.lastBillCents),
      autopay: account.autopay,
      paperless: account.paperless,
      scheduledTransfer: transfer ? this.transferView(transfer) : null,
    };
  }

  // ---- transfers ----

  records() {
    try {
      const saved = JSON.parse(this.storage.getItem(RECORDS_KEY) || "{}");
      return saved && typeof saved === "object" ? { transfers: {}, ...saved } : { transfers: {} };
    } catch {
      return { transfers: {} };
    }
  }

  transferOf(accountId) {
    return this.records().transfers[accountId] || null;
  }

  /**
   * The account's service address today. A scheduled transfer changes it only once its
   * date has come.
   */
  currentAddressId(account) {
    const transfer = this.transferOf(account.accountId);
    if (transfer && transfer.moveDate <= this.today()) {
      return transfer.toAddressId;
    }
    return account.addressId;
  }

  /**
   * Check a transfer for the signed-in customer and say exactly what would happen,
   * changing nothing.
   *
   * :param request: moveDate (YYYY-MM-DD), addressId (the new home) and appointment
   *     ("AM" or "PM", the turn-on window at the new home).
   * :return: {ok: true, quote} or {ok: false, reason, field}.
   */
  quoteTransfer({ moveDate, addressId, appointment }) {
    const account = this.signedInAccount();
    if (!account) {
      return { ok: false, reason: "Sign in to your gas account first.", field: "signIn" };
    }
    const existing = this.transferOf(account.accountId);
    if (existing && existing.moveDate > this.today()) {
      return { ok: false, reason: `A move is already scheduled for ${GasStore.readableDate(existing.moveDate)} (confirmation ${existing.confirmation}). To change it, call customer service at ${GasData.CONTACT.phone}.`, field: "account" };
    }
    const dateProblem = this.dateProblem(moveDate);
    if (dateProblem) {
      return { ok: false, reason: dateProblem, field: "moveDate" };
    }
    const to = GasStore.address(addressId);
    if (!to) {
      return { ok: false, reason: "Choose the new home from our address list.", field: "addressId" };
    }
    const fromId = this.currentAddressId(account);
    if (to.addressId === fromId) {
      return { ok: false, reason: "That is the home you have gas service at now. Choose the new home.", field: "addressId" };
    }
    if (to.status === "OUTSIDE") {
      return { ok: false, reason: `${to.line1}, ${to.city} is outside our service area. ${GasData.OUTSIDE_NOTE[to.city] || ""} Call customer service to stop gas service instead.`.replace("  ", " "), field: "addressId" };
    }
    if (this.occupantOf(to.addressId) !== null) {
      return { ok: false, reason: `A gas account is still active at ${to.line1}. The current resident stops service before yours can start. Choose another home, or call customer service.`, field: "addressId" };
    }
    if (!Object.hasOwn(GasData.APPOINTMENTS, appointment)) {
      return { ok: false, reason: "Choose a turn-on appointment at the new home: morning (8 am to 12 pm) or afternoon (12 pm to 4 pm).", field: "appointment" };
    }
    const from = GasStore.address(fromId);
    const rules = GasData.RULES;
    const depositCents = account.pastDueCents > 0 ? rules.depositCents : 0;
    return {
      ok: true,
      quote: {
        account: GasStore.maskAccount(account.accountId),
        moveDate: moveDate,
        moveDateText: GasStore.readableDate(moveDate),
        appointment: appointment,
        appointmentText: `${GasStore.readableDate(moveDate)}, ${GasData.APPOINTMENTS[appointment]}`,
        from: `${from.line1}, ${from.city}`,
        to: `${to.line1}, ${to.city}`,
        fromAddressId: from.addressId,
        toAddressId: to.addressId,
        oldHome: `The gas is read and turned off on ${GasStore.readableDate(moveDate)} for your final bill, sent within ${rules.finalBillDays} days. Nobody needs to be home.`,
        newHome: `A technician turns the gas on, checks for leaks and lights the pilot lights in the ${GasData.APPOINTMENTS[appointment]} window. An adult (18 or older) must be home.`,
        connectionFee: GasStore.money(rules.connectionFeeCents),
        deposit: depositCents ? GasStore.money(depositCents) : "None",
        depositNote: depositCents ? "Required because the account has a past-due balance; added to the first bill at the new home." : "",
        payment: "Nothing to pay now: the fee is added to the first bill at the new home.",
      },
    };
  }

  /**
   * Schedule the transfer after the same checks as quoteTransfer.
   *
   * :return: {ok: true, receipt} or {ok: false, reason, field}.
   */
  transfer(request) {
    const checked = this.quoteTransfer(request);
    if (!checked.ok) {
      return checked;
    }
    const account = this.signedInAccount();
    const quote = checked.quote;
    const record = {
      confirmation: `GS-${GasStore.code(`${account.accountId}|${quote.toAddressId}|${quote.moveDate}`)}`,
      moveDate: quote.moveDate,
      fromAddressId: quote.fromAddressId,
      toAddressId: quote.toAddressId,
      appointment: quote.appointment,
      scheduledAt: this.now().toISOString(),
    };
    const records = this.records();
    records.transfers[account.accountId] = record;
    this.storage.setItem(RECORDS_KEY, JSON.stringify(records));
    return { ok: true, receipt: { ...quote, confirmation: record.confirmation } };
  }

  /**
   * A short code from a string, so the same transfer gets the same confirmation.
   */
  static code(text) {
    let hash = 7;
    for (const ch of text) {
      hash = (hash * 31 + ch.codePointAt(0)) % 9000;
    }
    return String(1000 + hash);
  }

  transferView(record) {
    const to = GasStore.address(record.toAddressId);
    const from = GasStore.address(record.fromAddressId);
    return {
      confirmation: record.confirmation,
      moveDate: record.moveDate,
      moveDateText: GasStore.readableDate(record.moveDate),
      from: `${from.line1}, ${from.city}`,
      to: `${to.line1}, ${to.city}`,
      appointmentText: `${GasStore.readableDate(record.moveDate)}, ${GasData.APPOINTMENTS[record.appointment] || ""}`,
      status: record.moveDate > this.today() ? "Scheduled" : "Done",
    };
  }

  /**
   * Forget this browser's transfers and sign out, so the demo starts fresh.
   */
  resetDemo() {
    this.storage.removeItem(RECORDS_KEY);
    this.storage.removeItem(SESSION_KEY);
    return { ok: true };
  }
}
