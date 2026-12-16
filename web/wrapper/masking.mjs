// SWVP API wrapper: turns system-of-record data into what the browser and the agent may see.
//
// Rules: no full account, meter or bank numbers; no email or phone; no internal ids or
// codes; names shortened to first name + last initial. Everything the page shows and
// the agent reads goes through here.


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
const PROGRAM_KEYS = { AUTOPAY: "autopay", PAPERLESS: "paperless", BUDGET_BILLING: "budgetBilling", OUTAGE_ALERTS: "outageAlerts", TIME_OF_DAY: "timeOfDay" };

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
    ratePlan: programs.timeOfDay ? `${account.rateName} (${account.rateCode}); Time-of-Day (TOD-1) starts with the next bill` : `${account.rateName} (${account.rateCode})`,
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
    dueDateExtension: extensionView(account.extension, account.extensionOffer),
    scheduledMove: account.serviceOrder ? { confirmation: account.serviceOrder.id, ...moveView(account.serviceOrder), changes: account.serviceOrder.changeNote } : null,
    moveDates: account.moveWindow ?? null,
    programs,
    budgetBilling: budgetBillingView(account.budgetBillingOffer),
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

/** A due date extension already made, or what one would allow now. */
export function extensionView(extension, offer) {
  if (extension) {
    return { status: "Extended", confirmation: extension.id, originalDueDate: extension.originalDueDate, newDueDate: extension.newDueDate, available: false, note: "One extension is allowed in 12 months." };
  }
  if (!offer?.eligible) return { available: false, note: offer?.reason ?? "Due date extensions are not available right now." };
  return {
    available: true,
    currentDueDate: offer.currentDueDate,
    latestNewDueDate: offer.latestDate,
    amountDue: money(offer.amountDueCents),
    note: `The current bill's due date can move up to ${offer.maxDays} days later, once in 12 months, with no late fee.`,
    dateChoices: (offer.dateChoices ?? [offer.latestDate]).map((date) => ({ date, label: dateChoiceLabel(date) })),
  };
}

/** "2027-01-05" → "Tue, Jan 5, 2027": the label for a date CIS offers. */
export function dateChoiceLabel(date) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** CIS's budget billing offer in customer words (CIS decides eligibility). */
export function budgetBillingView(offer) {
  if (!offer) return { eligible: false, note: "Budget billing is not available right now." };
  return { eligible: offer.eligible, note: offer.eligible ? offer.terms : offer.reason };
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

export const PROGRAM_NAMES = Object.freeze({ AUTOPAY: "AutoPay", PAPERLESS: "Paperless billing", BUDGET_BILLING: "Budget billing", OUTAGE_ALERTS: "Outage alerts", TIME_OF_DAY: "Time-of-Day rate" });

/** "2026-12-23" → "Wed, Dec 23, 2026" */
export function readableDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "priya.shah@example.com" → "p•••@example.com" */
export function maskEmail(email) {
  const [user, domain] = String(email).split("@");
  return `${user.charAt(0)}•••@${domain}`;
}

/** "AMI" → "Smart meter"; anything else → "Standard meter". */
export function meterName(type) {
  if (!type) return null;
  return type === "AMI" ? "Smart meter" : "Standard meter";
}

/** One side of a move (stop at the old address or start at the new one) in plain words. */
function visitView(v) {
  const verb = v.action === "STOP" ? "off" : "on";
  const when = readableDate(v.date);
  return {
    address: v.address,
    meter: meterName(v.meterType),
    date: v.date,
    how: v.method === "REMOTE"
      ? `Read and switched ${verb} remotely at ${v.window} on ${when}. No visit needed.`
      : `A technician reads the meter and turns service ${verb} between ${v.window} on ${when}. The meter must be reachable.`,
    remote: v.method === "REMOTE",
  };
}

/** A move (quote, receipt or scheduled order) without internal codes or contact details. */
export function moveView(d) {
  const fb = d.finalBill;
  return {
    type: d.type === "TRANSFER" ? "Transfer" : "Stop",
    moveDate: d.moveDate,
    ...(d.earliestAvailable ? { dateNote: "This is the earliest date a move can be scheduled." } : {}),
    stop: visitView(d.from),
    start: d.to ? visitView(d.to) : null,
    finalBill: {
      estimate: money(fb.totalEstimateCents),
      note: `About ${money(fb.usageEstimateCents)} for ${fb.usageDays} days of use since your last bill${fb.unpaidCents > 0 ? `, plus ${money(fb.unpaidCents)} not yet paid` : ""}. Estimated from ${fb.basedOn}.`,
      delivery: fb.deliveredBy === "EMAIL" ? `Emailed to ${maskEmail(fb.email)}` : `Mailed to ${fb.mailTo}`,
    },
    deposit: d.deposit ? { required: d.deposit.required, amount: money(d.deposit.amountCents), note: d.deposit.reason } : null,
    programs: {
      carryOver: d.programs.carryOver.map((p) => PROGRAM_NAMES[p] ?? p),
      notes: d.programs.notes,
    },
  };
}
