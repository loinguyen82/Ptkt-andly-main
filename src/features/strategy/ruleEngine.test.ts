import { describe, expect, it } from "vitest";
import { evaluateChecklist, evaluateCondition, type StrategyCondition } from "./ruleEngine";

describe("ruleEngine", () => {
  it("evaluates numeric, boolean and range conditions", () => {
    expect(evaluateCondition({ id: "a", label: "a", fact: "score", operator: "GTE", value: 60 }, { score: 72 }).state).toBe("PASS");
    expect(evaluateCondition({ id: "b", label: "b", fact: "ready", operator: "EQ", value: true }, { ready: false }).state).toBe("FAIL");
    expect(evaluateCondition({ id: "c", label: "c", fact: "rsi", operator: "BETWEEN", value: 40, max: 70 }, { rsi: 55 }).state).toBe("PASS");
  });

  it("marks missing or non-finite facts as unknown", () => {
    expect(evaluateCondition({ id: "missing", label: "missing", fact: "volume", operator: "GTE", value: 1 }, {}).state).toBe("UNKNOWN");
    expect(evaluateCondition({ id: "nan", label: "nan", fact: "score", operator: "GTE", value: 1 }, { score: Number.NaN }).state).toBe("UNKNOWN");
  });

  it("keeps required unknown or failed rules from becoming ready", () => {
    const conditions: StrategyCondition[] = [
      { id: "required", label: "required", fact: "ready", operator: "EQ", value: true, required: true, weight: 2 },
      { id: "score", label: "score", fact: "score", operator: "GTE", value: 50, weight: 1 },
    ];

    const missing = evaluateChecklist(conditions, { score: 80 }, { minScore: 0.5, minCoverage: 0.2 });
    const failed = evaluateChecklist(conditions, { ready: false, score: 80 }, { minScore: 0.5, minCoverage: 0.2 });
    const passed = evaluateChecklist(conditions, { ready: true, score: 80 }, { minScore: 0.5, minCoverage: 0.2 });

    expect(missing.ready).toBe(false);
    expect(missing.blockingFailures).toEqual(["required"]);
    expect(failed.ready).toBe(false);
    expect(passed.ready).toBe(true);
  });

  it("scores only known rules while reporting total coverage", () => {
    const conditions: StrategyCondition[] = [
      { id: "one", label: "one", fact: "one", operator: "EQ", value: true },
      { id: "two", label: "two", fact: "two", operator: "EQ", value: true },
      { id: "three", label: "three", fact: "three", operator: "EQ", value: true },
    ];

    const result = evaluateChecklist(conditions, { one: true, two: false }, { minScore: 0.5, minCoverage: 0.5 });

    expect(result.score).toBe(0.5);
    expect(result.coverage).toBeCloseTo(2 / 3);
    expect(result.passed).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.unknown).toBe(1);
  });
});
