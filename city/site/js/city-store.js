// The City of Sunvale Utilities rules: sign-in, address lookup and service transfers.
//
// The page, its assistant's actions and the partner window (bridge/transfer-window.js)
// all use this one module, so they share one set of rules. It touches no page element.
//
// Storage: a successful sign-in and any transfer are kept in the browser's storage for
// this site's origin. The City's page and its window share it (same origin); other sites,
// including the one whose assistant asked, cannot read it. A real city would check the
// password on its own server and keep a session cookie there.
import { CityData } from "./city-data.js";

const SESSION_KEY = "sunvale.session";
const RECORDS_KEY = "sunvale.records";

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
 * The City's account, address and transfer rules over the fixed data plus this
 * browser's saved changes.
 */
export class CityStore {
  /**
   * :param options: storage (with getItem/setItem/removeItem; default: this site's
   *     localStorage, or memory when it is blocked) and now (a function returning a Date).
   */
  constructor({ storage = CityStore.defaultStorage(), now = () => new Date() } = {}) {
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

  // ---- dates (the City works in Mountain time) ----

  /**
   * Today's date in Sunvale as YYYY-MM-DD.
   */
  today() {
    return CityStore.localDate(this.now());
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
    while (["Saturday", "Sunday"].includes(CityStore.weekday(day))) {
      day = CityStore.addDays(day, 1);
    }
    return day;
  }

  /**
   * The date itself when it is a weekday, else the Friday before.
   */
  static lastWeekday(iso) {
    let day = iso;
    while (["Saturday", "Sunday"].includes(CityStore.weekday(day))) {
      day = CityStore.addDays(day, -1);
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
      todayWeekday: CityStore.weekday(today),
      // Both ends are weekdays, so the dates an assistant repeats are always allowed.
      earliest: CityStore.firstWeekday(CityStore.addDays(today, CityData.RULES.minDaysAhead)),
      latest: CityStore.lastWeekday(CityStore.addDays(today, CityData.RULES.maxDaysAhead)),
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
      return `The earliest move date is ${CityStore.readableDate(dates.earliest)}: the City needs one day's notice and works Monday to Friday.`;
    }
    if (iso > dates.latest) {
      return `The City schedules moves up to ${CityData.RULES.maxDaysAhead} days ahead, until ${CityStore.readableDate(dates.latest)}.`;
    }
    const day = CityStore.weekday(iso);
    if (day === "Saturday" || day === "Sunday") {
      return `${CityStore.readableDate(iso)} is a ${day}. City crews read water meters Monday to Friday, so pick a weekday.`;
    }
    return "";
  }

  // ---- public facts (shared with partner sites) ----

  /**
   * Public facts about moving City services: fees, rules, dates and contacts. Nothing
   * about any one customer.
   */
  publicInfo() {
    const rules = CityData.RULES;
    return {
      site: "City of Sunvale Utilities, a fictional demo city utility. All data is synthetic.",
      services: CityData.SERVICES.map((s) => CityData.SERVICE_NAMES[s]),
      serviceArea: "Homes inside Sunvale city limits. Copper Creek and Alta Pines are served by other water providers.",
      moveDates: this.moveDates(),
      moving: {
        whoCanUseIt: "An existing City customer moving to another home inside Sunvale. They sign in to their City account on this site.",
        transferFee: `${CityStore.money(rules.transferFeeCents)}, added to the first bill at the new home`,
        deposit: `None for accounts with no past-due balance; ${CityStore.money(rules.depositCents)} when the account has a past-due balance`,
        howItWorks: "On the move date the City reads the water meter at the old home for the final bill and turns water on at the new home. Sewer, trash and recycling move with water. Trash is picked up weekly and recycling every other week, on the new home's pickup day.",
        finalBill: `Sent within ${rules.finalBillDays} days of the move date.`,
        newHomeMustBe: "Inside City limits and without an active City account. If someone still has service there, they stop it first.",
      },
      startForNewResidents: "Not available on this site yet: call customer service.",
      contact: { ...CityData.CONTACT },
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
    const words = CityStore.normalize(query).split(" ").filter(Boolean);
    if (words.join("").length < 2) {
      return { ok: false, reason: "Type at least part of the street address.", field: "query" };
    }
    const matches = [];
    for (const address of CityData.ADDRESSES) {
      const target = CityStore.normalize(`${address.line1} ${address.city}`).split(" ");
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
      note: matches.length ? "" : "No City service address matches. Check the spelling, or call customer service.",
    };
  }

  static address(addressId) {
    return CityData.ADDRESSES.find((a) => a.addressId === addressId) || null;
  }

  static addressIds() {
    return CityData.ADDRESSES.map((a) => a.addressId);
  }

  /**
   * An address with what the City offers there.
   */
  addressView(address) {
    const inCity = address.status !== "OUTSIDE";
    return {
      addressId: address.addressId,
      address: `${address.line1}, ${address.city}`,
      insideCityLimits: inCity,
      trashDay: inCity ? address.pickupDay : null,
      recycling: inCity ? `Every other ${address.pickupDay} (week ${address.recyclingWeek})` : null,
      availableForMoveIn: this.occupantOf(address.addressId) === null && inCity,
      note: inCity
        ? (this.occupantOf(address.addressId) ? "A City account is active here. The current resident stops service before a new one starts." : "Ready for a move-in.")
        : `Outside City limits: ${CityData.OUTSIDE_PROVIDERS[address.city] || "another provider"} serves this address.`,
    };
  }

  /**
   * The account active at an address, after this browser's saved transfers, or null.
   */
  occupantOf(addressId) {
    for (const account of CityData.ACCOUNTS) {
      if (this.currentAddressId(account) === addressId) {
        return account.accountId;
      }
      const pending = this.transferOf(account.accountId);
      if (pending && pending.toAddressId === addressId) {
        return account.accountId;
      }
    }
    const address = CityStore.address(addressId);
    return address && address.status === "OCCUPIED" && !CityData.ACCOUNTS.some((a) => a.addressId === addressId) ? "OTHER" : null;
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
      return { ok: false, reason: "Enter the email for your City account.", field: "email" };
    }
    if (!password) {
      return { ok: false, reason: "Enter your password.", field: "password" };
    }
    const account = CityData.ACCOUNTS.find((a) => a.email === wanted);
    if (!account || account.password !== password) {
      return { ok: false, reason: "That email and password do not match a City account.", field: "password" };
    }
    const expires = this.now().getTime() + CityData.RULES.sessionHours * 3600 * 1000;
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
    return CityData.ACCOUNTS.find((a) => a.accountId === session.accountId) || null;
  }

  static maskAccount(accountId) {
    return `••${accountId.slice(-4)}`;
  }

  static maskEmail(email) {
    const [name, domain] = email.split("@");
    return `${name.slice(0, 1)}•••@${domain}`;
  }

  /**
   * The signed-in customer's account for the page and the City's own assistant, or null.
   */
  accountView() {
    const account = this.signedInAccount();
    if (!account) {
      return null;
    }
    const address = CityStore.address(this.currentAddressId(account));
    const transfer = this.transferOf(account.accountId);
    return {
      name: `${account.firstName} ${account.lastName.slice(0, 1)}.`,
      account: CityStore.maskAccount(account.accountId),
      email: CityStore.maskEmail(account.email),
      serviceAddress: `${address.line1}, ${address.city}`,
      services: CityData.SERVICES.map((s) => CityData.SERVICE_NAMES[s]),
      trashDay: address.pickupDay,
      recycling: `Every other ${address.pickupDay} (week ${address.recyclingWeek})`,
      balance: CityStore.money(account.balanceCents),
      pastDue: CityStore.money(account.pastDueCents),
      lastBill: CityStore.money(account.lastBillCents),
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
   * :param request: moveDate (YYYY-MM-DD) and addressId (the new home).
   * :return: {ok: true, quote} or {ok: false, reason, field}.
   */
  quoteTransfer({ moveDate, addressId }) {
    const account = this.signedInAccount();
    if (!account) {
      return { ok: false, reason: "Sign in to your City account first.", field: "signIn" };
    }
    const existing = this.transferOf(account.accountId);
    if (existing && existing.moveDate > this.today()) {
      return { ok: false, reason: `A move is already scheduled for ${CityStore.readableDate(existing.moveDate)} (confirmation ${existing.confirmation}). To change it, call customer service at ${CityData.CONTACT.phone}.`, field: "account" };
    }
    const dateProblem = this.dateProblem(moveDate);
    if (dateProblem) {
      return { ok: false, reason: dateProblem, field: "moveDate" };
    }
    const to = CityStore.address(addressId);
    if (!to) {
      return { ok: false, reason: "Choose the new home from the City's address list.", field: "addressId" };
    }
    const fromId = this.currentAddressId(account);
    if (to.addressId === fromId) {
      return { ok: false, reason: "That is the home you have City service at now. Choose the new home.", field: "addressId" };
    }
    if (to.status === "OUTSIDE") {
      return { ok: false, reason: `${to.line1}, ${to.city} is outside City limits. ${CityData.OUTSIDE_PROVIDERS[to.city] || "Another provider"} serves it, so the City cannot move your service there. Call customer service to stop City service instead.`, field: "addressId" };
    }
    if (this.occupantOf(to.addressId) !== null) {
      return { ok: false, reason: `A City account is still active at ${to.line1}. The current resident stops service before yours can start. Choose another home, or call customer service.`, field: "addressId" };
    }
    const from = CityStore.address(fromId);
    const rules = CityData.RULES;
    const depositCents = account.pastDueCents > 0 ? rules.depositCents : 0;
    return {
      ok: true,
      quote: {
        account: CityStore.maskAccount(account.accountId),
        moveDate: moveDate,
        moveDateText: CityStore.readableDate(moveDate),
        from: `${from.line1}, ${from.city}`,
        to: `${to.line1}, ${to.city}`,
        fromAddressId: from.addressId,
        toAddressId: to.addressId,
        services: CityData.SERVICES.map((s) => CityData.SERVICE_NAMES[s]),
        oldHome: `The City reads the water meter on ${CityStore.readableDate(moveDate)} for your final bill, sent within ${rules.finalBillDays} days. Leave the trash and recycling carts there.`,
        newHome: `Water on by ${CityStore.readableDate(moveDate)}. Carts are already there.`,
        trashDay: to.pickupDay,
        firstPickup: CityStore.readableDate(this.nextWeekday(moveDate, to.pickupDay)),
        recycling: `Every other ${to.pickupDay} (week ${to.recyclingWeek})`,
        transferFee: CityStore.money(rules.transferFeeCents),
        deposit: depositCents ? CityStore.money(depositCents) : "None",
        depositNote: depositCents ? "Required because the account has a past-due balance; added to the first bill at the new home." : "",
        payment: "Nothing to pay now: the fee is added to the first bill at the new home.",
      },
    };
  }

  nextWeekday(iso, dayName) {
    for (let i = 0; i < 7; i += 1) {
      const day = CityStore.addDays(iso, i);
      if (CityStore.weekday(day) === dayName) {
        return day;
      }
    }
    return iso;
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
      confirmation: `TR-${CityStore.code(`${account.accountId}|${quote.toAddressId}|${quote.moveDate}`)}`,
      moveDate: quote.moveDate,
      fromAddressId: quote.fromAddressId,
      toAddressId: quote.toAddressId,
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
    const to = CityStore.address(record.toAddressId);
    const from = CityStore.address(record.fromAddressId);
    return {
      confirmation: record.confirmation,
      moveDate: record.moveDate,
      moveDateText: CityStore.readableDate(record.moveDate),
      from: `${from.line1}, ${from.city}`,
      to: `${to.line1}, ${to.city}`,
      trashDay: to.pickupDay,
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
