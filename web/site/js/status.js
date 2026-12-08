// System check card: calls /api/health and shows each tier's state.

const LABELS = {
  up: "Up",
  down: "Down",
  not_configured: "Not configured",
  checking: "checking…",
};

function setTier(name, info) {
  const row = document.querySelector(`[data-tier="${name}"]`);
  const state = document.getElementById(`state-${name}`);
  if (!row || !state) return;
  const status = info?.status ?? "down";
  row.dataset.state = status;
  let text = LABELS[status] ?? status;
  if (status === "up" && typeof info.latencyMs === "number") text += ` · ${info.latencyMs} ms`;
  if (status !== "up" && status !== "checking" && info?.reason) text += ` (${info.reason})`;
  state.textContent = text;
}

/** Runs the check and updates the card. */
export async function checkSystem() {
  const detail = document.getElementById("status-detail");
  for (const name of ["web", "wrapper", "tibco"]) setTier(name, { status: "checking" });
  setTier("web", { status: "up" });
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    const health = await res.json();
    setTier("wrapper", health.tiers.wrapper);
    setTier("tibco", health.tiers.tibco);
    const systems = Object.entries(health.tiers.tibco.systems ?? {}).map(([sys, st]) => `${sys} ${st}`).join(" · ");
    if (detail) detail.textContent = systems ? `Back-office systems: ${systems}` : "";
  } catch {
    setTier("wrapper", { status: "down", reason: "no answer from /api/health" });
    setTier("tibco", { status: "down", reason: "not checked" });
    if (detail) detail.textContent = "";
  }
}
