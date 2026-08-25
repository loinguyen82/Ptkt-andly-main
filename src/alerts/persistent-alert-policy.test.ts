import { describe, expect, it } from "vitest";
import {
  DEFAULT_PERSISTENT_ALERT_EXPIRY_DAYS,
  MAX_PERSISTENT_ALERT_EXPIRY_DAYS,
  PersistentAlertExpiryError,
  defaultPersistentAlertExpiry,
  normalizePersistentAlertExpiry,
  persistentAlertIsExpired,
} from "./persistent-alert-policy";

const DAY_MS = 24 * 60 * 60 * 1_000;
const NOW = Date.parse("2026-08-25T00:00:00.000Z");

describe("persistent alert expiry policy", () => {
  it("defaults to 30 calendar days and accepts the one-year boundary", () => {
    expect(DEFAULT_PERSISTENT_ALERT_EXPIRY_DAYS).toBe(30);
    expect(MAX_PERSISTENT_ALERT_EXPIRY_DAYS).toBe(365);
    expect(defaultPersistentAlertExpiry(NOW)).toBe("2026-09-24T00:00:00.000Z");
    expect(normalizePersistentAlertExpiry(new Date(NOW + 365 * DAY_MS).toISOString(), NOW))
      .toBe("2027-08-25T00:00:00.000Z");
  });

  it("rejects malformed, elapsed and over-one-year expirations", () => {
    expect(() => normalizePersistentAlertExpiry("not-a-date", NOW)).toThrow(PersistentAlertExpiryError);
    expect(() => normalizePersistentAlertExpiry(new Date(NOW).toISOString(), NOW)).toThrow(/INVALID_ALERT_EXPIRY/);
    expect(() => normalizePersistentAlertExpiry(new Date(NOW + 365 * DAY_MS + 1).toISOString(), NOW)).toThrow(/ALERT_EXPIRY_TOO_FAR/);
  });

  it("treats the expiry instant itself as expired", () => {
    const expiry = "2026-08-25T12:00:00.000Z";
    expect(persistentAlertIsExpired(expiry, Date.parse("2026-08-25T11:59:59.999Z"))).toBe(false);
    expect(persistentAlertIsExpired(expiry, Date.parse(expiry))).toBe(true);
  });
});
