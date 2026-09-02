import { describe, expect, it } from "vitest";
import { SPIDERTREND_CANONICAL_V2 } from "./profile";
import { trendlineV2SnapshotId } from "./snapshot-identity";
import type { Candle } from "./types";

const candles: readonly Candle[] = [
  { time: 1, open: 100, high: 102, low: 99, close: 101, volume: 10 },
  { time: 2, open: 101, high: 103, low: 100, close: 102, volume: 11 },
  { time: 3, open: 102, high: 104, low: 101, close: 103, volume: 12 },
];

const truthWindow = { startIndex: 0, endIndex: 2, mode: "LOCKED" as const, snapshotId: "truth" };

describe("Trendline V2 snapshot identity", () => {
  it("is deterministic for the same effective input and profile", () => {
    const input = { symbol: "BTCUSDT", timeframe: "1H", tickSize: 0.1, candles, profile: SPIDERTREND_CANONICAL_V2, truthWindow };
    expect(trendlineV2SnapshotId(input)).toBe(trendlineV2SnapshotId(input));
  });

  it("changes when effective engine configuration changes without changing profile id", () => {
    const enhanced = {
      ...SPIDERTREND_CANONICAL_V2,
      reaction: { ...SPIDERTREND_CANONICAL_V2.reaction, hlLength: 5 },
    };
    const original = {
      ...SPIDERTREND_CANONICAL_V2,
      reaction: { ...SPIDERTREND_CANONICAL_V2.reaction, hlLength: 13 },
    };

    expect(enhanced.id).toBe(original.id);
    expect(trendlineV2SnapshotId({ symbol: "BTCUSDT", timeframe: "1H", tickSize: 0.1, candles, profile: enhanced, truthWindow }))
      .not.toBe(trendlineV2SnapshotId({ symbol: "BTCUSDT", timeframe: "1H", tickSize: 0.1, candles, profile: original, truthWindow }));
  });
});
