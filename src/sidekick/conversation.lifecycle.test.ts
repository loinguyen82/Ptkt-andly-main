import { describe, expect, it } from "vitest";
import { buildSidekickWorkspaceConversationSystemPrompt } from "./conversation";
import type { SidekickWorkspaceContext } from "./workspace-context";

const workspace: SidekickWorkspaceContext = {
  version: 1,
  contextId: "BTCUSDT:15M:120000",
  market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 101.2, asOfCloseTime: 120_000 },
  candles: {
    primary: {
      timeframe: "15M",
      candles: [{ openTime: 60_001, closeTime: 120_000, open: 101.1, high: 102, low: 100.4, close: 101.2, volume: 12, closed: true }],
    },
  },
  engine: {
    priceMap: {
      checkpoint: {
        zone: { low: 100, high: 101 },
        lifecycle: {
          boundaryId: "four-tab:BTCUSDT:15M:checkpoint:checkpoint-1",
          state: "REJECTED",
          previousState: "CREATED",
          reason: "REJECTION_CONFIRMED",
          candleCloseTime: 120_000,
          transition: true,
          distanceToZoneBps: 19.9,
          touchedThisCandle: true,
          touchCount: 1,
          breakStreak: 0,
          lastTouchedAt: 120_000,
        },
      },
    },
  },
};

describe("Sidekick lifecycle conversation grounding", () => {
  it("marks lifecycle as deterministic closed-candle output and forbids reconstruction when absent", () => {
    const prompt = buildSidekickWorkspaceConversationSystemPrompt({ workspace, news: [] });

    expect(prompt).toContain("deterministic closed-candle engine output");
    expect(prompt).toContain("never reconstruct TOUCHED, REJECTED, BROKEN, or INVALIDATED");
    expect(prompt).toContain('"state":"REJECTED"');
    expect(prompt).toContain('"touchCount":1');
  });
});
