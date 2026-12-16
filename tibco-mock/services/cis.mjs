// Mock CIS operations (Customer Information System), served through the mock ESB.
// Responses use the same envelope as a real ESB and carry the full system-of-record
// detail. Hiding what the browser must not see is the API wrapper's job, not this one's.
//
// Demo sandbox: the mock keeps no storage. Each visitor's changes (payments, program
// changes) arrive with every call as a ledger the wrapper keeps in the visitor's signed
// session. The mock applies the ledger on top of the base records, so balances, bill
// statuses, collections and programs always reflect that visitor's own actions.

import { createHash } from "node:crypto";
import { CUSTOMERS, DEMO_CREDENTIALS, findByAccount } from "../data/customers.mjs";
import { buildBills, TARIFF } from "../data/billing.mjs";
import { savingsAnalysis, TOD_TARIFF } from "../data/usage.mjs";
import { findPremise } from "../data/premises.mjs";
import { utilityMidnight } from "../data/clock.mjs";
import { fail, ok } from "./envelope.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_PAYMENT_CENTS = 100;

// TIME_OF_DAY is the opt-in Time-of-Day rate (TOD-1): it needs a smart meter and starts
// with the next bill.
export const PROGRAMS = Object.freeze(["AUTOPAY", "PAPERLESS", "BUDGET_BILLING", "OUTAGE_ALERTS", "TIME_OF_DAY"]);

/**
 * Due date extension policy (fictional). A customer whose current bill is not yet past due
 * can move its due date up to maxDays later, once in 12 months, with no late fee. A
 * customer with a past-due balance gets a payment arrangement instead, and an account on an
 * active arrangement gets no extension: the two are not stacked.
 */
export const EXTENSION_RULES = Object.freeze({
  maxDays: 10,
  perTwelveMonths: 1,
  choiceDays: Object.freeze([3, 5, 7]), // new due dates offered, plus the latest allowed
});

/**
 * Budget billing policy (fictional). The monthly amount is the average of the last 12 bills,
 * rounded up to whole dollars; differences are settled once a year. Not with a past-due
 * balance, unless it is on a payment arrangement.
 */
export const BUDGET_RULES = Object.freeze({
  averageOfBills: 12,
  terms: "Budget billing evens out payments using the average of the last 12 bills; differences are settled once a year.",
});

/**
 * Time-of-Day recommendation policy (fictional). The rate needs a smart meter. The site
 * recommends it only when the customer's own usage, with the shifting tips, saves at least
 * this much a year: below that, the rate is offered but not recommended.
 */
export const TIME_OF_DAY_RULES = Object.freeze({
  minYearlySavingCents: 2400,
});

/**
 * Payment arrangement policy (fictional). A customer with a past-due balance pays a down
 * payment today and the rest in equal installments added to the next bills. While the
 * arrangement is kept, the past-due balance is no longer past due and a pending
 * disconnection is cancelled.
 */
/**
 * Move (service order) policy (fictional). A smart meter is read and switched remotely at
 * 12:01 am on any day; a standard (legacy) meter needs a technician on a business day.
 */
export const MOVE_RULES = Object.freeze({
  types: Object.freeze(["TRANSFER", "STOP"]),
  minDaysAhead: 1,
  maxDaysAhead: 60,
  depositMonths: 2,               // deposit = this many months of the average bill
  remoteTime: "12:01 am",
  fieldWindow: "8 am and 5 pm",
  // A scheduled move is changed or cancelled only by customer care, not online, so no
  // move dates are offered once one is scheduled.
  changeNote: "A scheduled move cannot be changed or cancelled online. Customer care can change it.",
});

export const ARRANGEMENT_RULES = Object.freeze({
  months: Object.freeze([2, 3, 4, 6]),
  downPaymentShare: 0.2,          // of the past-due balance, rounded up to whole dollars
  minPastDueCents: 2500,          // smaller balances are simply paid
  billingCycleDays: 30,
});

