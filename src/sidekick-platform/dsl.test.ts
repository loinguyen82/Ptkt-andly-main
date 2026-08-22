import { describe, expect, it } from "vitest";
import { validateAlertRule, validateIndicatorAst, validateScannerDsl, validateStrategyDsl } from "./dsl";

describe("Sidekick platform DSL contracts", () => {
  it("accepts a scanner rule for the full Binance USDT-M universe", () => {
    expect(validateScannerDsl({
      timeframe: "4h",
      universe: "BINANCE_USDT_M",
      conditions: [{ type: "cross_above", left: "CLOSE", right: "EMA50" }],
    }).universe).toBe("BINANCE_USDT_M");
  });

  it("rejects unsafe or unknown custom-indicator AST nodes", () => {
    expect(() => validateIndicatorAst({
      version: 1,
      name: "Injected",
      expression: { kind: "call", name: "fetch", args: [] },
      plots: [],
    })).toThrow();
    expect(() => validateIndicatorAst({
      version: 1,
      name: "Unsafe",
      expression: { kind: "network", value: 1 },
      plots: [],
    })).toThrow();
  });

  it("validates strategy risk and alert bar-close contracts", () => {
    expect(validateStrategyDsl({
      version: 1,
      timeframe: "15m",
      entry: { all: [{ left: "EMA20", operator: "CROSS_ABOVE", right: "EMA50" }] },
      risk: { stopLoss: "1 * ATR14", takeProfit: "2 * ATR14" },
    }).risk.takeProfit).toBe("2 * ATR14");
    expect(validateAlertRule({
      symbol: "BTCUSDT",
      timeframe: "4h",
      conditions: [{ field: "RSI14", operator: ">", value: 60 }],
      trigger: "bar_close",
    }).trigger).toBe("bar_close");
  });
});
