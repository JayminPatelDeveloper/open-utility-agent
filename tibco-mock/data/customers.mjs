// Synthetic customer records for the mock CIS (Customer Information System).
//
// Southwest Valley Power is a fictional utility. These people, addresses, account
// numbers, meters and bank numbers are invented for the demo and belong to no one.
// Dates are stored as offsets in days from "today", so the demo never goes stale.
// Bills and balances are computed in data/billing.mjs from usage, weather and the tariff.
// lastPayment is a fixed amount in cents, or "PREVIOUS_BILL" for the bill before the latest.

/**
 * Demo sign-ins. The page offers these through "Use a demo customer".
 * Real systems never store passwords like this; this is a mock identity store.
 */
export const DEMO_CREDENTIALS = {
  "maria.lopez": { password: "demo-maria", customerId: "C-100021" },
  "james.carter": { password: "demo-james", customerId: "C-100022" },
  "priya.shah": { password: "demo-priya", customerId: "C-100023" },
};

/**
 * Customer and account records as the CIS holds them, including details the wrapper
 * must never pass to the browser or the agent (full account and bank numbers, email,
 * phone, internal codes).
 */
export const CUSTOMERS = {
  "C-100021": {
    customerId: "C-100021",
    firstName: "Maria",
    lastName: "Lopez",
    email: "maria.lopez@example.com",
    phone: "555-0101",
    persona: "Smart meter · high winter bill",
    account: {
      accountNumber: "4421002177",
      status: "ACTIVE",
      rateCode: "RS-1",
      rateName: "Residential Service",
      premise: {
        premiseId: "P-1420",
        line1: "1420 Cedar Ln",
        city: "Sunvale",
        feederId: "F-12",
      },
      meter: { meterNumber: "SM-88213440", type: "AMI", communicating: true },
      billing: {
        lastBillIssuedDaysAgo: 6,
        unpaidPreviousBills: 0,
        lastPayment: "PREVIOUS_BILL",
        lastPaymentDaysAgo: 24,
      },
      collections: { disconnectNotice: false, disconnectInDays: null },
      programs: { AUTOPAY: false, PAPERLESS: false, BUDGET_BILLING: false, OUTAGE_ALERTS: true },
      bankOnFile: { routingNumber: "000000017", accountNumber: "7731004421", type: "CHECKING" },
    },
  },
  "C-100022": {
    customerId: "C-100022",
    firstName: "James",
    lastName: "Carter",
    email: "j.carter@example.com",
    phone: "555-0102",
    persona: "Legacy meter · past-due balance",
    account: {
      accountNumber: "4421002208",
      status: "ACTIVE",
      rateCode: "RS-1",
      rateName: "Residential Service",
      premise: {
        premiseId: "P-0088",
        line1: "88 Mesa View Dr",
        city: "Sunvale",
        feederId: "F-07",
      },
      meter: { meterNumber: "EM-10427731", type: "LEGACY_AMR", communicating: false },
      billing: {
        lastBillIssuedDaysAgo: 9,
        unpaidPreviousBills: 2,
        lastPayment: 9000,
        lastPaymentDaysAgo: 61,
      },
      collections: { disconnectNotice: true, disconnectInDays: 9 },
      programs: { AUTOPAY: false, PAPERLESS: false, BUDGET_BILLING: false, OUTAGE_ALERTS: false },
      bankOnFile: { routingNumber: "000000017", accountNumber: "5520007310", type: "CHECKING" },
    },
  },
  "C-100023": {
    customerId: "C-100023",
    firstName: "Priya",
    lastName: "Shah",
    email: "priya.shah@example.com",
    phone: "555-0103",
    persona: "Smart meter · moving soon",
    account: {
      accountNumber: "4421002315",
      status: "ACTIVE",
      rateCode: "RS-1",
      rateName: "Residential Service",
      premise: {
        premiseId: "P-0512",
        line1: "512 Juniper Ridge Rd",
        city: "Sunvale",
        feederId: "F-03",
      },
      meter: { meterNumber: "SM-88219962", type: "AMI", communicating: true },
      billing: {
        lastBillIssuedDaysAgo: 1,
        unpaidPreviousBills: 0,
        lastPayment: "PREVIOUS_BILL",
        lastPaymentDaysAgo: 30,
      },
      collections: { disconnectNotice: false, disconnectInDays: null },
      programs: { AUTOPAY: true, PAPERLESS: true, BUDGET_BILLING: false, OUTAGE_ALERTS: true },
      bankOnFile: { routingNumber: "000000017", accountNumber: "6610000952", type: "CHECKING" },
    },
  },
};

/** Finds a customer record by account number. */
export function findByAccount(accountNumber) {
  return Object.values(CUSTOMERS).find((c) => c.account.accountNumber === accountNumber) ?? null;
}
