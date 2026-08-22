import { describe, expect, it } from "vitest";
import { createDemoFuturesAccount } from "@/features/futures-demo/demoFuturesEngine";
import { FUTURES_DEMO_BACKTEST_ASSUMPTIONS, readDemoPortfolio, validateAlertToolInput, validateIndicatorToolInput, validateScannerToolInput, validateStrategyToolInput } from "./adapters";

describe("Sidekick tool adapters", () => {
  it("validates all executable DSLs before they reach an engine", () => {
    expect(validateScannerToolInput({ timeframe: "4H", universe: "BINANCE_USDT_M", conditions: [{ type: "less_than", left: "RSI14", right: 70 }] }).ok).toBe(true);
    expect(validateStrategyToolInput({ version: 1, timeframe: "4H", entry: { all: [{ left: "EMA20", operator: "CROSS_ABOVE", right: "EMA50" }] }, risk: { stopLoss: "1*ATR14", takeProfit: "2*ATR14" } }).ok).toBe(true);
    expect(validateAlertToolInput({ symbol: "BTCUSDT", timeframe: "15M", conditions: [{ field: "CLOSE", operator: ">", value: 70000 }], trigger: "bar_close" }).ok).toBe(true);
    expect(validateIndicatorToolInput({ version: 1, name: "RSI divergence", expression: { kind: "indicator", name: "RSI", period: 14 }, plots: [{ name: "RSI" }] }).ok).toBe(true);
    expect(validateIndicatorToolInput({ version: 1, name: "unsafe", expression: { kind: "javascript", code: "fetch()" }, plots: [] }).ok).toBe(false);
  });

  it("only exposes Futures Demo portfolio metrics and fixed backtest assumptions", () => {
    const snapshot = readDemoPortfolio(createDemoFuturesAccount());
    expect(snapshot.source).toBe("FUTURES_DEMO");
    expect(snapshot.equity).toBe(10_000);
    expect(FUTURES_DEMO_BACKTEST_ASSUMPTIONS.lookahead).toBe("DISABLED");
  });
});