/** Today's date at midnight UTC as YYYY-MM-DD, plus an offset in days. */
function isoDate(offsetDays, now = new Date()) {
  const base = utilityMidnight(now);
  return new Date(base + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

/** A stable confirmation number from an idempotency key, such as PMT-482913. */
function confirmationId(prefix, key) {
  const n = parseInt(createHash("sha256").update(key).digest("hex").slice(0, 8), 16) % 1000000;
  return `${prefix}-${String(n).padStart(6, "0")}`;
}

/**
 * AuthenticateCustomer: checks demo credentials.
 * @param {{username?: string, password?: string}} input
 * @returns {object} ESB envelope with customerId and accountNumber, or status 4011.
 */
export function authenticateCustomer(input) {
  const username = String(input?.username ?? "").trim().toLowerCase();
  const password = String(input?.password ?? "");
  const entry = DEMO_CREDENTIALS[username];
  if (!entry || entry.password !== password) {
    return fail("CIS", "AuthenticateCustomer", "4011", "Invalid username or password.");
  }
  const customer = CUSTOMERS[entry.customerId];
  return ok("CIS", "AuthenticateCustomer", {
    customerId: customer.customerId,
    accountNumber: customer.account.accountNumber,
  });
}

/**
 * The account's current state: base records with the visitor's ledger applied.
 * Payments pay the oldest unpaid bills first.
 */
export function accountState(customer, ledger = [], now = new Date()) {
  const info = customer.account.billing;
  const bills = buildBills(customer.account.accountNumber, info, now).map((b) => ({ ...b, amountDueCents: b.status === "PAID" ? 0 : b.totalCents }));
  // Money received: payments plus arrangement down payments, oldest bills first.
  const received = ledger
    .filter((e) => e.t === "PAY" || (e.t === "ARR" && e.dp > 0))
    .map((e) => ({ cents: e.t === "PAY" ? e.c : e.dp, date: e.d }));
  let credit = received.reduce((s, e) => s + e.cents, 0);
  for (const bill of bills) {
    if (bill.amountDueCents === 0 || credit <= 0) continue;
    const applied = Math.min(credit, bill.amountDueCents);
    bill.amountDueCents -= applied;
    credit -= applied;
    if (bill.amountDueCents === 0) bill.status = "PAID";
  }

  // An arrangement moves whatever is still past due onto the installment plan.
  const arrEntry = ledger.find((e) => e.t === "ARR");
  let arrangement = null;
  if (arrEntry) {
    for (const bill of bills) if (bill.status === "PAST_DUE") bill.status = "ARRANGED";
    const remainingCents = bills.filter((b) => b.status === "ARRANGED").reduce((s, b) => s + b.amountDueCents, 0);
    arrangement = {
      id: arrEntry.id,
      startDate: arrEntry.d,
      months: arrEntry.n,
      downPaymentCents: arrEntry.dp,
      arrangedCents: arrEntry.a,
      remainingCents,
      installments: installmentSchedule(arrEntry.a, arrEntry.n, bills[bills.length - 1].dueDate),
      status: remainingCents > 0 ? "ACTIVE" : "PAID_OFF",
    };
  }

  const latest = bills[bills.length - 1];
  const previous = bills[bills.length - 2];
  // A due date extension moves the latest bill's due date.
  const extEntry = ledger.find((e) => e.t === "EXT");
  const extension = extEntry ? { id: extEntry.id, originalDueDate: latest.dueDate, newDueDate: extEntry.nd, date: extEntry.d } : null;
  if (extension) latest.dueDate = extension.newDueDate;
  const pastDueCents = bills.filter((b) => b.status === "PAST_DUE").reduce((s, b) => s + b.amountDueCents, 0);
  const currentBalanceCents = bills.reduce((s, b) => s + b.amountDueCents, 0);

  const lastReceived = received[received.length - 1];
  const programs = { ...customer.account.programs };
  for (const e of ledger) if (e.t === "PRG" && PROGRAMS.includes(e.p)) programs[e.p] = Boolean(e.e);

  const baseNotice = customer.account.collections.disconnectNotice;
  return {
    bills,
    billing: {
      currentBalanceCents,
      pastDueCents,
      dueDate: latest.dueDate,
      lastBillDate: latest.issueDate,
      lastBillId: latest.billId,
      lastPaymentCents: lastReceived ? lastReceived.cents : info.lastPayment === "PREVIOUS_BILL" ? previous.totalCents : info.lastPayment,
      lastPaymentDate: lastReceived ? lastReceived.date : isoDate(-info.lastPaymentDaysAgo, now),
    },
    collections: {
      disconnectNotice: baseNotice && pastDueCents > 0,
      disconnectDate: baseNotice && pastDueCents > 0 && customer.account.collections.disconnectInDays != null
        ? isoDate(customer.account.collections.disconnectInDays, now)
        : null,
      noticeCleared: baseNotice && pastDueCents === 0,
    },
    arrangement,
    extension,
    programs,
  };
}

/** Equal installments, one per bill after the current one; the last takes the rounding. */
function installmentSchedule(arrangedCents, months, currentDueDate) {
  const base = Math.floor(arrangedCents / months);
  const start = Date.parse(`${currentDueDate}T00:00:00Z`);
  return Array.from({ length: months }, (_, i) => ({
    billDueDate: new Date(start + (i + 1) * ARRANGEMENT_RULES.billingCycleDays * DAY_MS).toISOString().slice(0, 10),
    amountCents: i === months - 1 ? arrangedCents - base * (months - 1) : base,
  }));
}

/**
 * What a payment arrangement would look like now: eligibility, the down payment and an
 * installment amount for each allowed length. The account summary carries this, so the
 * page and the assistant show the same choices the post would accept.
 */
export function arrangementOffer(state) {
  const pastDue = state.billing.pastDueCents;
  const none = (reason, code) => ({ eligible: false, code, reason, options: [] });
  if (state.arrangement?.status === "ACTIVE") {
    return none("The account already has an active payment arrangement.", "3301");
  }
  if (pastDue <= 0) return none("There is no past-due balance to arrange.", "3300");
  if (pastDue < ARRANGEMENT_RULES.minPastDueCents) {
    return none(`Past-due balances under $${(ARRANGEMENT_RULES.minPastDueCents / 100).toFixed(2)} are paid in full rather than arranged.`, "3303");
  }
  const downPaymentCents = Math.min(pastDue, Math.ceil((pastDue * ARRANGEMENT_RULES.downPaymentShare) / 100) * 100);
  const arrangedCents = pastDue - downPaymentCents;
  return {
    eligible: true,
    pastDueCents: pastDue,
    downPaymentCents,
    arrangedCents,
    options: ARRANGEMENT_RULES.months.map((months) => ({
      months,
      installmentCents: Math.floor(arrangedCents / months),
      lastInstallmentCents: arrangedCents - Math.floor(arrangedCents / months) * (months - 1),
    })),
  };
}

/** Budget billing: the average of the last 12 bills, rounded up to whole dollars. */
export function budgetAmountCents(bills) {
  const last12 = bills.slice(-BUDGET_RULES.averageOfBills);
  return Math.ceil(last12.reduce((s, b) => s + b.totalCents, 0) / last12.length / 100) * 100;
}

/**
 * Whether budget billing can start now, with its monthly amount. The account summary and the
 * bill history carry it, and the program check uses it, so there is one rule.
 */
export function budgetBillingOffer(state) {
  const monthlyAmountCents = budgetAmountCents(state.bills);
  if (state.programs.BUDGET_BILLING) {
    return { eligible: false, code: "3201", reason: "Already on budget billing.", monthlyAmountCents };
  }
  if (state.billing.pastDueCents > 0) {
    return { eligible: false, code: "3202", reason: "Budget billing needs the past-due balance paid or on a payment arrangement first.", monthlyAmountCents };
  }
  return { eligible: true, terms: BUDGET_RULES.terms, monthlyAmountCents };
}

/**
 * What a due date extension would allow now, or why not. The account summary carries
 * this, so the page and the assistant offer only what the post would accept.
 */
export function extensionOffer(state, now = new Date()) {
  const none = (reason, code) => ({ eligible: false, code, reason });
  const latest = state.bills[state.bills.length - 1];
  if (state.extension) return none(`The due date was already extended to ${state.extension.newDueDate}. One extension is allowed in 12 months.`, "3602");
  if (state.arrangement?.status === "ACTIVE") {
    return none("The account has an active payment arrangement, which covers the past-due balance. The current bill is still due on its due date, and an extension cannot be added to an arrangement.", "3604");
  }
  if (state.billing.pastDueCents > 0) {
    return none("Extensions are for a bill that is not yet past due. A payment arrangement spreads a past-due balance over a few months instead.", "3601");
  }
  if (latest.amountDueCents <= 0) return none("The current bill is already paid, so there is no due date to extend.", "3600");
  const due = Date.parse(`${latest.dueDate}T00:00:00Z`);
  const today = utilityMidnight(now);
  if (due < today) return none("The current bill's due date has passed. Pay it now, or ask for a payment arrangement.", "3601");
  const latestDate = new Date(due + EXTENSION_RULES.maxDays * DAY_MS).toISOString().slice(0, 10);
  const choices = EXTENSION_RULES.choiceDays.map((n) => new Date(due + n * DAY_MS).toISOString().slice(0, 10)).filter((d) => d < latestDate);
  return {
    eligible: true,
    currentDueDate: latest.dueDate,
    amountDueCents: latest.amountDueCents,
    latestDate,
    maxDays: EXTENSION_RULES.maxDays,
    dateChoices: [...new Set([...choices, latestDate])],
  };
}

/** Checks an extension request. Returns { refusal } or the quote. */
function checkExtension(customer, input, ledger, now) {
  const state = accountState(customer, ledger, now);
  const offer = extensionOffer(state, now);
  if (!offer.eligible) return { refusal: [offer.code, offer.reason] };
  const newDueDate = String(input?.newDueDate ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDueDate) || newDueDate <= offer.currentDueDate || newDueDate > offer.latestDate) {
    return { refusal: ["3603", `Choose a new due date after ${offer.currentDueDate} and no later than ${offer.latestDate}.`] };
  }
  return {
    quote: {
      currentDueDate: offer.currentDueDate,
      newDueDate,
      amountDueCents: offer.amountDueCents,
      lateFee: "None, if the bill is paid by the new due date.",
      autopay: Boolean(state.programs.AUTOPAY),
      terms: "One extension is allowed in 12 months. If the bill is not paid by the new due date, the usual late fee and collection steps apply.",
      meterType: customer.account.meter.type,
    },
  };
}

/** QuoteDueDateExtension: what an extension would do, with no side effects. */
export function quoteExtension(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "QuoteDueDateExtension", "2001", "Account not found.");
  const check = checkExtension(customer, input, ledger, now);
  if (check.refusal) return fail("CIS", "QuoteDueDateExtension", ...check.refusal);
  return ok("CIS", "QuoteDueDateExtension", check.quote);
}

