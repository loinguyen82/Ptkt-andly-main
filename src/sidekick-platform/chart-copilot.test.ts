import { describe, expect, it } from "vitest";
import { deriveChartCopilotLevels, selectChartCopilotActionLevel } from "./chart-copilot";
import type { SidekickWorkspaceContext } from "../sidekick/workspace-context";

function workspace(): SidekickWorkspaceContext {
  return {
    version: 1,
    contextId: "btc-15m-test",
    market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 100, updatedAt: 1 },
    indicators: { atr14: 2 },
    candles: { primary: { timeframe: "15M", candles: [] } },
    engine: {
      pivot: { p: 100, s1: 96, r1: 104 },
      trendlines: [{ id: "support-1", side: "LOWER", price: 98, touches: 4 }],
      fibonacci: { direction: "BULLISH", levels: [{ ratio: 0.618, price: 97.5, role: "RETRACEMENT" }] },
      ichimokuEngine: { targets: [{ rank: "X", direction: "BULLISH", low: 106, high: 108 }] },
      volume: { poc: { low: 99, high: 101 } },
    },
  };
}

describe("Chart Copilot engine levels", () => {
  it("returns grounded levels from pivot, trendline, fibonacci, ichimoku and volume", () => {
    const levels = deriveChartCopilotLevels(workspace());
    expect(levels.map((level) => level.label)).toEqual(expect.arrayContaining([
      "Pivot S1",
      "Trendline support",
      "Fibonacci 0.618",
      "Ichimoku target X",
      "Volume POC",
    ]));
    expect(levels.every((level) => level.low > 0 && level.high >= level.low && level.evidenceIds?.length)).toBe(true);
  });

  it("only selects a chart action when the user explicitly asks to show a level", () => {
    expect(selectChartCopilotActionLevel(workspace(), "phân tích hỗ trợ gần nhất")).toBeNull();
    const actionLevel = selectChartCopilotActionLevel(workspace(), "đánh dấu vùng hỗ trợ trên chart");
    expect(actionLevel?.type).toBe("SUPPORT");
    expect(actionLevel?.evidenceIds).toContain("engine.trendlines");
  });

  it("honors the engine source requested for a chart highlight", () => {
    const fib = selectChartCopilotActionLevel(workspace(), "highlight fibonacci tren chart");
    expect(fib?.label).toBe("Fibonacci 0.618");
    expect(fib?.evidenceIds).toContain("engine.fibonacci");

    const ichimoku = selectChartCopilotActionLevel(workspace(), "hien thi ichimoku target");
    expect(ichimoku?.label).toBe("Ichimoku target X");
    expect(ichimoku?.evidenceIds).toContain("engine.ichimoku");
  });
});
