import { buildSnapshot, fingerprint } from "@/core/fingerprint";
import {
  confirmedCandles,
  type AnalysisContext,
  type Candle,
  type EngineSnapshot,
} from "@/core/types";
import {
  analyzeStructure,
  analyzeVolatilityRegime,
  type StructurePivot,
} from "./structure-hierarchy";

export type ChartPatternType =
  | "ASCENDING_TRIANGLE"
  | "DESCENDING_TRIANGLE"
  | "SYMMETRICAL_TRIANGLE"
  | "RISING_WEDGE"
  | "FALLING_WEDGE";

export type ChartPatternState = "IN_FORCE" | "BREAKOUT_UP" | "BREAKOUT_DOWN";
export type ChartPatternBias = "BULLISH" | "BEARISH" | "NEUTRAL";

export interface ChartPatternPolicy {
  readonly pivotWindow: number;
  readonly lookbackBars: number;
  readonly atrPeriod: number;
  readonly toleranceAtrFraction: number;
  readonly toleranceMinBps: number;
  readonly flatSlopeBpsPerBar: number;
  readonly minConvergenceFraction: number;
  readonly maxPostBreakoutBars: number;
}

export const DEFAULT_CHART_PATTERN_POLICY: ChartPatternPolicy = {
  pivotWindow: 3,
  lookbackBars: 120,
  atrPeriod: 14,
  toleranceAtrFraction: 0.18,
  toleranceMinBps: 8,
  flatSlopeBpsPerBar: 2,
  minConvergenceFraction: 0.15,
  maxPostBreakoutBars: 8,
};

export interface ChartPatternLine {
  readonly anchorAId: string;
  readonly anchorBId: string;
  readonly anchorAIndex: number;
  readonly anchorBIndex: number;
  readonly slope: number;
  readonly intercept: number;
  readonly currentPrice: number;
}

export interface RecognizedChartPattern {
  readonly id: string;
  readonly type: ChartPatternType;
  readonly state: ChartPatternState;
  readonly bias: ChartPatternBias;
  readonly score: number;
  readonly upper: ChartPatternLine;
  readonly lower: ChartPatternLine;
  readonly pivotIds: readonly string[];
  readonly startIndex: number;
  readonly formedAtIndex: number;
  readonly formedAtCloseTime: number;
  readonly apexIndex: number;
  readonly startWidth: number;
  readonly currentWidth: number;
  readonly breakoutCloseTime?: number;
  readonly breakoutIndex?: number;
}

export interface ChartPatternSnapshot {
  readonly atr: number;
  readonly tolerance: number;
  readonly patterns: readonly RecognizedChartPattern[];
}

interface LineGeometry {
  anchorA: StructurePivot;
  anchorB: StructurePivot;
  slope: number;
  intercept: number;
}

function validatePolicy(policy: ChartPatternPolicy): void {
  if (!Number.isInteger(policy.pivotWindow) || policy.pivotWindow <= 0) throw new Error("Chart Pattern pivotWindow must be a positive integer");
  if (!Number.isInteger(policy.lookbackBars) || policy.lookbackBars < 8) throw new Error("Chart Pattern lookbackBars must be an integer >= 8");
  if (!Number.isInteger(policy.atrPeriod) || policy.atrPeriod <= 0) throw new Error("Chart Pattern atrPeriod must be a positive integer");
  if (!Number.isFinite(policy.toleranceAtrFraction) || policy.toleranceAtrFraction < 0) throw new Error("Chart Pattern toleranceAtrFraction must be non-negative and finite");
  if (!Number.isFinite(policy.toleranceMinBps) || policy.toleranceMinBps < 0) throw new Error("Chart Pattern toleranceMinBps must be non-negative and finite");
  if (!Number.isFinite(policy.flatSlopeBpsPerBar) || policy.flatSlopeBpsPerBar < 0) throw new Error("Chart Pattern flatSlopeBpsPerBar must be non-negative and finite");
  if (!Number.isFinite(policy.minConvergenceFraction) || policy.minConvergenceFraction <= 0 || policy.minConvergenceFraction >= 1) throw new Error("Chart Pattern minConvergenceFraction must be in (0, 1)");
  if (!Number.isInteger(policy.maxPostBreakoutBars) || policy.maxPostBreakoutBars < 0) throw new Error("Chart Pattern maxPostBreakoutBars must be a non-negative integer");
}

function lineFromPivots(pivots: readonly StructurePivot[]): LineGeometry | null {
  if (pivots.length < 2) return null;
  const sorted = [...pivots].sort((left, right) => left.index - right.index || left.id.localeCompare(right.id));
  const anchorA = sorted[0];
  const anchorB = sorted.at(-1)!;
  const dx = anchorB.index - anchorA.index;
  if (dx <= 0) return null;
  const slope = (anchorB.price - anchorA.price) / dx;
  const intercept = anchorA.price - slope * anchorA.index;
  return { anchorA, anchorB, slope, intercept };
}