/** PostDueDateExtension: extends the due date, once per idempotency key. */
export function postExtension(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "PostDueDateExtension", "2001", "Account not found.");
  const key = String(input?.idempotencyKey ?? "");
  if (key.length < 8) return fail("CIS", "PostDueDateExtension", "3100", "An idempotency key is required.");
  const existing = ledger.find((e) => e.t === "EXT" && e.k === key);
  if (existing) return ok("CIS", "PostDueDateExtension", { duplicate: true, entry: existing, confirmation: existing.id });
  const check = checkExtension(customer, input, ledger, now);
  if (check.refusal) return fail("CIS", "PostDueDateExtension", ...check.refusal);
  const entry = { t: "EXT", id: confirmationId("EXT", key), nd: check.quote.newDueDate, d: isoDate(0, now), k: key };
  return ok("CIS", "PostDueDateExtension", { duplicate: false, entry, confirmation: entry.id, ...check.quote });
}

/** Whether the Time-of-Day rate can start, and whether this customer's usage makes it worth it. */
export function timeOfDayOffer(analysis) {
  const yearlySavingCents = analysis.year.rs1Cents - analysis.year.todShiftedCents;
  const canSwitch = analysis.smartMeter && !analysis.onTimeOfDay;
  return {
    canSwitch,
    recommended: canSwitch && yearlySavingCents >= TIME_OF_DAY_RULES.minYearlySavingCents,
    yearlySavingCents,
    minYearlySavingCents: TIME_OF_DAY_RULES.minYearlySavingCents,
  };
}

