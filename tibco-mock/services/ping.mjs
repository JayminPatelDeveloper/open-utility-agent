// ESB health check: reports each mock back-office system as up.
// Later pieces add the real mock operations (CIS, OMS, MDMS, GIS) next to this file.

import { ok } from "./envelope.mjs";

/**
 * @returns {object} ESB envelope listing the mock systems.
 */
export function ping() {
  return ok("ESB", "Ping", {
    systems: {
      CIS: "UP",   // Customer Information System: accounts, bills, payments, orders
      OMS: "UP",   // Outage Management System: feeders, incidents, trouble reports
      MDMS: "UP",  // Meter Data Management: meter ping, usage history
      GIS: "UP",   // Geographic Information System: assets (Part 2)
    },
    note: "Mock TIBCO layer for Southwest Valley Power, a fictional utility. All data is synthetic.",
  });
}
