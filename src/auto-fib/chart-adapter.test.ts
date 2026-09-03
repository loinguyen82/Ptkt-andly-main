import { describe, expect, it, vi } from "vitest";
import type { IPriceLine, ISeriesApi } from "lightweight-charts";
import { createAutoFibChartAdapter } from "./chart-adapter";
import type { AutoFibSnapshot } from "./types";

const snapshot: AutoFibSnapshot = {
  snapshotId: "fib-snapshot",
  anchorVersion: 1,
  symbol: "BTCUSDT",
  timeframe: "1H",
  profile: { analysisType: "standard", profileVersion: "test" },
  input: "wick",
  orientation: "movement-direction",
  direction: "bullish",
  start: { index: 1, time: 1, price: 90, kind: "low", confirmedAtIndex: 1 },
  end: { index: 2, time: 2, price: 110, kind: "high", confirmedAtIndex: 2 },
  levels: [{ ratio: 0.5, rawPrice: 100, displayPrice: 100, role: "retracement" }],
  calculatedAt: 2,
  sourceBarCutoffIndex: 2,
  completionPolicyId: "test",
  completedAtIndex: 2,
};

describe("Auto Fib chart adapter", () => {
  it("removes existing Fib lines when the snapshot becomes unavailable even if ratios remain selected", () => {
    const priceLine = { applyOptions: vi.fn() } as unknown as IPriceLine;
    const createPriceLine = vi.fn(() => priceLine);
    const removePriceLine = vi.fn();
    const series = { createPriceLine, removePriceLine } as unknown as ISeriesApi<"Candlestick">;
    const adapter = createAutoFibChartAdapter(series);

    adapter.update(snapshot, [0.5]);
    expect(createPriceLine).toHaveBeenCalledTimes(1);

    adapter.update(null, [0.5]);

    expect(removePriceLine).toHaveBeenCalledTimes(1);
    expect(removePriceLine).toHaveBeenCalledWith(priceLine);
    expect(adapter.presentationHandles().size).toBe(0);
  });

  it("removes a stale selected ratio when the new snapshot no longer contains that level", () => {
    const priceLine = { applyOptions: vi.fn() } as unknown as IPriceLine;
    const createPriceLine = vi.fn(() => priceLine);
    const removePriceLine = vi.fn();
    const series = { createPriceLine, removePriceLine } as unknown as ISeriesApi<"Candlestick">;
    const adapter = createAutoFibChartAdapter(series);

    adapter.update(snapshot, [0.5]);
    expect(createPriceLine).toHaveBeenCalledTimes(1);

    adapter.update({ ...snapshot, snapshotId: "fib-snapshot-next", levels: [] }, [0.5]);

    expect(removePriceLine).toHaveBeenCalledTimes(1);
    expect(removePriceLine).toHaveBeenCalledWith(priceLine);
    expect(createPriceLine).toHaveBeenCalledTimes(1);
    expect(adapter.presentationHandles().size).toBe(0);
  });
});