/**
 * GetSavingsAnalysis (MDMS usage insights): the Time-of-Day rate compared with the
 * current rate over the last 12 bills, and the latest bill by appliance.
 */
export function getSavingsAnalysis(accountNumber, now = new Date(), ledger = []) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("MDMS", "GetSavingsAnalysis", "2001", "Account not found.");
  const state = accountState(customer, ledger, now);
  const analysis = savingsAnalysis(accountNumber, state.bills, { meterType: customer.account.meter.type, onTimeOfDay: state.programs.TIME_OF_DAY });
  if (!analysis) return fail("MDMS", "GetSavingsAnalysis", "2002", "No usage profile for this account.");
  return ok("MDMS", "GetSavingsAnalysis", { ...analysis, timeOfDayOffer: timeOfDayOffer(analysis) });
}

/**
 * GetAccountSummary: the full account record with the ledger applied.
 */
export function getAccountSummary(accountNumber, now = new Date(), ledger = []) {
  const customer = findByAccount(accountNumber);
  if (!customer) {
    return fail("CIS", "GetAccountSummary", "2001", "Account not found.");
  }
  const { account } = customer;
  const state = accountState(customer, ledger, now);
  const order = serviceOrder(customer, state, ledger, now);
  return ok("CIS", "GetAccountSummary", {
    customer: {
      customerId: customer.customerId,
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email,
      phone: customer.phone,
    },
    account: {
      accountNumber: account.accountNumber,
      status: account.status,
      rateCode: account.rateCode,
      rateName: account.rateName,
      premise: account.premise,
      meter: account.meter,
      billing: state.billing,
      collections: {
        disconnectNotice: state.collections.disconnectNotice,
        disconnectDate: state.collections.disconnectDate,
      },
      arrangement: state.arrangement,
      arrangementOffer: arrangementOffer(state),
      extension: state.extension,
      extensionOffer: extensionOffer(state, now),
      budgetBillingOffer: budgetBillingOffer(state),
      serviceOrder: order,
      // Dates for a new move: none while one is scheduled.
      moveWindow: order ? null : { earliest: isoDate(MOVE_RULES.minDaysAhead, now), latest: isoDate(MOVE_RULES.maxDaysAhead, now) },
      programs: state.programs,
      bankOnFile: { ...account.bankOnFile },
    },
  });
}

