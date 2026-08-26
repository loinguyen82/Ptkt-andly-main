import { describe, expect, it } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { createMarketSeriesKey, type MarketSeriesSnapshot } from "@/features/market/market-data-store";
import { createDemoFuturesAccount } from "@/features/futures-demo/demoFuturesEngine";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { FOUR_TAB_STRATEGY_FACTS } from "./fourTabStrategyFacts";
import type { StrategyScript } from "./strategyScript";
import {
  armPaperStrategyBot,
  evaluatePaperStrategyBotAtClose,
  exactNextPrimaryRunningOpen,
  executePaperStrategyBotPendingAtNextOpen,
} from "./paperStrategyBot";

function cluster(id: string, low: number, high: number): LevelCluster {
  return {
    id,
    zone: { low, high },
    members: [],
    independentSourceCount: 2,
    strengthScore: 0.8,
  };
}

function snapshot(cutoff: number, direction: "BULLISH" | "BEARISH" = "BULLISH"): FourTabAnalysisSnapshot {
  return {
    snapshotId: `four-tab-${cutoff}`,
    symbol: "BTC/USDT",
    primaryTimeframe: "4H",
    asOfCloseTime: cutoff,
    engineSnapshotIds: { STRUCTURE: `structure-${cutoff}`, AUTO_FIB: `fib-${cutoff}` },
    dataCoverage: {
      availableTimeframes: ["1H", "4H", "1D"],
      missingTimeframes: [],
      sourceCutoffs: { "1H": cutoff - 100, "4H": cutoff, "1D": cutoff - 200 },
      mtfContext: { lowerTiming: "AVAILABLE", higherRegime: "AVAILABLE", counterTrend: false },
      label: "ĐẦY ĐỦ",
    },
    directionStructure: {
      label: direction === "BULLISH" ? "Bullish" : "Bearish",
      direction,
      reason: "confirmed",
      latestEvent: "BOS_CONFIRMED",
    },
    priceMap: {
      checkpoint: cluster("entry", 100, 101),
      targetX: cluster("target", 110, 111),
      invalidation: cluster("stop", 95, 96),
      obstacleCount: 0,
    },
    participationLiquidity: {
      label: "STRONG",
      reason: "volume confirms",
      partial: false,
      breakoutQuality: "HIGH",
      sweepCount: 0,
    },
    decisionScenario: {
      state: "CONFIRMED",
      direction,
      confidence: "Khá",
    },
  };
}

function candle(
  openTime: number,
  closeTime: number,
  open: number,
  close = open,
  isClosed = true,
): BinanceFuturesKline {
  return {
    openTime,
    closeTime,
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
    volume: 100,
    isClosed,
  };
}

function series(
  closed: readonly BinanceFuturesKline[],
  running?: BinanceFuturesKline,
): MarketSeriesSnapshot {
  return {
    key: createMarketSeriesKey("BTCUSDT", "4h"),
    closed,
    running,
    status: "ready",
    isRefreshing: false,
    retainedLimit: closed.length,
    revision: 1,
    historyRevision: 1,
  };
}

function directionScript(id: string, direction: "BULLISH" | "BEARISH", side: "LONG" | "SHORT" | "BOTH"): StrategyScript {
  return {
    version: 1,
    id,
    name: id,
    mode: "ALL",
    entrySide: side,
    timeframePolicy: "PRIMARY",
    conditions: [{
      id: `${id}-direction`,
      label: `Scenario ${direction}`,
      fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
      operator: "EQ",
      value: direction,
      required: true,
    }],
  };
}

function armWithExit() {
  const entry = directionScript("entry-long", "BULLISH", "LONG");
  const exit = directionScript("exit-long", "BEARISH", "BOTH");
  const baselineSnapshot = snapshot(1_000, "BULLISH");
  const baselineSeries = series([candle(0, 1_000, 100, 103)]);
  return {
    entry,
    exit,
    ...armPaperStrategyBot({
      name: "BTC 4H paper bot",
      symbol: "BTC/USDT",
      timeframe: "4H",
      direction: "LONG",
      entryScript: entry,
      exitScript: exit,
      marginMode: "ISOLATED",
      leverage: 2,
      margin: 100,
    }, baselineSnapshot, baselineSeries),
  };
}

