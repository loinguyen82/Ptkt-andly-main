import { describe, expect, it } from "vitest";
import { buildSnapshot } from "@/core/fingerprint";
import type { Candle } from "@/core/types";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { FourTabSnapshotRuntime } from "./four-tab-snapshot-runtime";
import { publishConfirmedCandleSnapshot } from "./mtf-snapshot-publisher";
import { SnapshotRegistry } from "./snapshot-registry";

const candle: Candle = { openTime: 1, closeTime: 2, open: 100, high: 101, low: 99, close: 100, volume: 1, closed: true };
const analysis = (snapshotId: string, asOfCloseTime: number): FourTabAnalysisSnapshot => ({
  snapshotId,
  symbol: "BTCUSDT",
  primaryTimeframe: "1H",
  asOfCloseTime,
  engineSnapshotIds: {},
  directionStructure: { label: "Chưa rõ", direction: "NEUTRAL", reason: "UNCLEAR" },
  priceMap: {},
  participationLiquidity: { label: "UNAVAILABLE", reason: "none", partial: true },
  decisionScenario: { state: "NO_TRADE", direction: "NEUTRAL", confidence: "Thấp" },
});

describe("completed snapshot runtime contracts", () => {
  it("never resolves a snapshot computed after the requested as-of time", () => {
    const registry = new SnapshotRegistry();
    const futureComputed = buildSnapshot({ engineId: "E", engineVersion: "1", candles: [candle], asOfCloseTime: 10, config: {}, payload: 1 });
    registry.publish(futureComputed, "BTC", "1H");
    expect(registry.getLatestConfirmedSnapshot("E", "BTC", "1H", 5)).toBeNull();
    expect(registry.getLatestConfirmedSnapshot("E", "BTC", "1H", 10)?.payload).toBe(1);
  });

  it("bounds retained snapshots per engine/symbol/timeframe series", () => {
    const registry = new SnapshotRegistry(2);
    for (let index = 1; index <= 3; index += 1) registry.publish(buildSnapshot({ engineId: "E", engineVersion: "1", candles: [{ ...candle, openTime: index * 10, closeTime: index * 10 + 1 }], asOfCloseTime: index * 10 + 1, config: {}, payload: index }), "BTC", "1H");
    expect(registry.getLatestConfirmedSnapshot<number>("E", "BTC", "1H", 11)).toBeNull();
    expect(registry.getLatestConfirmedSnapshot<number>("E", "BTC", "1H", 31)?.payload).toBe(3);
  });

  it("uses the most recently published correction at the same closed-bar cutoff", () => {
    const registry = new SnapshotRegistry();
    const original = buildSnapshot({
      engineId: "E",
      engineVersion: "1",
      candles: [candle],
      asOfCloseTime: 2,
      config: { revision: "original" },
      payload: "original",
    });
    const corrected = buildSnapshot({
      engineId: "E",
      engineVersion: "1",
      candles: [{ ...candle, high: 102, close: 101 }],
      asOfCloseTime: 2,
      config: { revision: "corrected" },
      payload: "corrected",
    });

    registry.publish(original, "BTC", "1H");
    registry.publish(corrected, "BTC", "1H");

    expect(registry.getLatestConfirmedSnapshot<string>("E", "BTC", "1H", 2)?.payload).toBe("corrected");
  });

  it("evicts the least-recently-used series while keeping newer series operational", () => {
    const registry = new SnapshotRegistry(2, 2);
    const publish = (symbol: string, payload: number) => registry.publish(buildSnapshot({
      engineId: "E",
      engineVersion: "1",
      candles: [{ ...candle, openTime: payload * 10, closeTime: payload * 10 + 1 }],
      asOfCloseTime: payload * 10 + 1,
      config: {},
      payload,
    }), symbol, "1H");

    publish("BTC", 1);
    publish("ETH", 2);
    expect(registry.getLatestConfirmedSnapshot<number>("E", "BTC", "1H", 100)?.payload).toBe(1);
    publish("SOL", 3);

    expect(registry.getLatestConfirmedSnapshot("E", "ETH", "1H", 100)).toBeNull();
    expect(registry.getLatestConfirmedSnapshot<number>("E", "BTC", "1H", 100)?.payload).toBe(1);
    expect(registry.getLatestConfirmedSnapshot<number>("E", "SOL", "1H", 100)?.payload).toBe(3);
  });

  it("validates the global series retention limit", () => {
    expect(() => new SnapshotRegistry(1, 0)).toThrow("series retention");
  });

  it("requires explicit closure provenance for official MTF snapshots", () => {
    const registry = new SnapshotRegistry();
    const snapshot = publishConfirmedCandleSnapshot(registry, "BTC", "1H", [
      { openTime: 1, closeTime: 9, open: 100, high: 101, low: 99, close: 100, volume: 1, isClosed: false },
      { openTime: 10, closeTime: 19, open: 100, high: 102, low: 99, close: 101, volume: 1 },
      { openTime: 20, closeTime: 2_000, open: 101, high: 1_000, low: 1, close: 999, volume: 1, isClosed: undefined },
    ], 20);
    expect(snapshot?.payload).toHaveLength(1);
    expect(snapshot?.sourceBarCutoffTime).toBe(19);

    const confirmed = publishConfirmedCandleSnapshot(registry, "BTC", "1H", [
      { openTime: 10, closeTime: 19, open: 100, high: 102, low: 99, close: 101, volume: 1, isClosed: true },
      { openTime: 20, closeTime: 2_000, open: 101, high: 1_000, low: 1, close: 999, volume: 1, isClosed: undefined },
    ], 1_000);
    expect(confirmed?.payload).toHaveLength(1);
    expect(confirmed?.sourceBarCutoffTime).toBe(19);
  });

  it("drops a stale asynchronous worker publication", async () => {
    const runtime = new FourTabSnapshotRuntime();
    let resolveOld!: (value: FourTabAnalysisSnapshot) => void;
    const old = runtime.analyzeAsync(() => new Promise((resolve) => { resolveOld = resolve; }));
    await expect(runtime.analyzeAsync(async () => analysis("fresh", 2))).resolves.toMatchObject({ snapshotId: "fresh" });
    resolveOld(analysis("old", 1));
    await expect(old).resolves.toMatchObject({ snapshotId: "fresh" });
    expect(runtime.current()?.snapshotId).toBe("fresh");
  });

  it("keeps the last valid snapshot and exposes validation failures", () => {
    const runtime = new FourTabSnapshotRuntime();
    runtime.analyze(() => analysis("valid", 1));
    expect(runtime.analyze(() => ({ ...analysis("", 2) }))).toMatchObject({ snapshotId: "valid" });
    expect(runtime.lastError()?.message).toContain("identity");
  });
});
