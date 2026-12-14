// The sites whose assistants may call Desert Peak Gas's shared actions (bridge/), as exact
// origins. Never "*" for a write.
//
// Production lists only the live Southwest Valley Power site. The local dev server
// (scripts/dev.mjs) serves this file with the local SWVP origin added, so the repository
// never lists a localhost origin.
export const PARTNER_ORIGINS = Object.freeze([
  "https://southwest-valley-power.netlify.app",
]);
