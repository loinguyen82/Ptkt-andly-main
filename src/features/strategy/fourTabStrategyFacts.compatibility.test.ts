import { describe, expect, it } from "vitest";
import { FOUR_TAB_STRATEGY_FACTS, strategyScriptCompatibleWithFourTabFacts } from "./fourTabStrategyFacts";
import type { StrategyScript } from "./strategyScript";

function script(timeframe?: string): StrategyScript {
  return {
    version: 1,
    id: "four-tab-checkpoint",
    name: "Four-Tab checkpoint",
    mode: "ALL",
    entrySide: "BOTH",
    timeframePolicy: "PRIMARY",
    conditions: [{
      id: "checkpoint-reaction",
      label: "Checkpoint rejected",
      fact: FOUR_TAB_STRATEGY_FACTS.checkpointBoundaryState,
      timeframe,
      operator: "EQ",
      value: "REJECTED",
    }],
  };
}

describe("Four-Tab Strategy Script compatibility", () => {
  it("accepts unscoped PRIMARY Four-Tab lifecycle facts", () => {
    expect(strategyScriptCompatibleWithFourTabFacts(script())).toBe(true);
  });

  it("rejects timeframe-scoped conditions because Four-Tab facts are primary/unscoped", () => {
    expect(strategyScriptCompatibleWithFourTabFacts(script("4H"))).toBe(false);
  });

  it("rejects MULTI_TIMEFRAME policy even when its condition is unscoped", () => {
    expect(strategyScriptCompatibleWithFourTabFacts({
      ...script(),
      timeframePolicy: "MULTI_TIMEFRAME",
    })).toBe(false);
  });
});
