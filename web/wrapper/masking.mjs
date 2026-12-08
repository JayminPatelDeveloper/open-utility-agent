// SWVP API wrapper: turns system-of-record data into what the browser and the agent may see.
//
// Rules: no full account, meter or bank numbers; no email or phone; no internal ids or
// codes; names shortened to first name + last initial. Everything the page shows and
// the agent reads goes through here.

import { budgetBillingEligibility } from "./programs.mjs";

/** "4421002177" → "••2177" */
export function maskTail(value, keep = 4) {
  const text = String(value ?? "");
  return text.length <= keep ? "••" + text : "••" + text.slice(-keep);
}

/** 18942 → "$189.42" */
export function money(cents) {
  const n = Number(cents ?? 0) / 100;
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

const METER_LABELS = { AMI: "Smart meter", LEGACY_AMR: "Standard meter (read on site)" };
const PROGRAM_KEYS = { AUTOPAY: "autopay", PAPERLESS: "paperless", BUDGET_BILLING: "budgetBilling", OUTAGE_ALERTS: "outageAlerts" };

/**
 * Builds the customer-facing account summary from a CIS GetAccountSummary body.
 * @param {object} body CIS response body.
 * @returns {object} Safe summary for the page and the agent.
 */
export function toAccountSummary(body) {
  const { customer, account } = body;
  const b = account.billing;
  const programs = {};
  for (const [cisKey, key] of Object.entries(PROGRAM_KEYS)) programs[key] = Boolean(account.programs?.[cisKey]);
  return {
    name: `${customer.firstName} ${customer.lastName.charAt(0)}.`,
    firstName: customer.firstName,
    account: maskTail(account.accountNumber),
    serviceAddress: `${account.premise.line1}, ${account.premise.city}`,
    meterType: METER_LABELS[account.meter.type] ?? "Meter",
    smartMeter: account.meter.type === "AMI",
    ratePlan: `${account.rateName} (${account.rateCode})`,
    balance: money(b.currentBalanceCents),
    balanceCents: b.currentBalanceCents,
    pastDue: money(b.pastDueCents),
    pastDueCents: b.pastDueCents,
    dueDate: b.dueDate,
    lastBillDate: b.lastBillDate,
    lastPayment: { amount: money(b.lastPaymentCents), date: b.lastPaymentDate },
    disconnectNotice: account.collections.disconnectNotice
      ? { scheduledDate: account.collections.disconnectDate }
      : null,
    paymentArrangement: arrangementView(account.arrangement),
    arrangementOptions: arrangementOfferView(account.arrangementOffer),
    programs,
    budgetBilling: (({ eligible, note }) => ({ eligible, note }))(budgetBillingEligibility(programs.budgetBilling, b.pastDueCents)),
    paymentMethod: `Bank account ${maskTail(account.bankOnFile.accountNumber)}`,
  };
}

/** "2027-01-19" → "Jan 19, 2027" */
function shortDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** The customer's payment arrangement, if any, in customer terms. */
export function arrangementView(a) {
  if (!a) return null;
  return {
    status: a.status === "ACTIVE" ? "Active" : "Paid off",
    confirmation: a.id,
    startDate: a.startDate,
    months: a.months,
    downPayment: money(a.downPaymentCents),
    arranged: money(a.arrangedCents),
    remaining: money(a.remainingCents),
    remainingCents: a.remainingCents,
    installments: a.installments.map((i) => ({ addedToBillDue: shortDate(i.billDueDate), amount: money(i.amountCents) })),
  };
}

/** What a new arrangement would look like now, or why one is not available. */
export function arrangementOfferView(o) {
  if (!o) return { available: false, note: "Payment arrangements are not available right now." };
  if (!o.eligible) return { available: false, note: o.reason };
  return {
    available: true,
    note: "Pay a down payment today and the rest in equal installments added to your next bills. A scheduled disconnection is cancelled while the arrangement is kept.",
    pastDue: money(o.pastDueCents),
    downPayment: money(o.downPaymentCents),
    arranged: money(o.arrangedCents),
    choices: o.options.map((x) => ({
      months: x.months,
      perMonth: money(x.installmentCents),
      ...(x.lastInstallmentCents !== x.installmentCents ? { lastMonth: money(x.lastInstallmentCents) } : {}),
    })),
  };
}