function linePrice(line: LineGeometry, index: number): number {
  return line.slope * index + line.intercept;
}

function classifyPattern(upperSlopeBps: number, lowerSlopeBps: number, flatBps: number): { type: ChartPatternType; bias: ChartPatternBias } | null {
  // Every supported pattern is converging: the upper boundary slope must be
  // below the lower boundary slope so their vertical distance shrinks.
  if (upperSlopeBps >= lowerSlopeBps) return null;
  const upperFlat = Math.abs(upperSlopeBps) <= flatBps;
  const lowerFlat = Math.abs(lowerSlopeBps) <= flatBps;

  if (upperFlat && lowerSlopeBps > flatBps) return { type: "ASCENDING_TRIANGLE", bias: "BULLISH" };
  if (lowerFlat && upperSlopeBps < -flatBps) return { type: "DESCENDING_TRIANGLE", bias: "BEARISH" };
  if (upperSlopeBps < -flatBps && lowerSlopeBps > flatBps) return { type: "SYMMETRICAL_TRIANGLE", bias: "NEUTRAL" };
  if (upperSlopeBps > flatBps && lowerSlopeBps > flatBps) return { type: "RISING_WEDGE", bias: "BEARISH" };
  if (upperSlopeBps < -flatBps && lowerSlopeBps < -flatBps) return { type: "FALLING_WEDGE", bias: "BULLISH" };
  return null;
}

function averageBoundaryFit(pivots: readonly StructurePivot[], line: LineGeometry, tolerance: number): number {
  if (!pivots.length) return 0;
  if (tolerance <= 0) return pivots.every((pivot) => pivot.price === linePrice(line, pivot.index)) ? 1 : 0;
  const normalizedError = pivots.reduce((sum, pivot) => sum + Math.abs(pivot.price - linePrice(line, pivot.index)) / tolerance, 0) / pivots.length;
  return Math.max(0, 1 - normalizedError);
}

function boundariesRespected(
  candles: readonly Candle[],
  upper: LineGeometry,
  lower: LineGeometry,
  startIndex: number,
  endIndex: number,
  tolerance: number,
): boolean {
  for (let index = startIndex; index <= endIndex && index < candles.length; index += 1) {
    const top = linePrice(upper, index);
    const bottom = linePrice(lower, index);
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || top <= bottom) return false;
    const close = candles[index].close;
    if (close > top + tolerance || close < bottom - tolerance) return false;
  }
  return true;
}

function chartLine(line: LineGeometry, currentIndex: number): ChartPatternLine {
  return {
    anchorAId: line.anchorA.id,
    anchorBId: line.anchorB.id,
    anchorAIndex: line.anchorA.index,
    anchorBIndex: line.anchorB.index,
    slope: line.slope,
    intercept: line.intercept,
    currentPrice: linePrice(line, currentIndex),
  };
}

/**
 * Detect only the currently actionable/recent converging formation.
 * The newest three confirmed pivots on each side are sufficient for this
 * first lifecycle engine; requiring at least five total touches rejects very
 * early four-point sketches.
 */