describe("saved Strategy Script paper bot core", () => {
  it("arms from an exact closed candle, snapshots scripts, and does not act on the baseline", () => {
    const result = armWithExit();
    result.entry.conditions[0].value = "BEARISH";
    expect(result.bot.entryScript.conditions[0].value).toBe("BULLISH");
    expect(result.state.lastEvaluatedCutoff).toBe(1_000);
    expect(result.state.pending).toBeUndefined();
    expect(result.baseline.ready).toBe(true);
  });

  it("fails closed when the current Four-Tab cutoff has no exact closed primary candle", () => {
    const { bot, state } = armWithExit();
    const account = createDemoFuturesAccount();
    const result = evaluatePaperStrategyBotAtClose(
      bot,
      state,
      snapshot(2_000),
      series([candle(0, 1_000, 100, 103), candle(1_001, 1_999, 103, 104)]),
      account,
    );
    expect(result.waitingForExactClosedCandle).toBe(true);
    expect(result.state).toBe(state);
    expect(result.event).toBeUndefined();
  });

  it("creates one entry signal per new closed cutoff and executes only at the exact next running bar open", () => {
    const { bot, state } = armWithExit();
    const account = createDemoFuturesAccount();
    const signalSeries = series([
      candle(0, 1_000, 100, 103),
      candle(1_001, 2_000, 103, 104),
    ]);
    const signaled = evaluatePaperStrategyBotAtClose(bot, state, snapshot(2_000), signalSeries, account);
    expect(signaled.event?.type).toBe("ENTRY_SIGNAL");
    expect(signaled.state.pending?.signalCutoff).toBe(2_000);

    const duplicate = evaluatePaperStrategyBotAtClose(bot, signaled.state, snapshot(2_000), signalSeries, account);
    expect(duplicate.event).toBeUndefined();
    expect(duplicate.state.pending?.evaluationId).toBe(signaled.state.pending?.evaluationId);

    const executionSeries = series(signalSeries.closed, candle(2_001, 3_000, 105, 108, false));
    expect(exactNextPrimaryRunningOpen(2_000, executionSeries)).toEqual({ openTime: 2_001, open: 105 });
    const executed = executePaperStrategyBotPendingAtNextOpen(bot, signaled.state, executionSeries, account);
    expect(executed.event).toMatchObject({
      type: "ENTRY_EXECUTED",
      signalCutoff: 2_000,
      executionOpenTime: 2_001,
      executionPrice: 105,
    });
    expect(executed.state.pending).toBeUndefined();
    expect(executed.state.positionId).toBeTruthy();
    expect(executed.account.positions).toHaveLength(1);
    expect(executed.account.positions[0]).toMatchObject({
      id: executed.state.positionId,
      symbol: "BTCUSDT",
      side: "LONG",
      entryPrice: 105,
      openedAt: 2_001,
    });
  });

  it("never substitutes an adjacent or already-closed next candle and records the missed forward boundary", () => {
    const { bot, state } = armWithExit();
    const account = createDemoFuturesAccount();
    const signalSeries = series([
      candle(0, 1_000, 100, 103),
      candle(1_001, 2_000, 103, 104),
    ]);
    const signaled = evaluatePaperStrategyBotAtClose(bot, state, snapshot(2_000), signalSeries, account);
    const missedSeries = series([
      ...signalSeries.closed,
      candle(2_001, 3_000, 105, 106),
    ], candle(3_001, 4_000, 999, 999, false));
    expect(exactNextPrimaryRunningOpen(2_000, missedSeries)).toBeUndefined();
    const missed = executePaperStrategyBotPendingAtNextOpen(bot, signaled.state, missedSeries, account);
    expect(missed.event?.type).toBe("MISSED_NEXT_OPEN");
    expect(missed.account).toBe(account);
    expect(missed.state.pending).toBeUndefined();
    expect(missed.state.positionId).toBeUndefined();
  });

  it("evaluates the saved exit script at close and closes only the bot-owned position at the following exact open", () => {
    const { bot, state } = armWithExit();
    const initial = createDemoFuturesAccount();
    const entrySignalSeries = series([
      candle(0, 1_000, 100, 103),
      candle(1_001, 2_000, 103, 104),
    ]);
    const entrySignal = evaluatePaperStrategyBotAtClose(bot, state, snapshot(2_000), entrySignalSeries, initial);
    const entry = executePaperStrategyBotPendingAtNextOpen(
      bot,
      entrySignal.state,
      series(entrySignalSeries.closed, candle(2_001, 3_000, 105, 108, false)),
      initial,
    );
    const positionId = entry.state.positionId!;

    const exitSignalSeries = series([
      ...entrySignalSeries.closed,
      candle(2_001, 3_000, 105, 108),
    ]);
    const exitSignal = evaluatePaperStrategyBotAtClose(
      bot,
      entry.state,
      snapshot(3_000, "BEARISH"),
      exitSignalSeries,
      entry.account,
    );
    expect(exitSignal.event?.type).toBe("EXIT_SIGNAL");

    const exited = executePaperStrategyBotPendingAtNextOpen(
      bot,
      exitSignal.state,
      series(exitSignalSeries.closed, candle(3_001, 4_000, 110, 109, false)),
      entry.account,
    );
    expect(exited.event).toMatchObject({
      type: "EXIT_EXECUTED",
      positionId,
      executionOpenTime: 3_001,
      executionPrice: 110,
    });
    expect(exited.state.positionId).toBeUndefined();
    expect(exited.account.positions).toHaveLength(0);
    expect(exited.account.trades[0]).toMatchObject({
      positionId,
      exitPrice: 110,
      closedAt: 3_001,
    });
  });

  it("rejects a mutated armed script snapshot before it can evaluate or trade", () => {
    const { bot, state } = armWithExit();
    bot.entryScript.conditions[0].value = "BEARISH";
    expect(() => evaluatePaperStrategyBotAtClose(
      bot,
      state,
      snapshot(2_000),
      series([candle(0, 1_000, 100, 103), candle(1_001, 2_000, 103, 104)]),
      createDemoFuturesAccount(),
    )).toThrow("entry script snapshot hash mismatch");
  });
});
