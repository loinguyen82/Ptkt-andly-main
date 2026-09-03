import { describe, expect, it } from "vitest";
import type { Evidence, RuleResult, TimeframeContextRow } from "../types";
import { scoreConfidence } from "./confidence";

function evidence(id: string, direction: Evidence["direction"], score: number, redundancyGroup?: string): Evidence {
  return {
    id,
    label: id,
    detail: id,
    family: "ICHIMOKU",
    direction,
    score,
    ...(redundancyGroup ? { redundancyGroup } : {}),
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

function evidenceRule(ruleId: string, item: Evidence): RuleResult {
  return {
    ...rule(),
    ruleId,
    direction: item.direction,
    evidence: [item],
    contradictions: [],
  };
}

function mtf(
  timeframe: TimeframeContextRow["timeframe"],
  relationshipToPrimary: TimeframeContextRow["relationshipToPrimary"],
): TimeframeContextRow {
  return {
    timeframe,
    regime: "NEUTRAL_RANGE",
    bias: relationshipToPrimary === "CONFLICTING" ? "BEARISH" : "BULLISH",
    confidenceScore: 50,
    lastClosedCandleTime: 100,
    relationshipToPrimary,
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

  it("does not let aligned timeframes cancel an explicit MTF conflict penalty", () => {
    const alignedOnly = scoreConfidence({
      direction: "BULLISH",
      rules: [rule()],
      timeframeContext: [mtf("15M", "ALIGNED"), mtf("4H", "ALIGNED")],
    });
    const mixed = scoreConfidence({
      direction: "BULLISH",
      rules: [rule()],
      timeframeContext: [mtf("15M", "ALIGNED"), mtf("4H", "ALIGNED"), mtf("1D", "CONFLICTING")],
    });

    expect(mixed.familyScores.TIMEFRAME).toBe(6);
    expect(mixed.mtfConflictPenalty).toBe(4);
    expect(mixed.score).toBeLessThan(alignedOnly.score);
  });

  it("scores redundancy groups deterministically regardless of rule order", () => {
    const weak = evidence("weak", "BULLISH", 4, "trend-regime");
    const strong = evidence("strong", "BULLISH", 8, "trend-regime");
    const weakFirst = scoreConfidence({
      direction: "BULLISH",
      rules: [evidenceRule("weak-rule", weak), evidenceRule("strong-rule", strong)],
    });
    const strongFirst = scoreConfidence({
      direction: "BULLISH",
      rules: [evidenceRule("strong-rule", strong), evidenceRule("weak-rule", weak)],
    });

    expect(weakFirst.familyScores.ICHIMOKU).toBeCloseTo(9.6);
    expect(strongFirst.familyScores.ICHIMOKU).toBeCloseTo(9.6);
    expect(weakFirst.score).toBe(strongFirst.score);
  });

  it("discounts redundant contradictions deterministically regardless of rule order", () => {
    const weaker = evidence("tenkan-below-kijun", "BEARISH", 7, "short-momentum");
    const stronger = evidence("tk-cross-down", "BEARISH", 12, "short-momentum");
    const weakerFirst = scoreConfidence({
      direction: "BULLISH",
      rules: [rule(), evidenceRule("weaker-rule", weaker), evidenceRule("stronger-rule", stronger)],
    });
    const strongerFirst = scoreConfidence({
      direction: "BULLISH",
      rules: [rule(), evidenceRule("stronger-rule", stronger), evidenceRule("weaker-rule", weaker)],
    });

    expect(weakerFirst.contradictionPenalty).toBeCloseTo(14.8);
    expect(strongerFirst.contradictionPenalty).toBeCloseTo(14.8);
    expect(weakerFirst.score).toBe(strongerFirst.score);
  });

  it("counts an exact duplicate evidence id only once", () => {
    const duplicate = evidence("same-evidence", "BULLISH", 7);
    const result = scoreConfidence({
      direction: "BULLISH",
      rules: [evidenceRule("one", duplicate), evidenceRule("two", duplicate)],
    });

    expect(result.positive).toHaveLength(1);
    expect(result.familyScores.ICHIMOKU).toBe(7);
  });
});
