import { fingerprint } from "@/core/fingerprint";
import type { StrategyFacts } from "./ruleEngine";
import {
  evaluateStrategyScript,
  maxStrategyCandlesAgo,
  strategyScriptHash,
  type StrategyFactHistoryFrame,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "./strategyScript";

export type StrategyTesterDirection = "LONG" | "SHORT";
export type StrategyTradeExitReason = "SCRIPT" | "MAX_BARS" | "END_OF_DATA";

export interface StrategyReplayBar {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface StrategyFactFrame {
  candleCutoff: number;
  facts: StrategyFacts;
  snapshotIds?: string[];
}

export interface StrategyTesterConfig {
  symbol: string;
  timeframe: string;
  direction: StrategyTesterDirection;
  entryScript: StrategyScript;
  exitScript?: StrategyScript;
  tradeCostPercentPerSide?: number;
  slippagePercentPerSide?: number;
  maxBarsInTrade?: number;
  initialEquity?: number;
  testStartCutoff?: number;
  closeOpenPositionAtEnd?: boolean;
}

export interface StrategyTesterTrade {
  direction: StrategyTesterDirection;
  signalCutoff: number;
  entryTime: number;
  entryPrice: number;
  exitSignalCutoff?: number;
  exitTime: number;
  exitPrice: number;
  exitReason: StrategyTradeExitReason;
  barsHeld: number;
  grossReturn: number;
  netReturn: number;
  pnl: number;
  entryEvaluationId: string;
  exitEvaluationId?: string;
}

export interface StrategyTesterResult {
  testerId: string;
  strategyConfigHash: string;
  symbol: string;
  timeframe: string;
  direction: StrategyTesterDirection;
  entryScriptHash: string;
  exitScriptHash?: string;
  dataHash: string;
  trades: StrategyTesterTrade[];
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  grossReturn: number;
  netReturn: number;
  endingEquity: number;
  maxDrawdown: number;
  evaluatedCutoffs: number;
  skippedEntrySignalsWithoutNextBar: number;
}

interface OpenTrade {
  signalCutoff: number;
  entryIndex: number;
  entryTime: number;
  entryPrice: number;
  entryEvaluationId: string;
}

function finitePositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive finite number`);
}

function finiteNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a non-negative finite number`);
}

function normalizedSnapshotIds(ids: readonly string[] | undefined): string[] {
  return [...new Set(ids ?? [])].map((id) => id.trim()).filter(Boolean).sort();
}

function validateBars(bars: readonly StrategyReplayBar[]): void {
  let previousCloseTime = -1;
  for (const bar of bars) {
    if (!Number.isSafeInteger(bar.openTime) || !Number.isSafeInteger(bar.closeTime) || bar.openTime < 0 || bar.closeTime <= bar.openTime) {
      throw new Error("Strategy Tester bars require valid increasing integer timestamps");
    }
    if (previousCloseTime >= 0 && bar.openTime <= previousCloseTime) {
      throw new Error("Strategy Tester next bar must open after the previous bar closes");
    }
    finitePositive(bar.open, "bar.open");
    finitePositive(bar.high, "bar.high");
    finitePositive(bar.low, "bar.low");
    finitePositive(bar.close, "bar.close");
    if (bar.high < Math.max(bar.open, bar.close, bar.low) || bar.low > Math.min(bar.open, bar.close, bar.high)) {
      throw new Error("Strategy Tester bar OHLC values are inconsistent");
    }
    if (bar.closeTime <= previousCloseTime) throw new Error("Strategy Tester bars must be strictly ordered by closeTime");
    previousCloseTime = bar.closeTime;
  }
}

function validateFrames(bars: readonly StrategyReplayBar[], frames: readonly StrategyFactFrame[]): Map<number, StrategyFactFrame> {
  const barCutoffs = new Set(bars.map((bar) => bar.closeTime));
  const byCutoff = new Map<number, StrategyFactFrame>();
  let previousCutoff = -1;
  for (const frame of frames) {
    if (!Number.isSafeInteger(frame.candleCutoff) || frame.candleCutoff <= 0) {
      throw new Error("Strategy Tester fact frames require a valid candleCutoff");
    }
    if (frame.candleCutoff <= previousCutoff) throw new Error("Strategy Tester fact frames must be strictly ordered by candleCutoff");
    if (!barCutoffs.has(frame.candleCutoff)) throw new Error(`Strategy Tester fact cutoff ${frame.candleCutoff} has no matching closed bar`);
    byCutoff.set(frame.candleCutoff, {
      ...frame,
      snapshotIds: normalizedSnapshotIds(frame.snapshotIds),
    });
    previousCutoff = frame.candleCutoff;
  }
  return byCutoff;
}

