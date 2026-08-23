import { describe, expect, it } from "vitest";
import {
  evaluateStrategyScript,
  strategyScriptHash,
  validateStrategyScript,
  type StrategyScript,
} from "./strategyScript";

const weightedScript: StrategyScript = {
  version: 1,
  id: "retest-long",
  name: "Retest Long",
  mode: "WEIGHTED",
  entrySide: "LONG",
  timeframePolicy: "MULTI_TIMEFRAME",
  minScore: 0.6,
  minCoverage: 0.5,
  conditions: [
    { id: "trend", label: "Trend aligned", fact: "trend", operator: "EQ", value: "BULLISH", required: true, weight: 2 },
    { id: "volume", label: "Volume", fact: "volumeRatio", operator: "GTE", value: 1, weight: 1 },
  ],
};

describe("strategyScript", () => {
  it("produces the same hash for cosmetic script metadata changes", () => {
    const renamed = { ...weightedScript, name: "  Different display name  ", description: "presentation only" };
    expect(strategyScriptHash(renamed)).toBe(strategyScriptHash(weightedScript));
  });

  it("changes the hash when executable semantics change", () => {
    const changed: StrategyScript = {
      ...weightedScript,
      conditions: weightedScript.conditions.map((condition) => condition.id === "volume" ? { ...condition, value: 1.5 } : condition),
    };
    expect(strategyScriptHash(changed)).not.toBe(strategyScriptHash(weightedScript));
  });

  it("evaluates weighted scripts and returns a script hash", () => {
    const result = evaluateStrategyScript(weightedScript, { trend: "BULLISH", volumeRatio: 1.2 });
    expect(result.ready).toBe(true);
    expect(result.scriptId).toBe("retest-long");
    expect(result.scriptHash).toBe(strategyScriptHash(weightedScript));
  });

  it("supports ALL and ANY without treating unknown facts as passes", () => {
    const allScript: StrategyScript = { ...weightedScript, id: "all", mode: "ALL", minCoverage: 0.5 };
    const anyScript: StrategyScript = { ...weightedScript, id: "any", mode: "ANY", minCoverage: 0.5 };

    expect(evaluateStrategyScript(allScript, { trend: "BULLISH", volumeRatio: 0.5 }).ready).toBe(false);
    expect(evaluateStrategyScript(allScript, { trend: "BULLISH" }).ready).toBe(false);
    expect(evaluateStrategyScript(allScript, { trend: "BULLISH", volumeRatio: 1.2 }).ready).toBe(true);
    expect(evaluateStrategyScript(anyScript, { trend: "BULLISH", volumeRatio: 0.5 }).ready).toBe(true);
    expect(evaluateStrategyScript(anyScript, { volumeRatio: 2 }).ready).toBe(false);
  });

  it("rejects duplicate condition ids and invalid thresholds", () => {
    const invalid: StrategyScript = {
      ...weightedScript,
      minScore: 1.2,
      conditions: [weightedScript.conditions[0], weightedScript.conditions[0]],
    };
    expect(validateStrategyScript(invalid)).toContain("MIN_SCORE_OUT_OF_RANGE");
    expect(validateStrategyScript(invalid)).toContain("DUPLICATE_CONDITION_ID:trend");
    expect(() => evaluateStrategyScript(invalid, {})).toThrow(/Invalid strategy script/);
  });
});
