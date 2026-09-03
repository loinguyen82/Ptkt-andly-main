import { fingerprint } from "@/core/fingerprint";
import { SpidertrendAutoTrendlineEngine, type EngineInput, type EngineOutput } from "@/spidertrend-auto-trendline";
import { analyzeTrendlines } from "@/spidertrend-auto-trendline/v2/engine";
import { SPIDERTREND_CANONICAL_V2 } from "@/spidertrend-auto-trendline/v2/profile";
import { adaptTrendlineSnapshot } from "@/spidertrend-auto-trendline/v2/legacy-output-adapter";
import type { Candle as V2Candle, TrendlineEngineProfile, TrendlineSnapshot, TruthWindow } from "@/spidertrend-auto-trendline/v2/types";

const DEFAULT_V2_RUNTIME_BUDGET_MS = 1200;

export interface TrendlineRuntimeRequest {
  input: EngineInput;
  maxRuntimeMs?: number;
  v2Analyzer?: (candles: readonly V2Candle[], window: TruthWindow, profile: TrendlineEngineProfile) => TrendlineSnapshot;
}

function configuredBasePointDistance(input: EngineInput): number | undefined {
  const hlLength = input.settings?.hlLength;
  return Number.isInteger(hlLength) && hlLength! > 0 ? hlLength : undefined;
}

function v2Profile(input: EngineInput): TrendlineEngineProfile {
  const tickTolerance = Math.max(Number.EPSILON, input.tickSize * 0.5);
  const hlLength = configuredBasePointDistance(input) ?? SPIDERTREND_CANONICAL_V2.reaction.hlLength;
  return {
    ...SPIDERTREND_CANONICAL_V2,
    drawingInput: input.drawingInput ?? "WICK",
    reaction: { ...SPIDERTREND_CANONICAL_V2.reaction, hlLength },
    touch: { comparator: "EPSILON", epsilon: tickTolerance },
    quality: { ...SPIDERTREND_CANONICAL_V2.quality, moreFraction: 0.10 },
    proximity: { ...SPIDERTREND_CANONICAL_V2.proximity, backfill: "SCAN_AND_FILL" },
  };
}

function toV2Candle(candle: EngineInput["candles"][number]): V2Candle {
  return { time: candle.time, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: candle.volume };
}

function emptyV2Output(input: EngineInput, warning: string | readonly string[]): EngineOutput {
  const closedCandles = input.candles.filter((candle) => candle.closed);
  const candles = closedCandles.map(toV2Candle);
  const profile = v2Profile(input);
  const candleCount = candles.length;
  const warnings = typeof warning === "string" ? [warning] : [...warning];
  return {
    snapshotId: `v2:${input.symbol}:${input.timeframe}:${fingerprint({ profile, tickSize: input.tickSize, candles, warnings })}`,
    symbol: input.symbol,
    timeframe: input.timeframe,
    engineVersion: "V2",
    allLines: [],
    moreLines: [],
    mostRelevantLines: [],
    diagnostics: {
      candleCount,
      segmentCount: 0,
      reactionHighCount: 0,
      reactionLowCount: 0,
      latentPairCount: 0,
      generatedGeometryCount: 0,
      cappedGeometryCount: 0,
      dedupedGeometryCount: 0,
      allCount: 0,
      moreCount: 0,
      mostRelevantCount: 0,
      capApplied: false,
      runtimeMs: 0,
      warnings,
      engineVersion: "V2",
    },
  };
}

function fallbackV1(input: EngineInput, reason: string): EngineOutput {
  try {
    const output = new SpidertrendAutoTrendlineEngine().analyze(input);
    return {
      ...output,
      engineVersion: "V1_FALLBACK",
      diagnostics: { ...output.diagnostics, engineVersion: "V1_FALLBACK", warnings: [...output.diagnostics.warnings, `V2_FALLBACK_V1:${reason}`] },
    };
  } catch {
    return emptyV2Output(input, `V2_FALLBACK_V1:${reason}`);
  }
}

export function analyzeTrendlineRuntime(request: TrendlineRuntimeRequest): EngineOutput {
  const started = performance.now();
  const input = request.input;
  const closedCandles = input.candles.filter((candle) => candle.closed);
  if (closedCandles.length === 0) return emptyV2Output(input, "V2_NO_CLOSED_CANDLES");

  const profile = v2Profile(input);
  const candles = closedCandles.map(toV2Candle);
  if (candles.length < profile.reaction.hlLength * 2 + 1) {
    return emptyV2Output(input, ["V2_NOT_READY", "NOT_ENOUGH_CLOSED_CANDLES"]);
  }
  const window: TruthWindow = { startIndex: 0, endIndex: candles.length - 1, mode: "LOCKED", snapshotId: `v2-window:${input.symbol}:${input.timeframe}:${closedCandles.at(-1)?.time ?? 0}` };
  try {
    const snapshot = (request.v2Analyzer ?? analyzeTrendlines)(candles, window, profile);
    const output = adaptTrendlineSnapshot(snapshot, { symbol: input.symbol, timeframe: input.timeframe, tickSize: input.tickSize, candles, profile });
    // V2 already produced a correct snapshot. Running V1 now would discard that
    // work and add its own runtime on top, making total latency worse — so a
    // slow-but-successful V2 keeps its result and only records a warning.
    const maxRuntimeMs = request.maxRuntimeMs ?? DEFAULT_V2_RUNTIME_BUDGET_MS;
    if (Number.isFinite(maxRuntimeMs) && maxRuntimeMs > 0 && performance.now() - started > maxRuntimeMs) {
      return {
        ...output,
        diagnostics: { ...output.diagnostics, warnings: [...output.diagnostics.warnings, "V2_SLOW"] },
      };
    }
    return output;
  } catch (error) {
    return fallbackV1(input, error instanceof Error ? error.message : String(error));
  }
}
