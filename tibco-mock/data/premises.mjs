// Synthetic service-address directory for the mock GIS (Geographic Information System).
//
// Southwest Valley Power and every address, town and meter here are invented for the
// demo. status: ACTIVE = someone has service there now, VACANT = ready for a move-in,
// OUT_OF_AREA = a known address that another (fictional) utility serves.

export const PREMISES = Object.freeze([
  // Demo customers' homes (see customers.mjs).
  { premiseId: "P-1420", line1: "1420 Cedar Ln", city: "Sunvale", meterType: "AMI", status: "ACTIVE", feederId: "F-12" },
  { premiseId: "P-0088", line1: "88 Mesa View Dr", city: "Sunvale", meterType: "LEGACY_AMR", status: "ACTIVE", feederId: "F-07" },
  { premiseId: "P-0512", line1: "512 Juniper Ridge Rd", city: "Sunvale", meterType: "AMI", status: "ACTIVE", feederId: "F-03" },
  // Ready for a move-in.
  { premiseId: "P-2210", line1: "2210 Willow Bend Ct", city: "Sunvale", meterType: "AMI", status: "VACANT", feederId: "F-12" },
  { premiseId: "P-0640", line1: "640 Cottonwood Loop, Apt 4", city: "Sunvale", meterType: "AMI", status: "VACANT", feederId: "F-03" },
  { premiseId: "P-0731", line1: "731 Quail Run Ave", city: "Copper Creek", meterType: "LEGACY_AMR", status: "VACANT", feederId: "F-21" },
  { premiseId: "P-0315", line1: "315 Piñon Hollow Rd", city: "Copper Creek", meterType: "LEGACY_AMR", status: "VACANT", feederId: "F-21" },
  // Someone else's active service.
  { premiseId: "P-1105", line1: "1105 Sage Hill Dr", city: "Copper Creek", meterType: "AMI", status: "ACTIVE", feederId: "F-21" },
  // Outside the SWVP service area.
  { premiseId: "X-0018", line1: "18 Ridgeline Trl", city: "Alta Pines", meterType: null, status: "OUT_OF_AREA", feederId: null },
]);

export function findPremise(premiseId) {
  return PREMISES.find((p) => p.premiseId === premiseId) ?? null;
}