/**
 * GetBillHistory: the last 13 bills, oldest first, with line items, degree days and
 * statuses after the visitor's payments.
 */
export function getBillHistory(accountNumber, now = new Date(), ledger = []) {
  const customer = findByAccount(accountNumber);
  if (!customer) {
    return fail("CIS", "GetBillHistory", "2001", "Account not found.");
  }
  const state = accountState(customer, ledger, now);
  return ok("CIS", "GetBillHistory", {
    accountNumber,
    tariff: {
      code: TARIFF.code,
      name: TARIFF.name,
      winterBlocks: TARIFF.winterBlocks,
      summerBlocks: TARIFF.summerBlocks,
      summerMonths: TARIFF.summerMonths,
    },
    programs: state.programs,
    pastDueCents: state.billing.pastDueCents,
    arrangement: state.arrangement,
    budgetBillingOffer: budgetBillingOffer(state),
    bills: state.bills,
  });
}

/** Checks a payment request against the current state. Returns { refusal } or the quote. */
function checkPayment(customer, amountCents, ledger, now) {
  const state = accountState(customer, ledger, now);
  const balance = state.billing.currentBalanceCents;
  if (balance <= 0) return { refusal: ["3101", "There is nothing to pay: the balance is $0.00."] };
  if (!Number.isInteger(amountCents) || amountCents < MIN_PAYMENT_CENTS) {
    return { refusal: ["3102", "The smallest payment is $1.00."] };
  }
  if (amountCents > balance) {
    return { refusal: ["3103", `The payment is more than the balance of $${(balance / 100).toFixed(2)}.`] };
  }
  const after = accountState(customer, [...ledger, { t: "PAY", c: amountCents }], now);
  return {
    quote: {
      amountCents,
      postDate: isoDate(0, now),
      balanceBeforeCents: balance,
      balanceAfterCents: after.billing.currentBalanceCents,
      pastDueBeforeCents: state.billing.pastDueCents,
      pastDueAfterCents: after.billing.pastDueCents,
      clearsDisconnectNotice: state.collections.disconnectNotice && !after.collections.disconnectNotice,
      meterType: customer.account.meter.type,
      bankOnFile: { ...customer.account.bankOnFile },
    },
  };
}

/** QuotePayment: what a payment would do, with no side effects. */
export function quotePayment(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "QuotePayment", "2001", "Account not found.");
  const check = checkPayment(customer, input?.amountCents, ledger, now);
  if (check.refusal) return fail("CIS", "QuotePayment", ...check.refusal);
  return ok("CIS", "QuotePayment", check.quote);
}

/**
 * PostPayment: posts a payment. The same idempotency key never posts twice: a repeat
 * returns the original entry with duplicate true.
 */
export function postPayment(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "PostPayment", "2001", "Account not found.");
  const key = String(input?.idempotencyKey ?? "");
  if (key.length < 8) return fail("CIS", "PostPayment", "3100", "An idempotency key is required.");
  const existing = ledger.find((e) => e.t === "PAY" && e.k === key);
  if (existing) return ok("CIS", "PostPayment", { duplicate: true, entry: existing, confirmation: existing.id });
  const check = checkPayment(customer, input?.amountCents, ledger, now);
  if (check.refusal) return fail("CIS", "PostPayment", ...check.refusal);
  const entry = { t: "PAY", id: confirmationId("PMT", key), c: input.amountCents, d: isoDate(0, now), k: key };
  return ok("CIS", "PostPayment", { duplicate: false, entry, confirmation: entry.id, ...check.quote });
}

