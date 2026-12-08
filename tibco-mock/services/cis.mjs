// Mock CIS operations (Customer Information System), served through the mock ESB.
// Responses use the same envelope as a real ESB and carry the full system-of-record
// detail. Hiding what the browser must not see is the API wrapper's job, not this one's.

import { CUSTOMERS, DEMO_CREDENTIALS, findByAccount } from "../data/customers.mjs";
import { buildBills, TARIFF } from "../data/billing.mjs";
import { fail, ok } from "./envelope.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Today's date at midnight UTC as YYYY-MM-DD, plus an offset in days. */
function isoDate(offsetDays, now = new Date()) {
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(base + offsetDays * DAY_MS).toISOString().slice(0, 10);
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
 * GetAccountSummary: the full account record with dates resolved for today.
 * @param {string} accountNumber
 * @param {Date} [now]
 * @returns {object} ESB envelope, or status 2001 when the account does not exist.
 */
export function getAccountSummary(accountNumber, now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) {
    return fail("CIS", "GetAccountSummary", "2001", "Account not found.");
  }
  const { account } = customer;
  const b = billingTotals(customer, now);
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
      billing: b,
      collections: {
        disconnectNotice: account.collections.disconnectNotice,
        disconnectDate: account.collections.disconnectInDays == null ? null : isoDate(account.collections.disconnectInDays, now),
      },
      programs: { ...account.programs },
      bankOnFile: { ...account.bankOnFile },
    },
  });
}

/**
 * Balance, due date and last payment, derived from the computed bills so the summary
 * and the bill history always agree.
 */
function billingTotals(customer, now) {
  const info = customer.account.billing;
  const bills = buildBills(customer.account.accountNumber, info, now);
  const latest = bills[bills.length - 1];
  const previous = bills[bills.length - 2];
  const pastDueCents = bills.filter((x) => x.status === "PAST_DUE").reduce((sum, x) => sum + x.totalCents, 0);
  const lastPaymentCents = info.lastPayment === "PREVIOUS_BILL" ? previous.totalCents : info.lastPayment;
  return {
    currentBalanceCents: latest.totalCents + pastDueCents,
    pastDueCents,
    dueDate: latest.dueDate,
    lastBillDate: latest.issueDate,
    lastBillId: latest.billId,
    lastPaymentCents,
    lastPaymentDate: isoDate(-info.lastPaymentDaysAgo, now),
  };
}

/**
 * GetBillHistory: the last 13 bills, oldest first, with line items and degree days.
 * @param {string} accountNumber
 * @param {Date} [now]
 */
export function getBillHistory(accountNumber, now = new Date()) {
  const customer = findByAccount(accountNumber);
  if (!customer) {
    return fail("CIS", "GetBillHistory", "2001", "Account not found.");
  }
  const bills = buildBills(accountNumber, customer.account.billing, now);
  return ok("CIS", "GetBillHistory", {
    accountNumber,
    tariff: {
      code: TARIFF.code,
      name: TARIFF.name,
      winterBlocks: TARIFF.winterBlocks,
      summerBlocks: TARIFF.summerBlocks,
      summerMonths: TARIFF.summerMonths,
    },
    programs: { ...customer.account.programs },
    bills,
  });
}
