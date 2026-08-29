import { describe, expect, it } from "vitest";
import type { StrategyScript } from "./strategyScript";
import { runStrategyTester, type StrategyFactFrame, type StrategyReplayBar } from "./strategyTester";

const script = (id: string, fact: string, value: boolean, entrySide: StrategyScript["entrySide"] = "LONG"): StrategyScript => ({
  version: 1,
  id,
  name: id,
  mode: "ALL",
  entrySide,
  timeframePolicy: "PRIMARY",
  conditions: [{
    id: `${id}-condition`,
    label: fact,
    fact,
    operator: "EQ",
    value,
    required: true,
  }],
});

const bars: StrategyReplayBar[] = [
  { openTime: 100, closeTime: 199, open: 100, high: 102, low: 99, close: 101 },
  { openTime: 200, closeTime: 299, open: 102, high: 106, low: 101, close: 105 },
  { openTime: 300, closeTime: 399, open: 104, high: 105, low: 101, close: 102 },
  { openTime: 400, closeTime: 499, open: 101, high: 103, low: 98, close: 99 },
];

const frames = (entryCutoffs: number[], exitCutoffs: number[] = []): StrategyFactFrame[] => bars.map((bar) => ({
  candleCutoff: bar.closeTime,
  facts: {
    enter: entryCutoffs.includes(bar.closeTime),
    exit: exitCutoffs.includes(bar.closeTime),
  },
  snapshotIds: [`snapshot-${bar.closeTime}`],
}));

