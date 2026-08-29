import { describe, expect, it } from "vitest";
import {
  evaluateStrategyScript,
  maxStrategyCandlesAgo,
  strategyScriptHash,
  validateStrategyEvaluationContext,
  validateStrategyScript,
  type StrategyEvaluationContext,
  type StrategyScript,
} from "./strategyScript";

const context: StrategyEvaluationContext = {
  symbol: "btcusdt",
  timeframe: "1h",
  candleCutoff: 1_787_526_000_000,
  snapshotIds: ["ichimoku-a", "trendline-b", "ichimoku-a"],
};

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
  it("keeps the executable hash stable across cosmetic metadata changes", () => {
    const renamed: StrategyScript = {
      ...weightedScript,
      name: "  Different display name  ",
      description: "presentation only",
      conditions: weightedScript.conditions.map((condition) => ({
        ...condition,
        label: `Display ${condition.label}`,
        detail: "cosmetic explanation",
      })),
    };
    expect(strategyScriptHash(renamed)).toBe(strategyScriptHash(weightedScript));
  });

  it("changes the hash when executable semantics change", () => {
    const changed: StrategyScript = {
      ...weightedScript,
      conditions: weightedScript.conditions.map((condition) => condition.id === "volume" ? { ...condition, value: 1.5 } : condition),
    };
    expect(strategyScriptHash(changed)).not.toBe(strategyScriptHash(weightedScript));
  });

  it("evaluates weighted scripts with deterministic cutoff provenance", () => {
    const result = evaluateStrategyScript(weightedScript, { trend: "BULLISH", volumeRatio: 1.2 }, context);
    const replay = evaluateStrategyScript(weightedScript, { trend: "BULLISH", volumeRatio: 1.2 }, {
      ...context,
      symbol: "BTCUSDT",
      snapshotIds: ["trendline-b", "ichimoku-a"],
    });

    expect(result.ready).toBe(true);
    expect(result.scriptId).toBe("retest-long");
    expect(result.scriptHash).toBe(strategyScriptHash(weightedScript));
    expect(result.context.symbol).toBe("BTCUSDT");
    expect(result.context.snapshotIds).toEqual(["ichimoku-a", "trendline-b"]);
    expect(result.evaluationId).toBe(replay.evaluationId);
  });

  it("changes evaluation provenance if facts or candle cutoff change", () => {
    const baseline = evaluateStrategyScript(weightedScript, { trend: "BULLISH", volumeRatio: 1.2 }, context);
    const differentFacts = evaluateStrategyScript(weightedScript, { trend: "BULLISH", volumeRatio: 1.3 }, context);
    const laterCutoff = evaluateStrategyScript(weightedScript, { trend: "BULLISH", volumeRatio: 1.2 }, {
      ...context,
      candleCutoff: context.candleCutoff + 3_600_000,
    });

    expect(differentFacts.factsHash).not.toBe(baseline.factsHash);
    expect(differentFacts.evaluationId).not.toBe(baseline.evaluationId);
    expect(laterCutoff.evaluationId).not.toBe(baseline.evaluationId);
  });

  it("supports ALL and ANY without treating unknown required facts as passes", () => {
    const allScript: StrategyScript = { ...weightedScript, id: "all", mode: "ALL", minCoverage: 0.5 };
    const anyScript: StrategyScript = { ...weightedScript, id: "any", mode: "ANY", minCoverage: 0.5 };

    expect(evaluateStrategyScript(allScript, { trend: "BULLISH", volumeRatio: 0.5 }, context).ready).toBe(false);
    expect(evaluateStrategyScript(allScript, { trend: "BULLISH" }, context).ready).toBe(false);
    expect(evaluateStrategyScript(allScript, { trend: "BULLISH", volumeRatio: 1.2 }, context).ready).toBe(true);
    expect(evaluateStrategyScript(anyScript, { trend: "BULLISH", volumeRatio: 0.5 }, context).ready).toBe(true);
    expect(evaluateStrategyScript(anyScript, { volumeRatio: 2 }, context).ready).toBe(false);
  });

  it("supports NONE as a strict no-condition-matched filter", () => {
    const noneScript: StrategyScript = {
      ...weightedScript,
      id: "none",
      mode: "NONE",
      minCoverage: 1,
      conditions: weightedScript.conditions.map((condition) => ({ ...condition, required: false })),
    };

    expect(evaluateStrategyScript(noneScript, { trend: "BEARISH", volumeRatio: 0.5 }, context).ready).toBe(true);
    expect(evaluateStrategyScript(noneScript, { trend: "BULLISH", volumeRatio: 0.5 }, context).ready).toBe(false);
    expect(evaluateStrategyScript(noneScript, { trend: "BEARISH" }, context).ready).toBe(false);
  });

  it("uses timeframe-scoped facts and includes timeframe in executable provenance", () => {
    const scoped: StrategyScript = {
      ...weightedScript,
      id: "scoped",
      mode: "ALL",
      conditions: [
        { id: "trend-1h", label: "1H trend", fact: "trend", timeframe: "1H", operator: "EQ", value: "BULLISH" },
      ],
    };
    const moved: StrategyScript = {
      ...scoped,
      conditions: scoped.conditions.map((condition) => ({ ...condition, timeframe: "4H" })),
    };

    expect(evaluateStrategyScript(scoped, { "1H:trend": "BULLISH" }, context).ready).toBe(true);
    expect(evaluateStrategyScript(moved, { "1H:trend": "BULLISH" }, context).ready).toBe(false);
    expect(strategyScriptHash(moved)).not.toBe(strategyScriptHash(scoped));
  });

  it("evaluates candles-ago conditions from prior closed fact frames", () => {
    const temporal: StrategyScript = {
      version: 1,
      id: "rsi-sequence",
      name: "RSI sequence",
      mode: "ALL",
      entrySide: "LONG",
      timeframePolicy: "PRIMARY",
      conditions: [
        { id: "past", label: "RSI below 50 three candles ago", fact: "rsi", operator: "LT", value: 50, candlesAgo: 3 },
        { id: "now", label: "RSI above 50 now", fact: "rsi", operator: "GT", value: 50 },
      ],
    };
    const history = [
      { timeframe: "1h", candleCutoff: context.candleCutoff - 3 * 3_600_000, facts: { rsi: 45 }, snapshotIds: ["past-rsi"] },
      { timeframe: "1h", candleCutoff: context.candleCutoff - 2 * 3_600_000, facts: { rsi: 47 } },
      { timeframe: "1h", candleCutoff: context.candleCutoff - 3_600_000, facts: { rsi: 49 } },
    ];
    const result = evaluateStrategyScript(temporal, { rsi: 55 }, context, history);

    expect(result.ready).toBe(true);
    expect(result.items.map((item) => item.actual)).toEqual([45, 55]);
    expect(result.context.snapshotIds).toContain("past-rsi");
    expect(maxStrategyCandlesAgo(temporal)).toBe(3);
  });

  it("returns UNKNOWN instead of falling back to the current fact when offset history is missing", () => {
    const temporal: StrategyScript = {
      ...weightedScript,
      id: "missing-history",
      mode: "ALL",
      timeframePolicy: "PRIMARY",
      conditions: [{ id: "past", label: "Past volume", fact: "volumeRatio", operator: "GTE", value: 1, candlesAgo: 2, required: true }],
    };
    const result = evaluateStrategyScript(temporal, { volumeRatio: 2 }, context, [
      { timeframe: "1h", candleCutoff: context.candleCutoff - 3_600_000, facts: { volumeRatio: 2 } },
    ]);

    expect(result.items[0].state).toBe("UNKNOWN");
    expect(result.items[0].actual).toBeUndefined();
    expect(result.ready).toBe(false);
  });

  it("keeps zero-offset hashes compatible while non-zero offsets change executable semantics", () => {
    const zero: StrategyScript = {
      ...weightedScript,
      conditions: weightedScript.conditions.map((condition) => ({ ...condition, candlesAgo: 0 })),
    };
    const prior: StrategyScript = {
      ...weightedScript,
      conditions: weightedScript.conditions.map((condition, index) => index === 0 ? { ...condition, candlesAgo: 1 } : condition),
    };
    expect(strategyScriptHash(zero)).toBe(strategyScriptHash(weightedScript));
    expect(strategyScriptHash(prior)).not.toBe(strategyScriptHash(weightedScript));
  });

  it("rejects malformed offsets, history and missing cutoff provenance", () => {
    const invalid: StrategyScript = {
      ...weightedScript,
      minScore: 1.2,
      conditions: [{ ...weightedScript.conditions[0], candlesAgo: -1 }, weightedScript.conditions[0]],
    };
    expect(validateStrategyScript(invalid)).toContain("MIN_SCORE_OUT_OF_RANGE");
    expect(validateStrategyScript(invalid)).toContain("INVALID_CANDLES_AGO:trend");
    expect(validateStrategyScript(invalid)).toContain("DUPLICATE_CONDITION_ID:trend");
    expect(validateStrategyEvaluationContext({ ...context, candleCutoff: 0 })).toContain("INVALID_CANDLE_CUTOFF");
    expect(() => evaluateStrategyScript(invalid, {}, context)).toThrow(/Invalid strategy script/);
    expect(() => evaluateStrategyScript(weightedScript, {}, { ...context, candleCutoff: 0 })).toThrow(/Invalid strategy evaluation context/);
    expect(() => evaluateStrategyScript(weightedScript, {}, context, [{ timeframe: "1h", candleCutoff: context.candleCutoff, facts: {} }])).toThrow(/history frame/);
  });
});