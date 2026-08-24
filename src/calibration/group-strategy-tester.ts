import type { StrategyTesterDirection, StrategyTesterResult } from "@/features/strategy/strategyTester";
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

export interface GroupBacktestCombination {
  symbol: string;
  timeframe: string;
  result: StrategyTesterResult;
}

export interface RankedGroupBacktestCombination {
  rank: number;
  symbol: string;
  timeframe: string;
  direction: StrategyTesterDirection;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netReturn: number;
  maxDrawdown: number;
  endingEquity: number;
  evaluatedCutoffs: number;
  skippedEntrySignalsWithoutNextBar: number;
  testerId: string;
  dataHash: string;
}

export interface GroupBacktestSummary {
  combinations: readonly RankedGroupBacktestCombination[];
  combinationCount: number;
  strategyConfigHash?: string;
  direction?: StrategyTesterDirection;
  entryScriptHash?: string;
  exitScriptHash?: string;
  totalTrades: number;
  totalWins: number;
  totalLosses: number;
  totalEvaluatedCutoffs: number;
  totalSkippedEntrySignalsWithoutNextBar: number;
  profitableCombinationCount: number;
  zeroTradeCombinationCount: number;
  weightedWinRate?: number;
  medianWinRate?: number;
  winRateSpread?: number;
  meanNetReturn?: number;
  medianNetReturn?: number;
  netReturnSpread?: number;
  meanMaxDrawdown?: number;
  worstMaxDrawdown?: number;
}

function finiteUnit(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1;
}

function finiteNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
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