export function detectActionableChartPatterns(
  candles: readonly Candle[],
  pivots: readonly StructurePivot[],
  tickSize: number,
  currentAtr: number,
  policy: ChartPatternPolicy = DEFAULT_CHART_PATTERN_POLICY,
): RecognizedChartPattern[] {
  validatePolicy(policy);
  if (!candles.length || pivots.length < 5) return [];
  const currentIndex = candles.length - 1;
  const lookbackStart = Math.max(0, candles.length - policy.lookbackBars);
  const eligible = pivots.filter((pivot) => pivot.index >= lookbackStart && pivot.confirmedAtIndex <= currentIndex);
  const highs = eligible.filter((pivot) => pivot.kind === "HIGH").slice(-3);
  const lows = eligible.filter((pivot) => pivot.kind === "LOW").slice(-3);
  if (highs.length < 2 || lows.length < 2 || highs.length + lows.length < 5) return [];

  const upper = lineFromPivots(highs);
  const lower = lineFromPivots(lows);
  if (!upper || !lower) return [];
  const selected = [...highs, ...lows].sort((left, right) => left.index - right.index || left.id.localeCompare(right.id));
  const startIndex = selected[0].index;
  const formedAtIndex = Math.max(...selected.map((pivot) => pivot.confirmedAtIndex));
  if (formedAtIndex >= candles.length || formedAtIndex - startIndex < 6) return [];

  const referencePrice = Math.max(1e-12, (linePrice(upper, startIndex) + linePrice(lower, startIndex)) / 2);
  const upperSlopeBps = upper.slope / referencePrice * 10_000;
  const lowerSlopeBps = lower.slope / referencePrice * 10_000;
  const classification = classifyPattern(upperSlopeBps, lowerSlopeBps, policy.flatSlopeBpsPerBar);
  if (!classification) return [];

  const startWidth = linePrice(upper, startIndex) - linePrice(lower, startIndex);
  const formedWidth = linePrice(upper, formedAtIndex) - linePrice(lower, formedAtIndex);
  if (!(startWidth > 0) || !(formedWidth > 0)) return [];
  const convergenceFraction = 1 - formedWidth / startWidth;
  if (convergenceFraction < policy.minConvergenceFraction) return [];

  const latestClose = candles.at(-1)!.close;
  const tolerance = Math.max(
    tickSize * 5,
    Math.max(0, currentAtr) * policy.toleranceAtrFraction,
    latestClose * policy.toleranceMinBps / 10_000,
  );
  const upperFit = averageBoundaryFit(highs, upper, tolerance);
  const lowerFit = averageBoundaryFit(lows, lower, tolerance);
  if (upperFit <= 0 || lowerFit <= 0) return [];
  if (!boundariesRespected(candles, upper, lower, startIndex, formedAtIndex, tolerance)) return [];

  const denominator = upper.slope - lower.slope;
  if (Math.abs(denominator) < 1e-12) return [];
  const apexIndex = (lower.intercept - upper.intercept) / denominator;
  if (!Number.isFinite(apexIndex)) return [];
  const formationSpan = Math.max(1, formedAtIndex - startIndex);

  let state: ChartPatternState = "IN_FORCE";
  let breakoutCloseTime: number | undefined;
  let breakoutIndex: number | undefined;
  for (let index = formedAtIndex + 1; index < candles.length; index += 1) {
    const top = linePrice(upper, index);
    const bottom = linePrice(lower, index);
    if (top <= bottom) break;
    if (candles[index].close > top) {
      state = "BREAKOUT_UP";
      breakoutCloseTime = candles[index].closeTime;
      breakoutIndex = index;
      break;
    }
    if (candles[index].close < bottom) {
      state = "BREAKOUT_DOWN";
      breakoutCloseTime = candles[index].closeTime;
      breakoutIndex = index;
      break;
    }
  }

  const lifecycleIndex = breakoutIndex ?? currentIndex;
  const apexPastAllowance = breakoutIndex !== undefined
    ? policy.maxPostBreakoutBars
    : Math.max(2, Math.floor(formationSpan * 0.15));
  if (apexIndex < lifecycleIndex - apexPastAllowance || apexIndex > lifecycleIndex + formationSpan * 1.5) return [];
  if (breakoutIndex !== undefined && currentIndex - breakoutIndex > policy.maxPostBreakoutBars) return [];
  if (state === "IN_FORCE" && linePrice(upper, currentIndex) <= linePrice(lower, currentIndex)) return [];

  const fitScore = (upperFit + lowerFit) / 2;
  const touchScore = Math.min(1, selected.length / 6);
  const convergenceScore = Math.min(1, convergenceFraction / 0.5);
  const score = Math.max(0, Math.min(1, touchScore * 0.35 + fitScore * 0.35 + convergenceScore * 0.3));
  const pivotIds = selected.map((pivot) => pivot.id).sort();
  const id = `chart-pattern:${classification.type.toLowerCase()}:${fingerprint({ type: classification.type, pivotIds })}`;
  const currentWidth = linePrice(upper, currentIndex) - linePrice(lower, currentIndex);

  return [{
    id,
    type: classification.type,
    state,
    bias: classification.bias,
    score,
    upper: chartLine(upper, currentIndex),
    lower: chartLine(lower, currentIndex),
    pivotIds,
    startIndex,
    formedAtIndex,
    formedAtCloseTime: Math.max(...selected.map((pivot) => pivot.confirmedAtCloseTime)),
    apexIndex,
    startWidth,
    currentWidth,
    ...(breakoutCloseTime !== undefined ? { breakoutCloseTime } : {}),
    ...(breakoutIndex !== undefined ? { breakoutIndex } : {}),
  }];
}

export function analyzeChartPatterns(
  context: AnalysisContext,
  policy: ChartPatternPolicy = DEFAULT_CHART_PATTERN_POLICY,
): EngineSnapshot<ChartPatternSnapshot> {
  validatePolicy(policy);
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  const structure = analyzeStructure(context, policy.pivotWindow);
  const regime = analyzeVolatilityRegime(context, policy.atrPeriod);
  const currentAtr = regime.payload?.atr ?? 0;
  const patterns = detectActionableChartPatterns(
    candles,
    structure.payload?.pivots ?? [],
    context.tickSize,
    currentAtr,
    policy,
  );
  const latestClose = candles.at(-1)?.close ?? 0;
  const tolerance = Math.max(
    context.tickSize * 5,
    Math.max(0, currentAtr) * policy.toleranceAtrFraction,
    latestClose * policy.toleranceMinBps / 10_000,
  );

  return buildSnapshot({
    engineId: "CHART_PATTERNS",
    engineVersion: "1.0.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: {
      ...policy,
      structureSnapshotId: structure.snapshotId,
      volatilitySnapshotId: regime.snapshotId,
    },
    payload: { atr: currentAtr, tolerance, patterns },
  });
}
