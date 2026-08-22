import { describe, expect, it } from "vitest";
import { buildScannerCopilotPlan } from "./scanner-copilot";

const results = [
  { symbol: "BTC/USDT", timeframe: "4H", score: 88, type: "LONG" as const, price: 100, distancePercent: 0.2, touches: 4, confirmedReactions: 2 },
  { symbol: "ETH/USDT", timeframe: "4H", score: 72, type: "SHORT" as const, price: 90, distancePercent: 0.4, touches: 3, confirmedReactions: 1 },
  { symbol: "SOL/USDT", timeframe: "15M", score: 95, type: "LONG" as const, price: 80, distancePercent: 0.1, touches: 5, confirmedReactions: 3 },
];

describe("AI Scanner planner", () => {
  it("converts natural language into validated DSL and ranks loaded results", () => {
    const plan = buildScannerCopilotPlan("Tìm coin 4H breakout EMA50, RSI dưới 70, Long", "1H", results);
    expect(plan.dsl).toMatchObject({ timeframe: "4H", universe: "BINANCE_USDT_M" });
    expect(plan.dsl.conditions).toEqual(expect.arrayContaining([
      { type: "cross_above", left: "CLOSE", right: "EMA50" },
      { type: "less_than", left: "RSI14", right: 70 },
    ]));
    expect(plan.direction).toBe("LONG");
    expect(plan.matches.map((item) => item.symbol)).toEqual(["BTC/USDT"]);
    expect(plan.status).toBe("PARTIAL");
    expect(plan.unsupportedConditions.join(" ")).toMatch(/EMA50.*RSI14/u);
  });

  it("does not claim a complete scan when no browser results are loaded", () => {
    const plan = buildScannerCopilotPlan("scan setup RSI dưới 65", "15M");
    expect(plan.status).toBe("NEEDS_SCAN");
    expect(plan.matches).toHaveLength(0);
    expect(plan.dsl.conditions).toContainEqual({ type: "less_than", left: "RSI14", right: 65 });
  });
});
