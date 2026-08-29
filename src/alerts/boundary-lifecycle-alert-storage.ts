import type { BoundaryLifecycleInAppAlert } from "./boundary-lifecycle-alert";

const KEY = "spidertrend-boundary-lifecycle-alerts-v1";
const MAX_ALERTS = 50;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function isBoundaryAlert(value: unknown): value is BoundaryLifecycleInAppAlert {
  if (!value || typeof value !== "object") return false;
  const alert = value as Partial<BoundaryLifecycleInAppAlert>;
  return alert.source === "BOUNDARY_LIFECYCLE"
    && typeof alert.id === "string" && Boolean(alert.id)
    && (alert.boundaryKey === "checkpoint" || alert.boundaryKey === "targetX" || alert.boundaryKey === "invalidation")
    && typeof alert.boundaryId === "string" && Boolean(alert.boundaryId)
    && typeof alert.snapshotId === "string" && Boolean(alert.snapshotId)
    && typeof alert.symbol === "string" && Boolean(alert.symbol)
    && typeof alert.timeframe === "string" && Boolean(alert.timeframe)
    && typeof alert.confirmedAt === "number" && Number.isFinite(alert.confirmedAt) && alert.confirmedAt > 0
    && (alert.direction === "BULLISH" || alert.direction === "BEARISH")
    && (alert.state === "APPROACHING" || alert.state === "TOUCHED" || alert.state === "REJECTED" || alert.state === "BROKEN" || alert.state === "INVALIDATED")
    && typeof alert.reason === "string" && Boolean(alert.reason)
    && typeof alert.message === "string" && Boolean(alert.message);
}

export function loadBoundaryLifecycleAlerts(storage?: StorageLike): readonly BoundaryLifecycleInAppAlert[] {
  const target = resolveStorage(storage);
  if (!target) return [];
  try {
    const value: unknown = JSON.parse(target.getItem(KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value
      .filter(isBoundaryAlert)
      .filter((alert) => !seen.has(alert.id) && Boolean(seen.add(alert.id)))
      .slice(0, MAX_ALERTS);
  } catch {
    return [];
  }
}

export function saveBoundaryLifecycleAlerts(
  alerts: readonly BoundaryLifecycleInAppAlert[],
  storage?: StorageLike,
): readonly BoundaryLifecycleInAppAlert[] {
  if (alerts.some((alert) => !isBoundaryAlert(alert))) throw new Error("Invalid boundary lifecycle alert");
  const target = resolveStorage(storage);
  const existing = loadBoundaryLifecycleAlerts(storage);
  const seen = new Set<string>();
  const next = [...alerts, ...existing]
    .filter((alert) => !seen.has(alert.id) && Boolean(seen.add(alert.id)))
    .slice(0, MAX_ALERTS);
  try { target?.setItem(KEY, JSON.stringify(next)); } catch { /* Best-effort browser persistence. */ }
  return next;
}
