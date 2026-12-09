// The mock systems' calendar. Southwest Valley Power is a fictional utility in the US
// Mountain time zone, so "today" (bill dates, due dates, move dates) is its local date,
// not the UTC date. Dates are kept as UTC-midnight timestamps of that local date.

export const UTILITY_TIME_ZONE = "America/Denver";

const format = new Intl.DateTimeFormat("en-CA", { timeZone: UTILITY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** UTC-midnight timestamp of the utility's local calendar date at `now`. */
export function utilityMidnight(now = new Date()) {
  return Date.parse(`${format.format(now)}T00:00:00Z`);
}