/** Checks a program change. Returns { refusal } or the quote with its terms. */
function checkProgram(customer, input, ledger, now) {
  const program = String(input?.program ?? "");
  const enroll = input?.enroll;
  if (!PROGRAMS.includes(program) || typeof enroll !== "boolean") {
    return { refusal: ["3200", "Unknown program or missing enroll flag."] };
  }
  const state = accountState(customer, ledger, now);
  if (Boolean(state.programs[program]) === enroll) {
    return { refusal: ["3201", `The account is already ${enroll ? "enrolled in" : "not enrolled in"} this program.`] };
  }
  const terms = {};
  if (program === "BUDGET_BILLING" && enroll) {
    const offer = budgetBillingOffer(state);
    if (!offer.eligible) return { refusal: [offer.code, offer.reason] };
    terms.monthlyAmountCents = offer.monthlyAmountCents;
    terms.settleUp = "The difference between the budget amount and actual bills is settled once a year.";
    terms.startsWith = "the next bill";
  }
  if (program === "BUDGET_BILLING" && !enroll) {
    terms.settleUp = "Any difference between budget payments and actual bills is added to or credited on the next bill.";
  }
  if (program === "AUTOPAY" && enroll) {
    terms.drafts = "the full amount due on each due date";
    terms.firstDraftDate = state.billing.currentBalanceCents > 0 ? state.bills[state.bills.length - 1].dueDate : null;
    terms.bankOnFile = { ...customer.account.bankOnFile };
  }
  if (program === "PAPERLESS" && enroll) {
    terms.email = customer.email;
    terms.paperBillsStop = "with the next bill";
  }
  if (program === "TIME_OF_DAY" && enroll) {
    if (customer.account.meter.type !== "AMI") {
      return { refusal: ["3203", "The Time-of-Day rate needs a smart meter, which records when power is used. Customer care can schedule a free smart meter upgrade."] };
    }
    terms.rate = `${TOD_TARIFF.name} (${TOD_TARIFF.code})`;
    terms.startsWith = "the next bill";
    terms.periods = Object.values(TOD_TARIFF.periods).map((p) => ({ label: p.label, hours: p.hours, winterCents: p.winterCents, summerCents: p.summerCents }));
    terms.switchBack = TOD_TARIFF.switchBack;
  }
  if (program === "TIME_OF_DAY" && !enroll) {
    terms.rate = `${TARIFF.name} (${TARIFF.code})`;
    terms.startsWith = "the next bill";
  }
  if (program === "OUTAGE_ALERTS" && enroll) {
    terms.phone = customer.phone;
    terms.channel = "text message";
  }
  // A rate change starts with the next billing period (the next meter read), not today.
  const latest = state.bills[state.bills.length - 1];
  const nextRead = new Date(Date.parse(`${latest.periodEnd}T00:00:00Z`) + ARRANGEMENT_RULES.billingCycleDays * DAY_MS).toISOString().slice(0, 10);
  const effectiveDate = program === "TIME_OF_DAY" ? nextRead : isoDate(0, now);
  if (program === "TIME_OF_DAY") terms.startsWith = `the billing period that starts ${nextRead}`;
  return { quote: { program, enroll, effectiveDate, terms, meterType: customer.account.meter.type } };
}

/** QuoteProgramChange: what a program change would do, with no side effects. */
export function quoteProgramChange(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "QuoteProgramChange", "2001", "Account not found.");
  const check = checkProgram(customer, input, ledger, now);
  if (check.refusal) return fail("CIS", "QuoteProgramChange", ...check.refusal);
  return ok("CIS", "QuoteProgramChange", check.quote);
}

/** PostProgramChange: enrolls or unenrolls, once per idempotency key. */
export function postProgramChange(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "PostProgramChange", "2001", "Account not found.");
  const key = String(input?.idempotencyKey ?? "");
  if (key.length < 8) return fail("CIS", "PostProgramChange", "3100", "An idempotency key is required.");
  const existing = ledger.find((e) => e.t === "PRG" && e.k === key);
  if (existing) return ok("CIS", "PostProgramChange", { duplicate: true, entry: existing, confirmation: existing.id });
  const check = checkProgram(customer, input, ledger, now);
  if (check.refusal) return fail("CIS", "PostProgramChange", ...check.refusal);
  const entry = { t: "PRG", id: confirmationId("PRG", key), p: check.quote.program, e: check.quote.enroll, d: isoDate(0, now), k: key };
  return ok("CIS", "PostProgramChange", { duplicate: false, entry, confirmation: entry.id, ...check.quote });
}

/** Checks an arrangement request. Returns { refusal } or the quote with its schedule. */
function checkArrangement(customer, input, ledger, now) {
  const state = accountState(customer, ledger, now);
  const offer = arrangementOffer(state);
  if (!offer.eligible) return { refusal: [offer.code, offer.reason] };
  const months = input?.months;
  if (!ARRANGEMENT_RULES.months.includes(months)) {
    return { refusal: ["3302", `Choose ${ARRANGEMENT_RULES.months.join(", ").replace(/, (\d+)$/, " or $1")} months.`] };
  }
  const latest = state.bills[state.bills.length - 1];
  return {
    quote: {
      months,
      pastDueCents: offer.pastDueCents,
      downPaymentCents: offer.downPaymentCents,
      downPaymentDate: isoDate(0, now),
      arrangedCents: offer.arrangedCents,
      installments: installmentSchedule(offer.arrangedCents, months, latest.dueDate),
      currentBill: { amountCents: latest.amountDueCents, dueDate: latest.dueDate },
      balanceAfterCents: state.billing.currentBalanceCents - offer.downPaymentCents,
      clearsDisconnectNotice: state.collections.disconnectNotice,
      keepTerms: "Pay each bill, including its installment, by its due date. A missed installment ends the arrangement and the remaining balance becomes past due.",
      meterType: customer.account.meter.type,
      bankOnFile: { ...customer.account.bankOnFile },
    },
  };
}

