// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { loadInAppAlerts, saveInAppAlert } from "./alert-storage";

describe("alert storage validation", () => {
  beforeEach(() => localStorage.clear());

  it("filters malformed and duplicate persisted alerts", () => {
    const valid = { id: "a", scenarioId: "scenario", snapshotId: "snapshot", symbol: "BTCUSDT", timeframe: "1H", confirmedAt: 10, direction: "BULLISH" as const, message: "Đã xác nhận" };
    localStorage.setItem("spidertrend-confirmed-alerts-v2", JSON.stringify([{ bad: true }, valid, valid]));
    expect(loadInAppAlerts()).toEqual([valid]);
  });

  it("rejects invalid runtime writes", () => expect(() => saveInAppAlert({ id: "", scenarioId: "s", snapshotId: "x", symbol: "BTC", timeframe: "1H", confirmedAt: 1, direction: "BULLISH", message: "x" })).toThrow("Invalid"));
});
