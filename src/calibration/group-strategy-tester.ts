import type { WalkForwardResult } from "./walk-forward";

export interface GroupStrategyCombination {
  symbol: string;
  timeframe: string;
  result: WalkForwardResult;
}

export interface RankedGroupStrategyCombination {
  rank: number;
  symbol: string;
  timeframe: string;
  sampleCount: number;
  evaluatedWindowCount: number;
  resolvedCount: number;
  observedHitRate?: number;
  reliabilityError: number;
  confidenceIntervalWidth: number;
  gateAllowed: boolean;
  gateReason?: string;
}

export interface GroupStrategySummary {
  combinations: readonly RankedGroupStrategyCombination[];
  combinationCount: number;
  totalSamples: number;
  totalEvaluatedWindows: number;
  totalResolved: number;
  gateAllowedCount: number;
  weightedObservedHitRate?: number;
  medianObservedHitRate?: number;
  hitRateSpread?: number;
  meanReliabilityError?: number;
}

function finiteUnit(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1;
}

function median(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

function validateCombination(combination: GroupStrategyCombination): void {
  if (!combination.symbol.trim() || !combination.timeframe.trim()) throw new Error("Group strategy combination identity is invalid");
  const report = combination.result.report;
  if (report.segment.symbol !== combination.symbol || report.segment.timeframe !== combination.timeframe) {
    throw new Error("Group strategy combination does not match calibration report provenance");
  }
  if (!Number.isInteger(report.sampleCount) || report.sampleCount < 0) throw new Error("Group strategy sample count is invalid");
  if (!finiteUnit(report.reliabilityError) || !finiteUnit(report.confidenceIntervalWidth)) throw new Error("Group strategy calibration metrics are invalid");
  if (report.observedHitRate !== undefined && !finiteUnit(report.observedHitRate)) throw new Error("Group strategy hit rate is invalid");
}

/**
 * TrendSpider-style Group Strategy Tester summary for our protected walk-forward
 * pipeline. Each symbol/timeframe is still replayed independently; this layer
 * only ranks and aggregates the resulting OOS reports. It never pools candles,
 * changes engine settings, or turns a weak member into an actionable signal.
 */
export function summarizeGroupStrategyResults(input: readonly GroupStrategyCombination[]): GroupStrategySummary {
  const identities = new Set<string>();
  input.forEach((combination) => {
    validateCombination(combination);
    const identity = `${combination.symbol}\u0000${combination.timeframe}`;
    if (identities.has(identity)) throw new Error("Duplicate group strategy combination");
    identities.add(identity);
  });

  const rows: RankedGroupStrategyCombination[] = input.map((combination) => {
    const report = combination.result.report;
    const walkForward = report.walkForward;
    return {
      rank: 0,
      symbol: combination.symbol,
      timeframe: combination.timeframe,
      sampleCount: report.sampleCount,
      evaluatedWindowCount: walkForward?.evaluatedWindowCount ?? 0,
      resolvedCount: walkForward?.resolvedCount ?? report.sampleCount,
      observedHitRate: report.observedHitRate,
      reliabilityError: report.reliabilityError,
      confidenceIntervalWidth: report.confidenceIntervalWidth,
      gateAllowed: combination.result.gate.allowed,
      gateReason: combination.result.gate.reason,
    };
  });

  rows.sort((left, right) => {
    if (left.gateAllowed !== right.gateAllowed) return left.gateAllowed ? -1 : 1;
    if (left.sampleCount !== right.sampleCount) return right.sampleCount - left.sampleCount;
    const leftHit = left.observedHitRate ?? -1;
    const rightHit = right.observedHitRate ?? -1;
    if (leftHit !== rightHit) return rightHit - leftHit;
    if (left.reliabilityError !== right.reliabilityError) return left.reliabilityError - right.reliabilityError;
    return left.symbol.localeCompare(right.symbol) || left.timeframe.localeCompare(right.timeframe);
  });

  const combinations: RankedGroupStrategyCombination[] = rows.map((row, index) => ({ ...row, rank: index + 1 }));
  const totalHitSamples = combinations.reduce(
    (sum, row) => finiteUnit(row.observedHitRate) ? sum + row.sampleCount : sum,
    0,
  );
  const weightedObservedHitRate = totalHitSamples > 0
    ? combinations.reduce(
      (sum, row) => finiteUnit(row.observedHitRate) ? sum + row.observedHitRate * row.sampleCount : sum,
      0,
    ) / totalHitSamples
    : undefined;
  const hitRates = combinations.flatMap((row) => finiteUnit(row.observedHitRate) ? [row.observedHitRate] : []);
  const reliabilityRows = combinations.filter((row) => row.sampleCount > 0);

  return {
    combinations,
    combinationCount: combinations.length,
    totalSamples: combinations.reduce((sum, row) => sum + row.sampleCount, 0),
    totalEvaluatedWindows: combinations.reduce((sum, row) => sum + row.evaluatedWindowCount, 0),
    totalResolved: combinations.reduce((sum, row) => sum + row.resolvedCount, 0),
    gateAllowedCount: combinations.filter((row) => row.gateAllowed).length,
    weightedObservedHitRate,
    medianObservedHitRate: median(hitRates),
    hitRateSpread: hitRates.length > 1 ? Math.max(...hitRates) - Math.min(...hitRates) : undefined,
    meanReliabilityError: reliabilityRows.length
      ? reliabilityRows.reduce((sum, row) => sum + row.reliabilityError, 0) / reliabilityRows.length
      : undefined,
  };
}