/** QuotePaymentArrangement: what an arrangement would do, with no side effects. */
export function quoteArrangement(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "QuotePaymentArrangement", "2001", "Account not found.");
  const check = checkArrangement(customer, input, ledger, now);
  if (check.refusal) return fail("CIS", "QuotePaymentArrangement", ...check.refusal);
  return ok("CIS", "QuotePaymentArrangement", check.quote);
}

/**
 * CreatePaymentArrangement: takes the down payment and sets up the installments, once
 * per idempotency key.
 */
export function postArrangement(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "CreatePaymentArrangement", "2001", "Account not found.");
  const key = String(input?.idempotencyKey ?? "");
  if (key.length < 8) return fail("CIS", "CreatePaymentArrangement", "3100", "An idempotency key is required.");
  const existing = ledger.find((e) => e.t === "ARR" && e.k === key);
  if (existing) return ok("CIS", "CreatePaymentArrangement", { duplicate: true, entry: existing, confirmation: existing.id });
  const check = checkArrangement(customer, input, ledger, now);
  if (check.refusal) return fail("CIS", "CreatePaymentArrangement", ...check.refusal);
  const q = check.quote;
  const entry = { t: "ARR", id: confirmationId("ARR", key), n: q.months, dp: q.downPaymentCents, a: q.arrangedCents, d: isoDate(0, now), k: key };
  return ok("CIS", "CreatePaymentArrangement", { duplicate: false, entry, confirmation: entry.id, ...q });
}

// ---------------------------------------------------------------------------
// Moves: transfer service to a new address, or stop service (service orders).

function utcDay(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(iso)) ? Date.parse(`${iso}T00:00:00Z`) : NaN;
}

