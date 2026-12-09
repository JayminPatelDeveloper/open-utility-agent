// Synthetic outages for the mock OMS (Outage Management System).
//
// Everything here is invented. Times are stored relative to "now", so the demo always
// has a live outage with a restoration time a couple of hours ahead, and a planned
// outage two days out.

/** Unplanned outages in progress, one per affected feeder. */
export const ACTIVE_OUTAGES = Object.freeze([
  {
    outageId: "OUT-2041",
    feederId: "F-21",
    area: "Copper Creek",
    cause: "Equipment failure at a substation transformer",
    customersAffected: 412,
    startedMinutesAgo: 95,
    restoreInMinutes: 140,
    crewStatus: "Crew on site",
  },
]);

/** Planned (maintenance) outages, in the utility's local time. */
export const PLANNED_OUTAGES = Object.freeze([
  {
    outageId: "PLN-3307",
    feederId: "F-07",
    area: "Sunvale, Mesa View Dr area",
    reason: "Equipment upgrade",
    customersAffected: 186,
    inDays: 2,
    startTime: "09:00",
    endTime: "11:00",
  },
]);
