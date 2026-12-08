// SWVP API wrapper: program eligibility rules, shared by the account summary and the
// bill explanation so the page and the assistant always give the same answer.

/**
 * Budget billing eligibility.
 * @param {boolean} enrolled Already on budget billing.
 * @param {number} pastDueCents Past-due balance in cents.
 * @returns {{eligible: boolean, note: string}}
 */
export function budgetBillingEligibility(enrolled, pastDueCents) {
  if (enrolled) return { eligible: false, note: "Already on budget billing." };
  if (pastDueCents > 0) {
    return { eligible: false, note: "Budget billing needs the past-due balance paid or on a payment arrangement first." };
  }
  return { eligible: true, note: "Budget billing evens out payments using the average of the last 12 bills; differences are settled once a year." };
}
