import { describe, expect, it } from "vitest";
import type { Evidence, RuleResult } from "../types";
import { scoreConfidence } from "./confidence";

function evidence(id: string, direction: Evidence["direction"], score: number): Evidence {
  return {
    id,
    label: id,
    detail: id,
    family: "ICHIMOKU",
    direction,
    score,
  };
}

function rule(contradictions: Evidence[] = []): RuleResult {
  return {
    ruleId: "rule",
    state: "ACTIVE",
    direction: "BULLISH",
    strength: 50,
    confidenceContribution: 5,
    timeframe: "1H",
    validFromCandle: 10,
    evidence: [evidence("support", "BULLISH", 10)],
    contradictions,
    linkedChartObjects: [],
    provisional: false,
  };
}

describe("confidence scoring", () => {
  it("includes explicit RuleResult contradictions in the penalty", () => {
    const withoutContradiction = scoreConfidence({ direction: "BULLISH", rules: [rule()] });
    const contradiction = evidence("explicit-risk", "BEARISH", 12);
    const withContradiction = scoreConfidence({ direction: "BULLISH", rules: [rule([contradiction])] });

    expect(withContradiction.contradictions).toContainEqual(contradiction);
    expect(withContradiction.contradictionPenalty).toBe(12);
    expect(withContradiction.score).toBeLessThan(withoutContradiction.score);
  });

  it("does not score evidence from invalidated rules", () => {
    const active = rule();
    const invalidated = { ...rule(), state: "INVALIDATED" as const };
    expect(scoreConfidence({ direction: "BULLISH", rules: [active] }).positive).toHaveLength(1);
    expect(scoreConfidence({ direction: "BULLISH", rules: [invalidated] }).positive).toEqual([]);
  });

  it("does not let neutral context inflate bullish or bearish confidence", () => {
    const neutral = evidence("inside-kumo", "NEUTRAL", 15);
    const neutralRule: RuleResult = {
      ...rule(),
      ruleId: "neutral",
      direction: "NEUTRAL",
      evidence: [neutral],
    };
    const bullishBase = scoreConfidence({ direction: "BULLISH", rules: [rule()] });
    const bullishWithNeutral = scoreConfidence({ direction: "BULLISH", rules: [rule(), neutralRule] });

    expect(bullishWithNeutral.positive).not.toContainEqual(neutral);
    expect(bullishWithNeutral.contradictions).not.toContainEqual(neutral);
    expect(bullishWithNeutral.score).toBe(bullishBase.score);
  });

  it("still lets neutral evidence support a genuinely neutral bias", () => {
    const neutral = evidence("inside-kumo", "NEUTRAL", 15);
    const neutralRule: RuleResult = {
      ...rule(),
      ruleId: "neutral",
      direction: "NEUTRAL",
      evidence: [neutral],
    };
    const result = scoreConfidence({ direction: "NEUTRAL", rules: [neutralRule] });

    expect(result.positive).toContainEqual(neutral);
    expect(result.score).toBeGreaterThan(25);
  });
});
