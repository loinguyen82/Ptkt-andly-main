import { describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { enrichWorkspaceWithBoundaryLifecycles } from "./boundary-lifecycle-context";
import type { SidekickWorkspaceContext } from "./workspace-context";

const snapshot = {
  snapshotId: "snapshot-1",
  symbol: "BTCUSDT",
  primaryTimeframe: "15M",
  asOfCloseTime: 120_000,
  priceMap: {
    checkpoint: { id: "checkpoint-1", zone: { low: 100, high: 101 } },
    targetX: { id: "target-x-1", zone: { low: 110, high: 111 } },
    invalidation: { id: "invalidation-1", zone: { low: 95, high: 96 } },
  },
  decisionScenario: {
    state: "WATCH",
    direction: "BULLISH",
    confidence: "Trung bình",
    createdAtCloseTime: 60_000,
  },
} as unknown as FourTabAnalysisSnapshot;

const first = {
  openTime: 1,
  closeTime: 60_000,
  open: 102,
  high: 102.2,
  low: 101.8,
  close: 102,
  volume: 10,
  closed: true,
};
const second = {
  openTime: 60_001,
  closeTime: 120_000,
  open: 101.1,
  high: 102,
  low: 100.4,
  close: 101.2,
  volume: 12,
  closed: true,
};
const forming = {
  openTime: 120_001,
  closeTime: 180_000,
  open: 101.2,
  high: 105,
  low: 94,
  close: 95,
  volume: 99,
  closed: false,
};

function workspace(candles = [first, second]): SidekickWorkspaceContext {
  return {
    version: 1,
    contextId: "BTCUSDT:15M:120000",
    market: {
      symbol: "BTCUSDT",
      timeframe: "15M",
      currentPrice: 101.2,
      asOfCloseTime: 120_000,
    },
    candles: { primary: { timeframe: "15M", candles } },
    engine: {
      direction: "BULLISH",
      priceMap: {
        checkpoint: { zone: { low: 100, high: 101 } },
        targetX: { zone: { low: 110, high: 111 } },
        invalidation: { zone: { low: 95, high: 96 } },
      },
    },
  };
}

describe("Sidekick boundary lifecycle grounding", () => {
  it("attaches the shared closed-candle lifecycle when history covers route creation", () => {
    const result = enrichWorkspaceWithBoundaryLifecycles(workspace(), snapshot);

    expect(result.engine?.priceMap?.checkpoint?.lifecycle).toMatchObject({
      boundaryId: "four-tab:BTCUSDT:15M:checkpoint:checkpoint-1",
      state: "REJECTED",
      reason: "REJECTION_CONFIRMED",
      candleCloseTime: 120_000,
      transition: true,
      touchedThisCandle: true,
      touchCount: 1,
      breakStreak: 0,
    });
    expect(result.engine?.priceMap?.targetX?.lifecycle?.candleCloseTime).toBe(120_000);
    expect(result.engine?.priceMap?.invalidation?.lifecycle?.candleCloseTime).toBe(120_000);
  });

  it("fails closed when the bounded workspace starts after route creation", () => {
    const source = workspace([second]);
    expect(enrichWorkspaceWithBoundaryLifecycles(source, snapshot)).toBe(source);
    expect(source.engine?.priceMap?.checkpoint?.lifecycle).toBeUndefined();
  });

  it("fails closed on symbol, timeframe or cutoff mismatch", () => {
    const source = workspace();
    expect(enrichWorkspaceWithBoundaryLifecycles({ ...source, market: { ...source.market, symbol: "ETHUSDT" } }, snapshot).engine?.priceMap?.checkpoint?.lifecycle).toBeUndefined();
    expect(enrichWorkspaceWithBoundaryLifecycles({ ...source, market: { ...source.market, timeframe: "1H" } }, snapshot).engine?.priceMap?.checkpoint?.lifecycle).toBeUndefined();
    expect(enrichWorkspaceWithBoundaryLifecycles({ ...source, market: { ...source.market, asOfCloseTime: 119_999 } }, snapshot).engine?.priceMap?.checkpoint?.lifecycle).toBeUndefined();
  });

  it("ignores a forming candle after the snapshot cutoff", () => {
    const result = enrichWorkspaceWithBoundaryLifecycles(workspace([first, second, forming]), snapshot);
    expect(result.engine?.priceMap?.checkpoint?.lifecycle).toMatchObject({
      state: "REJECTED",
      candleCloseTime: 120_000,
      touchCount: 1,
    });
  });
});