/** The date itself on a weekday, otherwise the following Monday. */
function nextBusinessDay(iso) {
  let t = utcDay(iso);
  while ([0, 6].includes(new Date(t).getUTCDay())) t += DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

/** How the meter at one address is read or switched for a move. */
function meterVisit(premise, action, moveDate) {
  const smart = premise.meterType === "AMI";
  return {
    premiseId: premise.premiseId,
    address: `${premise.line1}, ${premise.city}`,
    meterType: premise.meterType,
    action,                                   // STOP or START
    method: smart ? "REMOTE" : "FIELD",
    date: smart ? moveDate : nextBusinessDay(moveDate),
    window: smart ? MOVE_RULES.remoteTime : MOVE_RULES.fieldWindow,
    accessNeeded: !smart,
  };
}

/** Everything a move would involve; shared by the quote, the post and the account summary. */
function moveDetails(customer, state, type, moveDate, premise) {
  const account = customer.account;
  const current = findPremise(account.premise.premiseId) ?? { ...account.premise, meterType: account.meter.type };
  const from = meterVisit({ ...current, meterType: account.meter.type }, "STOP", moveDate);
  const to = type === "TRANSFER" ? meterVisit(premise, "START", moveDate) : null;

  // Final bill estimate: recent daily cost × days from the end of the last bill to the read.
  const latest = state.bills[state.bills.length - 1];
  const dailyCents = latest.totalCents / latest.days;
  const usageDays = Math.max(0, Math.round((utcDay(from.date) - utcDay(latest.periodEnd)) / DAY_MS));
  const usageEstimateCents = Math.round(dailyCents * usageDays);
  const unpaidCents = state.billing.currentBalanceCents;

  // Deposit for the new address: waived for customers in good standing.
  const recent = state.bills.slice(-12);
  const averageCents = recent.reduce((s, b) => s + b.totalCents, 0) / recent.length;
  const goodStanding = state.billing.pastDueCents === 0 && !account.collections.disconnectNotice;
  const deposit = type !== "TRANSFER"
    ? null
    : goodStanding
      ? { required: false, amountCents: 0, reason: "Waived: your account is in good standing." }
      : {
          required: true,
          amountCents: Math.ceil((averageCents * MOVE_RULES.depositMonths) / 100) * 100,
          reason: "Required because of a past-due balance or a disconnection notice in the last 12 months. It is added to your first bill at the new address and returned after 12 months of on-time payments.",
        };

  const enrolled = PROGRAMS.filter((p) => state.programs[p]);
  const programs = type === "TRANSFER"
    ? {
        carryOver: enrolled.filter((p) => p !== "BUDGET_BILLING"),
        notes: enrolled.includes("BUDGET_BILLING") ? ["Budget billing is recalculated for the new address."] : [],
      }
    : {
        carryOver: [],
        notes: [
          ...(state.programs.AUTOPAY ? ["AutoPay pays the final bill, then ends."] : []),
          "All programs end with the final bill.",
        ],
      };

  return {
    type,
    moveDate,
    from,
    to,
    finalBill: {
      usageDays,
      usageEstimateCents,
      unpaidCents,
      totalEstimateCents: usageEstimateCents + unpaidCents,
      basedOn: "recent daily use; the actual amount comes from the meter read",
      deliveredBy: state.programs.PAPERLESS ? "EMAIL" : "MAIL",
      email: customer.email,
      mailTo: type === "TRANSFER" ? to.address : "the service address (the post office forwards it)",
    },
    deposit,
    programs,
  };
}

/** Checks a move request. Returns { refusal } or { details, premise }. */
function checkMove(customer, input, ledger, now) {
  const state = accountState(customer, ledger, now);
  if (ledger.some((e) => e.t === "SVC")) {
    return { refusal: ["3404", `There is already a move scheduled on this account. ${MOVE_RULES.changeNote}`] };
  }
  const type = String(input?.type ?? "").toUpperCase();
  if (!MOVE_RULES.types.includes(type)) {
    return { refusal: ["3400", "Choose whether you are moving within our service area or stopping service."] };
  }
  const date = String(input?.moveDate ?? "");
  const day = utcDay(date);
  const earliest = utcDay(isoDate(MOVE_RULES.minDaysAhead, now));
  const latest = utcDay(isoDate(MOVE_RULES.maxDaysAhead, now));
  if (Number.isNaN(day) || day < earliest || day > latest) {
    return { refusal: ["3401", `Choose a move date from ${isoDate(MOVE_RULES.minDaysAhead, now)} to ${isoDate(MOVE_RULES.maxDaysAhead, now)}.`] };
  }
  let premise = null;
  if (type === "TRANSFER") {
    premise = findPremise(String(input?.newPremiseId ?? ""));
    if (!premise) return { refusal: ["3402", "Choose the new address from the address search."] };
    if (premise.premiseId === customer.account.premise.premiseId) {
      return { refusal: ["3403", "That is your current address. Choose the address you are moving to."] };
    }
    if (premise.status === "OUT_OF_AREA") {
      return { refusal: ["3402", `${premise.line1}, ${premise.city} is outside the Southwest Valley Power service area. Stop service here and contact the utility that serves the new address.`] };
    }
    if (premise.status !== "VACANT") {
      return { refusal: ["3402", `Service at ${premise.line1}, ${premise.city} is active under another customer. A move-in there needs their stop date first; contact us.`] };
    }
  }
  // Whether this is the first date a move can be scheduled, so the customer is told so.
  return { details: { ...moveDetails(customer, state, type, date, premise), earliestAvailable: day === earliest }, premise };
}

/** QuoteServiceOrder: what a move would involve, with no side effects. */
export function quoteMove(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "QuoteServiceOrder", "2001", "Account not found.");
  const check = checkMove(customer, input, ledger, now);
  if (check.refusal) return fail("CIS", "QuoteServiceOrder", ...check.refusal);
  return ok("CIS", "QuoteServiceOrder", check.details);
}

/** CreateServiceOrder: schedules the move, once per idempotency key. */
export function postMove(accountNumber, input, ledger = [], now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) return fail("CIS", "CreateServiceOrder", "2001", "Account not found.");
  const key = String(input?.idempotencyKey ?? "");
  if (key.length < 8) return fail("CIS", "CreateServiceOrder", "3100", "An idempotency key is required.");
  const existing = ledger.find((e) => e.t === "SVC" && e.k === key);
  if (existing) return ok("CIS", "CreateServiceOrder", { duplicate: true, entry: existing, confirmation: existing.id });
  const check = checkMove(customer, input, ledger, now);
  if (check.refusal) return fail("CIS", "CreateServiceOrder", ...check.refusal);
  const d = check.details;
  const entry = { t: "SVC", id: confirmationId("SO", key), o: d.type, p: check.premise?.premiseId ?? null, m: d.moveDate, d: isoDate(0, now), k: key };
  return ok("CIS", "CreateServiceOrder", { duplicate: false, entry, confirmation: entry.id, ...d });
}

/** The scheduled move on the account, if any, for the account summary. */
function serviceOrder(customer, state, ledger) {
  const e = ledger.find((x) => x.t === "SVC");
  if (!e) return null;
  const premise = e.p ? findPremise(e.p) : null;
  return { id: e.id, status: "SCHEDULED", createdDate: e.d, changeableOnline: false, changeNote: MOVE_RULES.changeNote, ...moveDetails(customer, state, e.o, e.m, premise) };
}