describe("Strategy Tester kernel", () => {
  it("executes entry and exit only on the next bar open after a closed-candle signal", () => {
    const result = runStrategyTester({
      symbol: "BTC/USDT",
      timeframe: "1H",
      direction: "LONG",
      entryScript: script("entry", "enter", true),
      exitScript: script("exit", "exit", true),
      closeOpenPositionAtEnd: false,
    }, bars, frames([199], [299]));

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({
      signalCutoff: 199,
      entryTime: 200,
      entryPrice: 102,
      exitSignalCutoff: 299,
      exitTime: 300,
      exitPrice: 104,
      exitReason: "SCRIPT",
      barsHeld: 1,
    });
    expect(result.trades[0].grossReturn).toBeCloseTo((104 - 102) / 102);
  });

  it("rejects overlapping replay bars so next-open execution cannot predate the signal cutoff", () => {
    const overlappingBars: StrategyReplayBar[] = [
      bars[0],
      { ...bars[1], openTime: 150 },
      bars[2],
    ];

    expect(() => runStrategyTester({
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "LONG",
      entryScript: script("entry", "enter", true),
    }, overlappingBars, [])).toThrow(/next bar must open after the previous bar closes/);
  });

  it("never enters from the final closed candle because no next bar open exists", () => {
    const result = runStrategyTester({
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "LONG",
      entryScript: script("entry", "enter", true),
    }, bars, frames([499]));

    expect(result.trades).toHaveLength(0);
    expect(result.skippedEntrySignalsWithoutNextBar).toBe(1);
  });

  it("treats missing required facts as UNKNOWN and does not create a trade", () => {
    const missingFrames: StrategyFactFrame[] = bars.map((bar) => ({
      candleCutoff: bar.closeTime,
      facts: {},
    }));
    const result = runStrategyTester({
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "LONG",
      entryScript: script("entry", "enter", true),
    }, bars, missingFrames);

    expect(result.totalTrades).toBe(0);
    expect(result.evaluatedCutoffs).toBe(bars.length);
  });

  it("replays sequence conditions at the exact candles-ago position without compressing missing frames", () => {
    const temporal: StrategyScript = {
      version: 1,
      id: "sequence",
      name: "Sequence",
      mode: "ALL",
      entrySide: "LONG",
      timeframePolicy: "PRIMARY",
      conditions: [
        { id: "past", label: "Past low", fact: "momentum", operator: "EQ", value: "LOW", candlesAgo: 2, required: true },
        { id: "now", label: "Current high", fact: "momentum", operator: "EQ", value: "HIGH", required: true },
      ],
    };
    const completeFrames: StrategyFactFrame[] = bars.map((bar) => ({
      candleCutoff: bar.closeTime,
      facts: { momentum: bar.closeTime === 199 ? "LOW" : bar.closeTime === 399 ? "HIGH" : "MID" },
      snapshotIds: [`snapshot-${bar.closeTime}`],
    }));
    const missingExactPast = completeFrames.filter((frame) => frame.candleCutoff !== 199);

    const pass = runStrategyTester({ symbol: "BTCUSDT", timeframe: "1H", direction: "LONG", entryScript: temporal }, bars, completeFrames);
    const failClosed = runStrategyTester({ symbol: "BTCUSDT", timeframe: "1H", direction: "LONG", entryScript: temporal }, bars, missingExactPast);

    expect(pass.trades).toHaveLength(1);
    expect(pass.trades[0]).toMatchObject({ signalCutoff: 399, entryTime: 400 });
    expect(failClosed.trades).toHaveLength(0);
  });

  it("applies adverse per-side slippage and round-trip trade cost deterministically", () => {
    const config = {
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "LONG" as const,
      entryScript: script("entry", "enter", true),
      exitScript: script("exit", "exit", true),
      tradeCostPercentPerSide: 0.1,
      slippagePercentPerSide: 0.5,
      initialEquity: 1_000,
      closeOpenPositionAtEnd: false,
    };
    const first = runStrategyTester(config, bars, frames([199], [299]));
    const second = runStrategyTester(config, bars, frames([199], [299]));

    const trade = first.trades[0];
    expect(trade.entryPrice).toBeCloseTo(102 * 1.005);
    expect(trade.exitPrice).toBeCloseTo(104 * 0.995);
    expect(trade.netReturn).toBeCloseTo(trade.grossReturn - 0.002);
    expect(first.endingEquity).toBeCloseTo(1_000 * (1 + trade.netReturn));
    expect(second.testerId).toBe(first.testerId);
    expect(second.strategyConfigHash).toBe(first.strategyConfigHash);
    expect(second.dataHash).toBe(first.dataHash);
    expect(second.trades[0].entryEvaluationId).toBe(trade.entryEvaluationId);
  });

  it("keeps the group-comparison config hash independent of symbol/data identity but sensitive to execution settings", () => {
    const baseConfig = {
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "LONG" as const,
      entryScript: script("entry", "enter", true),
      exitScript: script("exit", "exit", true),
      tradeCostPercentPerSide: 0.04,
      slippagePercentPerSide: 0.02,
      maxBarsInTrade: 2,
      initialEquity: 10_000,
      closeOpenPositionAtEnd: true,
    };
    const btc = runStrategyTester(baseConfig, bars, frames([199], [299]));
    const eth = runStrategyTester({ ...baseConfig, symbol: "ETHUSDT" }, bars, frames([199], [299]));
    const higherCost = runStrategyTester({ ...baseConfig, tradeCostPercentPerSide: 0.05 }, bars, frames([199], [299]));

    expect(eth.strategyConfigHash).toBe(btc.strategyConfigHash);
    expect(eth.testerId).not.toBe(btc.testerId);
    expect(higherCost.strategyConfigHash).not.toBe(btc.strategyConfigHash);
  });

  it("prevents scale-in while a position is open and supports bounded max-bars exits", () => {
    const result = runStrategyTester({
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "LONG",
      entryScript: script("entry", "enter", true),
      maxBarsInTrade: 2,
      closeOpenPositionAtEnd: false,
    }, bars, frames([199, 299, 399]));

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({
      signalCutoff: 199,
      entryTime: 200,
      exitSignalCutoff: 399,
      exitTime: 400,
      exitReason: "MAX_BARS",
    });
  });

  it("rejects fact frames that cannot be proven to belong to a closed replay bar", () => {
    expect(() => runStrategyTester({
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "LONG",
      entryScript: script("entry", "enter", true),
    }, bars, [{ candleCutoff: 250, facts: { enter: true } }])).toThrow(/no matching closed bar/);
  });

  it("rejects an incompatible entry side before replay", () => {
    expect(() => runStrategyTester({
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "SHORT",
      entryScript: script("entry", "enter", true, "LONG"),
    }, bars, frames([199]))).toThrow(/incompatible with SHORT/);
  });

  it("can isolate an out-of-sample test window without evaluating earlier cutoffs", () => {
    const result = runStrategyTester({
      symbol: "BTCUSDT",
      timeframe: "1H",
      direction: "LONG",
      entryScript: script("entry", "enter", true),
      maxBarsInTrade: 1,
      testStartCutoff: 299,
      closeOpenPositionAtEnd: false,
    }, bars, frames([199, 299]));

    expect(result.evaluatedCutoffs).toBe(3);
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0].signalCutoff).toBe(299);
  });
});