function nonEmptyHash(value: string | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function sameOptionalHash(left: string | undefined, right: string | undefined): boolean {
  return (left ?? null) === (right ?? null);
}

function validateBacktestCombination(combination: GroupBacktestCombination): void {
  const symbol = combination.symbol.trim().toUpperCase();
  const timeframe = combination.timeframe.trim();
  const result = combination.result;
  if (!symbol || !timeframe) throw new Error("Group backtest combination identity is invalid");
  if (result.symbol !== symbol || result.timeframe !== timeframe) {
    throw new Error("Group backtest combination does not match Strategy Tester provenance");
  }
  if (!nonEmptyHash(result.testerId) || !nonEmptyHash(result.strategyConfigHash) || !nonEmptyHash(result.entryScriptHash) || !nonEmptyHash(result.dataHash)) {
    throw new Error("Group backtest provenance hashes are incomplete");
  }
  if (result.exitScriptHash !== undefined && !nonEmptyHash(result.exitScriptHash)) {
    throw new Error("Group backtest exit script hash is invalid");
  }
  if (!Number.isSafeInteger(result.totalTrades) || result.totalTrades < 0 || result.trades.length !== result.totalTrades) {
    throw new Error("Group backtest trade count is invalid");
  }
  if (!Number.isSafeInteger(result.wins) || result.wins < 0 || !Number.isSafeInteger(result.losses) || result.losses < 0) {
    throw new Error("Group backtest win/loss counts are invalid");
  }
  if (result.wins + result.losses > result.totalTrades) throw new Error("Group backtest win/loss counts exceed total trades");
  if (!finiteUnit(result.winRate)) throw new Error("Group backtest win rate is invalid");
  const expectedWinRate = result.totalTrades > 0 ? result.wins / result.totalTrades : 0;
  if (Math.abs(result.winRate - expectedWinRate) > 1e-12) throw new Error("Group backtest win rate does not match trade counts");
  if (!Number.isFinite(result.netReturn) || !Number.isFinite(result.endingEquity) || !finiteNonNegative(result.maxDrawdown)) {
    throw new Error("Group backtest performance metrics are invalid");
  }
  if (!Number.isSafeInteger(result.evaluatedCutoffs) || result.evaluatedCutoffs < 0) {
    throw new Error("Group backtest evaluated cutoff count is invalid");
  }
  if (!Number.isSafeInteger(result.skippedEntrySignalsWithoutNextBar) || result.skippedEntrySignalsWithoutNextBar < 0) {
    throw new Error("Group backtest skipped-signal count is invalid");
  }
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

/**
 * Aggregates already-computed deterministic Strategy Tester results across
 * symbol/timeframe combinations. This is deliberately not a second replay
 * engine: callers must run each member through the protected Strategy Tester
 * first. Members are comparable only when the execution/script config hash,
 * direction and script hashes are identical. Candles and trades are never
 * pooled across members.
 */
export function summarizeGroupBacktestResults(input: readonly GroupBacktestCombination[]): GroupBacktestSummary {
  const identities = new Set<string>();
  let expectedConfigHash: string | undefined;
  let expectedDirection: StrategyTesterDirection | undefined;
  let expectedEntryScriptHash: string | undefined;
  let expectedExitScriptHash: string | undefined;

  for (const combination of input) {
    validateBacktestCombination(combination);
    const symbol = combination.symbol.trim().toUpperCase();
    const timeframe = combination.timeframe.trim();
    const identity = `${symbol}\u0000${timeframe}`;
    if (identities.has(identity)) throw new Error("Duplicate group backtest combination");
    identities.add(identity);

    const result = combination.result;
    if (expectedConfigHash === undefined) {
      expectedConfigHash = result.strategyConfigHash;
      expectedDirection = result.direction;
      expectedEntryScriptHash = result.entryScriptHash;
      expectedExitScriptHash = result.exitScriptHash;
      continue;
    }
    if (result.strategyConfigHash !== expectedConfigHash) throw new Error("Group backtest members use different Strategy Tester execution configs");
    if (result.direction !== expectedDirection) throw new Error("Group backtest members use different directions");
    if (result.entryScriptHash !== expectedEntryScriptHash || !sameOptionalHash(result.exitScriptHash, expectedExitScriptHash)) {
      throw new Error("Group backtest members use different strategy scripts");
    }
  }

  const rows: RankedGroupBacktestCombination[] = input.map((combination) => ({
    rank: 0,
    symbol: combination.symbol.trim().toUpperCase(),
    timeframe: combination.timeframe.trim(),
    direction: combination.result.direction,
    totalTrades: combination.result.totalTrades,
    wins: combination.result.wins,
    losses: combination.result.losses,
    winRate: combination.result.winRate,
    netReturn: combination.result.netReturn,
    maxDrawdown: combination.result.maxDrawdown,
    endingEquity: combination.result.endingEquity,
    evaluatedCutoffs: combination.result.evaluatedCutoffs,
    skippedEntrySignalsWithoutNextBar: combination.result.skippedEntrySignalsWithoutNextBar,
    testerId: combination.result.testerId,
    dataHash: combination.result.dataHash,
  }));

  rows.sort((left, right) => {
    if (left.totalTrades !== right.totalTrades) return right.totalTrades - left.totalTrades;
    if (left.evaluatedCutoffs !== right.evaluatedCutoffs) return right.evaluatedCutoffs - left.evaluatedCutoffs;
    if (left.netReturn !== right.netReturn) return right.netReturn - left.netReturn;
    if (left.maxDrawdown !== right.maxDrawdown) return left.maxDrawdown - right.maxDrawdown;
    return left.symbol.localeCompare(right.symbol) || left.timeframe.localeCompare(right.timeframe);
  });

  const combinations = rows.map((row, index) => ({ ...row, rank: index + 1 }));
  const totalTrades = combinations.reduce((sum, row) => sum + row.totalTrades, 0);
  const winRates = combinations.filter((row) => row.totalTrades > 0).map((row) => row.winRate);
  const netReturns = combinations.map((row) => row.netReturn);
  const drawdowns = combinations.map((row) => row.maxDrawdown);

  return {
    combinations,
    combinationCount: combinations.length,
    strategyConfigHash: expectedConfigHash,
    direction: expectedDirection,
    entryScriptHash: expectedEntryScriptHash,
    exitScriptHash: expectedExitScriptHash,
    totalTrades,
    totalWins: combinations.reduce((sum, row) => sum + row.wins, 0),
    totalLosses: combinations.reduce((sum, row) => sum + row.losses, 0),
    totalEvaluatedCutoffs: combinations.reduce((sum, row) => sum + row.evaluatedCutoffs, 0),
    totalSkippedEntrySignalsWithoutNextBar: combinations.reduce((sum, row) => sum + row.skippedEntrySignalsWithoutNextBar, 0),
    profitableCombinationCount: combinations.filter((row) => row.netReturn > 0).length,
    zeroTradeCombinationCount: combinations.filter((row) => row.totalTrades === 0).length,
    weightedWinRate: totalTrades > 0
      ? combinations.reduce((sum, row) => sum + row.wins, 0) / totalTrades
      : undefined,
    medianWinRate: median(winRates),
    winRateSpread: winRates.length > 1 ? Math.max(...winRates) - Math.min(...winRates) : undefined,
    meanNetReturn: netReturns.length ? netReturns.reduce((sum, value) => sum + value, 0) / netReturns.length : undefined,
    medianNetReturn: median(netReturns),
    netReturnSpread: netReturns.length > 1 ? Math.max(...netReturns) - Math.min(...netReturns) : undefined,
    meanMaxDrawdown: drawdowns.length ? drawdowns.reduce((sum, value) => sum + value, 0) / drawdowns.length : undefined,
    worstMaxDrawdown: drawdowns.length ? Math.max(...drawdowns) : undefined,
  };
}