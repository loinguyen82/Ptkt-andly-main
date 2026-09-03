import { describe, expect, it, vi } from "vitest";
import type { IChartApi } from "lightweight-charts";
import type { Candle } from "./types";
import { IchimokuRuleEngine } from "./engine";
import { createFullIchimokuChartAdapter } from "./chart-adapter";

function candles(count: number): Candle[] {
  return Array.from({ length: count }, (_, index) => ({
    symbol: "BTCUSDT",
    timeframe: "1H",
    openTime: index * 3_600_000,
    closeTime: (index + 1) * 3_600_000 - 1,
    open: 100 + index,
    high: 102 + index,
    low: 99 + index,
    close: 101 + index,
    isClosed: true,
  }));
}

function chartHarness() {
  const lineSeries = Array.from({ length: 5 }, () => ({
    applyOptions: vi.fn(),
    setData: vi.fn(),
  }));
  let nextSeries = 0;
  const chart = {
    addSeries: vi.fn(() => lineSeries[nextSeries++]!),
    removeSeries: vi.fn(),
  } as unknown as IChartApi;
  return { chart, lineSeries };
}

describe("full Ichimoku chart adapter", () => {
  it("keeps projected Senkou data beyond the latest candle", () => {
    const { chart, lineSeries } = chartHarness();
    const input = candles(80);
    const snapshot = new IchimokuRuleEngine().analyze({ candles: input, generatedAt: 1 });
    const adapter = createFullIchimokuChartAdapter(chart);

    adapter.update(input, snapshot);

    const senkouAData = lineSeries[2]!.setData.mock.calls.at(-1)?.[0] as Array<{ time: number; value: number }>;
    expect(senkouAData.at(-1)?.time).toBe(105 * 3_600);
    expect(senkouAData.at(-1)?.time).toBeGreaterThan(input.at(-1)!.openTime / 1_000);
  });

  it("exposes the current Kumo as a composite presentation handle", () => {
    const { chart, lineSeries } = chartHarness();
    const input = candles(80);
    const snapshot = new IchimokuRuleEngine().analyze({ candles: input, generatedAt: 1 });
    const adapter = createFullIchimokuChartAdapter(chart);

    adapter.update(input, snapshot);

    const handle = adapter.presentationHandles().get("ichimoku:1H:KumoCurrent");
    expect(handle).toBeDefined();
    if (!handle) throw new Error("Missing Kumo presentation handle");

    handle.emphasize();
    expect(lineSeries[2]!.applyOptions).toHaveBeenLastCalledWith({ color: "#f8fafc", lineWidth: 3 });
    expect(lineSeries[3]!.applyOptions).toHaveBeenLastCalledWith({ color: "#f8fafc", lineWidth: 3 });

    handle.dim();
    expect(lineSeries[2]!.applyOptions).toHaveBeenLastCalledWith({ color: "#475569", lineWidth: 1 });
    expect(lineSeries[3]!.applyOptions).toHaveBeenLastCalledWith({ color: "#475569", lineWidth: 1 });

    handle.reset();
    expect(lineSeries[2]!.applyOptions).toHaveBeenLastCalledWith({ color: "#22c55e", lineWidth: 1 });
    expect(lineSeries[3]!.applyOptions).toHaveBeenLastCalledWith({ color: "#ef4444", lineWidth: 1 });
  });
});
