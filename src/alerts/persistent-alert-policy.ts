export const DEFAULT_PERSISTENT_ALERT_EXPIRY_DAYS = 30;
export const MAX_PERSISTENT_ALERT_EXPIRY_DAYS = 365;

const DAY_MS = 24 * 60 * 60 * 1_000;

export class PersistentAlertExpiryError extends Error {
  constructor(readonly code: "INVALID_ALERT_EXPIRY" | "ALERT_EXPIRY_TOO_FAR") {
    super(code);
  }
}

export function defaultPersistentAlertExpiry(nowMs = Date.now()): string {
  return new Date(nowMs + DEFAULT_PERSISTENT_ALERT_EXPIRY_DAYS * DAY_MS).toISOString();
}

export function normalizePersistentAlertExpiry(value: unknown, nowMs = Date.now()): string {
  if (value === undefined) return defaultPersistentAlertExpiry(nowMs);
  if (typeof value !== "string" || !value.trim()) throw new PersistentAlertExpiryError("INVALID_ALERT_EXPIRY");
  const expiresAtMs = Date.parse(value);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
    throw new PersistentAlertExpiryError("INVALID_ALERT_EXPIRY");
  }
  if (expiresAtMs > nowMs + MAX_PERSISTENT_ALERT_EXPIRY_DAYS * DAY_MS) {
    throw new PersistentAlertExpiryError("ALERT_EXPIRY_TOO_FAR");
  }
  return new Date(expiresAtMs).toISOString();
}

export function persistentAlertIsExpired(expiresAt: string, nowMs = Date.now()): boolean {
  const expiresAtMs = Date.parse(expiresAt);
  return Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs;
}
