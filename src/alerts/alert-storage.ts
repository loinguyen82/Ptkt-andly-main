import type { InAppAlert } from "./confirmed-alert";

const KEY = "spidertrend-confirmed-alerts-v2";
const MAX_ALERTS = 50;

function isInAppAlert(value: unknown): value is InAppAlert {
  if (!value || typeof value !== "object") return false;
  const alert = value as Partial<InAppAlert>;
  return typeof alert.id === "string" && alert.id.length > 0
    && typeof alert.scenarioId === "string" && alert.scenarioId.length > 0
    && typeof alert.snapshotId === "string" && alert.snapshotId.length > 0
    && typeof alert.symbol === "string" && alert.symbol.length > 0
    && typeof alert.timeframe === "string" && alert.timeframe.length > 0
    && Number.isFinite(alert.confirmedAt) && (alert.confirmedAt ?? 0) > 0
    && (alert.direction === "BULLISH" || alert.direction === "BEARISH")
    && typeof alert.message === "string" && alert.message.length > 0;
}

export function loadInAppAlerts(): readonly InAppAlert[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value.filter(isInAppAlert).filter((alert) => !seen.has(alert.id) && Boolean(seen.add(alert.id))).slice(0, MAX_ALERTS);
  } catch { return []; }
}
export function saveInAppAlert(alert: InAppAlert): readonly InAppAlert[] {
  if (!isInAppAlert(alert)) throw new Error("Invalid in-app alert");
  const next = [alert, ...loadInAppAlerts().filter((item) => item.id !== alert.id)].slice(0, MAX_ALERTS);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Keep returning the usable in-memory list. */ }
  return next;
}
