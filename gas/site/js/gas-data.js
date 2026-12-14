// Synthetic data for the Desert Peak Gas demo site.
//
// Desert Peak Gas and every person, address, account number, fee and schedule here are
// invented for the Open Agentic Web Challenge demo. A real gas company would keep this in
// its own customer system and check passwords on its own server.

/**
 * The fixed data the gas site starts from. Changes a visitor makes (a service transfer)
 * are kept in the browser's storage for this site only (see gas-store.js).
 */
export class GasData {
  /**
   * Fees and rules, in cents and days.
   */
  static RULES = Object.freeze({
    connectionFeeCents: 3500,
    depositCents: 10000,
    minDaysAhead: 1,
    maxDaysAhead: 60,
    finalBillDays: 14,
    sessionHours: 8,
  });

  /**
   * Turn-on appointment windows at the new home. A technician turns the gas on, checks
   * for leaks and lights the pilot lights, so an adult must be home.
   */
  static APPOINTMENTS = Object.freeze({
    AM: "8 am to 12 pm",
    PM: "12 pm to 4 pm",
  });

  /**
   * Service addresses the gas company knows. status: OCCUPIED (an active gas account),
   * VACANT (gas off, ready for a new account) or OUTSIDE (no gas main there).
   */
  static ADDRESSES = Object.freeze([
    { addressId: "G-1420", line1: "1420 Cedar Ln", city: "Sunvale", status: "OCCUPIED" },
    { addressId: "G-0088", line1: "88 Mesa View Dr", city: "Sunvale", status: "OCCUPIED" },
    { addressId: "G-0512", line1: "512 Juniper Ridge Rd", city: "Sunvale", status: "OCCUPIED" },
    { addressId: "G-0077", line1: "77 Arroyo Seco Way", city: "Sunvale", status: "OCCUPIED" },
    { addressId: "G-2210", line1: "2210 Willow Bend Ct", city: "Sunvale", status: "VACANT" },
    { addressId: "G-0640", line1: "640 Cottonwood Loop, Apt 4", city: "Sunvale", status: "VACANT" },
    { addressId: "G-0731", line1: "731 Quail Run Ave", city: "Copper Creek", status: "VACANT" },
    { addressId: "G-0315", line1: "315 Piñon Hollow Rd", city: "Copper Creek", status: "OCCUPIED" },
    { addressId: "G-1105", line1: "1105 Sage Hill Dr", city: "Copper Creek", status: "VACANT" },
    { addressId: "G-0018", line1: "18 Ridgeline Trl", city: "Alta Pines", status: "OUTSIDE" },
  ]);

  /**
   * Areas without a gas main (fictional).
   */
  static OUTSIDE_NOTE = Object.freeze({
    "Alta Pines": "Alta Pines has no natural gas main. Homes there use propane from a private supplier.",
  });

  /**
   * Gas accounts. Sign-in is by email. Passwords are demo values, published in the page's
   * demo sign-in list, and differ from any other site's.
   */
  static ACCOUNTS = Object.freeze([
    {
      accountId: "DP-51204",
      firstName: "Priya",
      lastName: "Shah",
      email: "priya.shah@example.com",
      password: "desertpeak-priya",
      addressId: "G-0512",
      balanceCents: 0,
      pastDueCents: 0,
      lastBillCents: 4210,
      autopay: true,
      paperless: true,
    },
    {
      accountId: "DP-50871",
      firstName: "James",
      lastName: "Carter",
      email: "james.carter@example.com",
      password: "desertpeak-james",
      addressId: "G-0088",
      balanceCents: 4880,
      pastDueCents: 4880,
      lastBillCents: 4880,
      autopay: false,
      paperless: false,
    },
    {
      accountId: "DP-51960",
      firstName: "Maria",
      lastName: "Lopez",
      email: "maria.lopez@example.com",
      password: "desertpeak-maria",
      addressId: "G-1420",
      balanceCents: 3965,
      pastDueCents: 0,
      lastBillCents: 3965,
      autopay: false,
      paperless: true,
    },
  ]);

  /**
   * Public contact details (fictional; 555 numbers are reserved for fiction).
   */
  static CONTACT = Object.freeze({
    phone: "(555) 010-6200",
    hours: "Monday to Friday, 7 am to 6 pm",
    gasLeak: "If you smell gas, leave right away, then call (555) 010-6299 from outside, any time.",
  });
}
