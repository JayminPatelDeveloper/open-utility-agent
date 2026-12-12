// Synthetic data for the City of Sunvale Utilities demo site.
//
// The City of Sunvale and every person, address, account number, fee and schedule here
// are invented for the Open Agentic Web Challenge demo. A real city would keep this in
// its own billing system and check passwords on its own server.

/**
 * The fixed data the City site starts from. Changes a visitor makes (a service transfer)
 * are kept in the browser's storage for this site only (see city-store.js).
 */
export class CityData {
  /**
   * Fees and rules, in cents and days.
   */
  static RULES = Object.freeze({
    transferFeeCents: 1500,
    depositCents: 7500,
    minDaysAhead: 1,
    maxDaysAhead: 60,
    finalBillDays: 10,
    sessionHours: 8,
  });

  /**
   * The services every residential account has. Water and sewer are billed together;
   * trash and recycling come with them inside City limits.
   */
  static SERVICES = Object.freeze(["water", "sewer", "trash", "recycling"]);

  static SERVICE_NAMES = Object.freeze({
    water: "Water",
    sewer: "Sewer",
    trash: "Trash pickup",
    recycling: "Recycling pickup",
  });

  /**
   * Service addresses the City knows. status: OCCUPIED (an active City account),
   * VACANT (no City account, ready for a new one) or OUTSIDE (not in City limits).
   * pickupDay is the weekly trash day; recycling is every other week on the same day.
   */
  static ADDRESSES = Object.freeze([
    { addressId: "A-1420", line1: "1420 Cedar Ln", city: "Sunvale", status: "OCCUPIED", pickupDay: "Monday", recyclingWeek: "A" },
    { addressId: "A-0088", line1: "88 Mesa View Dr", city: "Sunvale", status: "OCCUPIED", pickupDay: "Thursday", recyclingWeek: "B" },
    { addressId: "A-0512", line1: "512 Juniper Ridge Rd", city: "Sunvale", status: "OCCUPIED", pickupDay: "Wednesday", recyclingWeek: "A" },
    { addressId: "A-0077", line1: "77 Arroyo Seco Way", city: "Sunvale", status: "OCCUPIED", pickupDay: "Wednesday", recyclingWeek: "B" },
    { addressId: "A-2210", line1: "2210 Willow Bend Ct", city: "Sunvale", status: "VACANT", pickupDay: "Tuesday", recyclingWeek: "B" },
    { addressId: "A-0640", line1: "640 Cottonwood Loop, Apt 4", city: "Sunvale", status: "VACANT", pickupDay: "Friday", recyclingWeek: "A" },
    { addressId: "A-0731", line1: "731 Quail Run Ave", city: "Copper Creek", status: "OUTSIDE", pickupDay: null, recyclingWeek: null },
    { addressId: "A-0315", line1: "315 Piñon Hollow Rd", city: "Copper Creek", status: "OUTSIDE", pickupDay: null, recyclingWeek: null },
    { addressId: "A-1105", line1: "1105 Sage Hill Dr", city: "Copper Creek", status: "OUTSIDE", pickupDay: null, recyclingWeek: null },
    { addressId: "A-0018", line1: "18 Ridgeline Trl", city: "Alta Pines", status: "OUTSIDE", pickupDay: null, recyclingWeek: null },
  ]);

  /**
   * Who serves addresses outside City limits (fictional).
   */
  static OUTSIDE_PROVIDERS = Object.freeze({
    "Copper Creek": "Copper Creek Water District",
    "Alta Pines": "Alta Pines Mutual Water Company",
  });

  /**
   * City utility accounts. Sign-in is by email. Passwords are demo values, published in
   * the page's demo sign-in list, and differ from any other site's.
   */
  static ACCOUNTS = Object.freeze([
    {
      accountId: "SV-30418",
      firstName: "Priya",
      lastName: "Shah",
      email: "priya.shah@example.com",
      password: "sunvale-priya",
      addressId: "A-0512",
      balanceCents: 0,
      pastDueCents: 0,
      lastBillCents: 8640,
      autopay: true,
      paperless: true,
    },
    {
      accountId: "SV-30122",
      firstName: "James",
      lastName: "Carter",
      email: "james.carter@example.com",
      password: "sunvale-james",
      addressId: "A-0088",
      balanceCents: 6410,
      pastDueCents: 6410,
      lastBillCents: 6410,
      autopay: false,
      paperless: false,
    },
    {
      accountId: "SV-30907",
      firstName: "Maria",
      lastName: "Lopez",
      email: "maria.lopez@example.com",
      password: "sunvale-maria",
      addressId: "A-1420",
      balanceCents: 7275,
      pastDueCents: 0,
      lastBillCents: 7275,
      autopay: false,
      paperless: true,
    },
  ]);

  /**
   * Public contact details (fictional; 555 numbers are reserved for fiction).
   */
  static CONTACT = Object.freeze({
    phone: "(555) 010-4400",
    hours: "Monday to Friday, 8 am to 5 pm",
    afterHoursWaterEmergency: "(555) 010-4499",
  });
}