function assertScriptDirection(script: StrategyScript, direction: StrategyTesterDirection, role: "entry" | "exit"): void {
  if (role === "exit") return;
  if (script.entrySide !== "BOTH" && script.entrySide !== direction) {
    throw new Error(`Strategy Tester ${role} script side ${script.entrySide} is incompatible with ${direction}`);
  }
}

function executionPrice(open: number, direction: StrategyTesterDirection, isEntry: boolean, slippageFraction: number): number {
  const adverseSign = direction === "LONG"
    ? (isEntry ? 1 : -1)
    : (isEntry ? -1 : 1);
  return open * (1 + adverseSign * slippageFraction);
}

function tradeGrossReturn(direction: StrategyTesterDirection, entryPrice: number, exitPrice: number): number {
  return direction === "LONG"
    ? (exitPrice - entryPrice) / entryPrice
    : (entryPrice - exitPrice) / entryPrice;
}

function factHistoryBefore(
  bars: readonly StrategyReplayBar[],
  framesByCutoff: ReadonlyMap<number, StrategyFactFrame>,
  currentIndex: number,
  timeframe: string,
  maximumOffset: number,
): StrategyFactHistoryFrame[] {
  if (maximumOffset <= 0) return [];
  const start = Math.max(0, currentIndex - maximumOffset);
  return bars.slice(start, currentIndex).map((bar) => {
    const frame = framesByCutoff.get(bar.closeTime);
    return {
      timeframe,
      candleCutoff: bar.closeTime,
      facts: frame?.facts ?? {},
      snapshotIds: frame?.snapshotIds,
    };
  });
}

function makeEvaluation(
  script: StrategyScript,
  frame: StrategyFactFrame,
  symbol: string,
  timeframe: string,
  history: readonly StrategyFactHistoryFrame[],
): StrategyScriptEvaluation {
  return evaluateStrategyScript(script, frame.facts, {
    symbol,
    timeframe,
    candleCutoff: frame.candleCutoff,
    snapshotIds: frame.snapshotIds,
  }, history);
}

