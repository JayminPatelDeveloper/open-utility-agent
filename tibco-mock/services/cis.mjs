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
import { fail, ok } from "./envelope.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_PAYMENT_CENTS = 100;

export const PROGRAMS = Object.freeze(["AUTOPAY", "PAPERLESS", "BUDGET_BILLING", "OUTAGE_ALERTS"]);

/** Today's date at midnight UTC as YYYY-MM-DD, plus an offset in days. */
function isoDate(offsetDays, now = new Date()) {
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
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
  const payments = ledger.filter((e) => e.t === "PAY");
  let credit = payments.reduce((s, e) => s + e.c, 0);
  for (const bill of bills) {
    if (bill.amountDueCents === 0 || credit <= 0) continue;
    const applied = Math.min(credit, bill.amountDueCents);
    bill.amountDueCents -= applied;
    credit -= applied;
    if (bill.amountDueCents === 0) bill.status = "PAID";
  }
  const latest = bills[bills.length - 1];
  const previous = bills[bills.length - 2];
  const pastDueCents = bills.filter((b) => b.status === "PAST_DUE").reduce((s, b) => s + b.amountDueCents, 0);
  const currentBalanceCents = bills.reduce((s, b) => s + b.amountDueCents, 0);

  const lastLedgerPayment = payments[payments.length - 1];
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
      lastPaymentCents: lastLedgerPayment ? lastLedgerPayment.c : info.lastPayment === "PREVIOUS_BILL" ? previous.totalCents : info.lastPayment,
      lastPaymentDate: lastLedgerPayment ? lastLedgerPayment.d : isoDate(-info.lastPaymentDaysAgo, now),
    },
    collections: {
      disconnectNotice: baseNotice && pastDueCents > 0,
      disconnectDate: baseNotice && pastDueCents > 0 && customer.account.collections.disconnectInDays != null
        ? isoDate(customer.account.collections.disconnectInDays, now)
        : null,
      noticeClearedByPayment: baseNotice && pastDueCents === 0,
    },
    programs,
  };
}

/** Budget billing: the average of the last 12 bills, rounded up to whole dollars. */
export function budgetAmountCents(bills) {
  const last12 = bills.slice(-12);
  return Math.ceil(last12.reduce((s, b) => s + b.totalCents, 0) / last12.length / 100) * 100;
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
    if (state.billing.pastDueCents > 0) {
      return { refusal: ["3202", "Budget billing needs the past-due balance paid or on a payment arrangement first."] };
    }
    terms.monthlyAmountCents = budgetAmountCents(state.bills);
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
  if (program === "OUTAGE_ALERTS" && enroll) {
    terms.phone = customer.phone;
    terms.channel = "text message";
  }
  return { quote: { program, enroll, effectiveDate: isoDate(0, now), terms, meterType: customer.account.meter.type } };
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