export function runStrategyTester(
  config: StrategyTesterConfig,
  bars: readonly StrategyReplayBar[],
  frames: readonly StrategyFactFrame[],
): StrategyTesterResult {
  const symbol = config.symbol.trim().toUpperCase();
  const timeframe = config.timeframe.trim();
  if (!symbol) throw new Error("Strategy Tester symbol is required");
  if (!timeframe) throw new Error("Strategy Tester timeframe is required");
  validateBars(bars);
  const framesByCutoff = validateFrames(bars, frames);
  assertScriptDirection(config.entryScript, config.direction, "entry");
  const maximumOffset = Math.max(
    maxStrategyCandlesAgo(config.entryScript),
    config.exitScript ? maxStrategyCandlesAgo(config.exitScript) : 0,
  );

  const tradeCostFraction = (config.tradeCostPercentPerSide ?? 0) / 100;
  const slippageFraction = (config.slippagePercentPerSide ?? 0) / 100;
  finiteNonNegative(tradeCostFraction, "tradeCostPercentPerSide");
  finiteNonNegative(slippageFraction, "slippagePercentPerSide");
  if (tradeCostFraction >= 1 || slippageFraction >= 1) throw new Error("Strategy Tester costs/slippage must be below 100% per side");

  const initialEquity = config.initialEquity ?? 10_000;
  finitePositive(initialEquity, "initialEquity");
  const maxBarsInTrade = config.maxBarsInTrade;
  if (maxBarsInTrade !== undefined && (!Number.isSafeInteger(maxBarsInTrade) || maxBarsInTrade < 1)) {
    throw new Error("maxBarsInTrade must be a positive safe integer");
  }
  const testStartCutoff = config.testStartCutoff;
  if (testStartCutoff !== undefined && (!Number.isSafeInteger(testStartCutoff) || testStartCutoff <= 0)) {
    throw new Error("testStartCutoff must be a positive safe integer");
  }

  const entryScriptHash = strategyScriptHash(config.entryScript);
  const exitScriptHash = config.exitScript ? strategyScriptHash(config.exitScript) : undefined;
  const strategyConfigHash = fingerprint({
    version: 1,
    direction: config.direction,
    entryScriptHash,
    exitScriptHash: exitScriptHash ?? null,
    tradeCostFraction,
    slippageFraction,
    maxBarsInTrade: maxBarsInTrade ?? null,
    initialEquity,
    closeOpenPositionAtEnd: config.closeOpenPositionAtEnd ?? true,
  });
  const dataHash = fingerprint({
    bars: bars.map((bar) => ({
      openTime: bar.openTime,
      closeTime: bar.closeTime,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    })),
    frames: frames.map((frame) => ({
      candleCutoff: frame.candleCutoff,
      facts: frame.facts,
      snapshotIds: normalizedSnapshotIds(frame.snapshotIds),
    })),
  });

  const testerId = fingerprint({
    version: 1,
    symbol,
    timeframe,
    strategyConfigHash,
    testStartCutoff: testStartCutoff ?? null,
    dataHash,
  });

  const trades: StrategyTesterTrade[] = [];
  let openTrade: OpenTrade | undefined;
  let evaluatedCutoffs = 0;
  let skippedEntrySignalsWithoutNextBar = 0;

  const closeTrade = (
    exitIndex: number,
    exitReason: StrategyTradeExitReason,
    exitSignalCutoff?: number,
    exitEvaluationId?: string,
  ) => {
    if (!openTrade) return;
    const exitBar = bars[exitIndex];
    const isEndOfData = exitReason === "END_OF_DATA";
    const rawExitPrice = isEndOfData ? exitBar.close : exitBar.open;
    const exitPrice = isEndOfData
      ? rawExitPrice
      : executionPrice(rawExitPrice, config.direction, false, slippageFraction);
    const grossReturn = tradeGrossReturn(config.direction, openTrade.entryPrice, exitPrice);
    const netReturn = grossReturn - tradeCostFraction * 2;
    trades.push({
      direction: config.direction,
      signalCutoff: openTrade.signalCutoff,
      entryTime: openTrade.entryTime,
      entryPrice: openTrade.entryPrice,
      exitSignalCutoff,
      exitTime: isEndOfData ? exitBar.closeTime : exitBar.openTime,
      exitPrice,
      exitReason,
      barsHeld: Math.max(1, exitIndex - openTrade.entryIndex + (isEndOfData ? 1 : 0)),
      grossReturn,
      netReturn,
      pnl: 0,
      entryEvaluationId: openTrade.entryEvaluationId,
      exitEvaluationId,
    });
    openTrade = undefined;
  };

  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index];
    if (testStartCutoff !== undefined && bar.closeTime < testStartCutoff) continue;
    const frame = framesByCutoff.get(bar.closeTime);
    if (!frame) continue;
    evaluatedCutoffs += 1;
    const history = factHistoryBefore(bars, framesByCutoff, index, timeframe, maximumOffset);

    if (openTrade) {
      const barsHeldOnClose = index - openTrade.entryIndex + 1;
      if (config.exitScript) {
        const exitEvaluation = makeEvaluation(config.exitScript, frame, symbol, timeframe, history);
        if (exitEvaluation.ready) {
          if (index + 1 < bars.length) {
            closeTrade(index + 1, "SCRIPT", bar.closeTime, exitEvaluation.evaluationId);
          }
          continue;
        }
      }
      if (maxBarsInTrade !== undefined && barsHeldOnClose >= maxBarsInTrade) {
        if (index + 1 < bars.length) closeTrade(index + 1, "MAX_BARS", bar.closeTime);
        continue;
      }
      continue;
    }

    const entryEvaluation = makeEvaluation(config.entryScript, frame, symbol, timeframe, history);
    if (!entryEvaluation.ready) continue;
    if (index + 1 >= bars.length) {
      skippedEntrySignalsWithoutNextBar += 1;
      continue;
    }
    const entryBar = bars[index + 1];
    openTrade = {
      signalCutoff: bar.closeTime,
      entryIndex: index + 1,
      entryTime: entryBar.openTime,
      entryPrice: executionPrice(entryBar.open, config.direction, true, slippageFraction),
      entryEvaluationId: entryEvaluation.evaluationId,
    };
  }

  if (openTrade && (config.closeOpenPositionAtEnd ?? true) && bars.length > 0) {
    closeTrade(bars.length - 1, "END_OF_DATA", bars.at(-1)!.closeTime);
  }

  let equity = initialEquity;
  let peakEquity = initialEquity;
  let maxDrawdown = 0;
  let wins = 0;
  let losses = 0;
  let grossReturn = 0;
  let netReturn = 0;
  for (const trade of trades) {
    const before = equity;
    const pnl = before * trade.netReturn;
    trade.pnl = pnl;
    equity += pnl;
    grossReturn += trade.grossReturn;
    netReturn += trade.netReturn;
    if (trade.netReturn > 0) wins += 1;
    else if (trade.netReturn < 0) losses += 1;
    peakEquity = Math.max(peakEquity, equity);
    if (peakEquity > 0) maxDrawdown = Math.max(maxDrawdown, (peakEquity - equity) / peakEquity);
  }

  return {
    testerId,
    strategyConfigHash,
    symbol,
    timeframe,
    direction: config.direction,
    entryScriptHash,
    exitScriptHash,
    dataHash,
    trades,
    totalTrades: trades.length,
    wins,
    losses,
    winRate: trades.length > 0 ? wins / trades.length : 0,
    grossReturn,
    netReturn,
    endingEquity: equity,
    maxDrawdown,
    evaluatedCutoffs,
    skippedEntrySignalsWithoutNextBar,
  };
}