import { describe, expect, it, vi } from "vitest";
import type { IPriceLine, ISeriesApi } from "lightweight-charts";
import { createPivotChartAdapter } from "./chart-adapter";
import { DEFAULT_PIVOT_SETTINGS } from "./default-settings";

const pivotOnlySettings = {
  ...DEFAULT_PIVOT_SETTINGS,
  showR1: false,
  showR2: false,
  showR3: false,
  showR4: false,
  showS1: false,
  showS2: false,
  showS3: false,
  showS4: false,
};

describe("pivot chart adapter visibility", () => {
  it("does not re-enable price labels after hide/show when labels are disabled", () => {
    const applyOptions = vi.fn();
    const priceLine = { applyOptions } as unknown as IPriceLine;
    const createPriceLine = vi.fn((_options: unknown) => priceLine);
    const removePriceLine = vi.fn();
    const candleSeries = { createPriceLine, removePriceLine } as unknown as ISeriesApi<"Candlestick">;
    const adapter = createPivotChartAdapter(candleSeries);

    adapter.mount();
    adapter.update([{
      timeMs: 1,
      effectivePeriodId: "2026-09-02",
      p: 100,
      r1: 110,
      s1: 90,
    }], {
      ...pivotOnlySettings,
      showPriceLabels: false,
    });

    expect(createPriceLine).toHaveBeenCalledTimes(1);
    expect(createPriceLine.mock.calls[0][0]).toMatchObject({
      axisLabelVisible: false,
      title: "",
    });

    adapter.setVisible(false);
    adapter.setVisible(true);

    expect(applyOptions).toHaveBeenLastCalledWith({
      lineVisible: true,
      axisLabelVisible: false,
    });
  });

  it("removes the prior Pivot instead of carrying it across a missing current period", () => {
    const priceLine = { applyOptions: vi.fn() } as unknown as IPriceLine;
    const createPriceLine = vi.fn((_options: unknown) => priceLine);
    const removePriceLine = vi.fn();
    const candleSeries = { createPriceLine, removePriceLine } as unknown as ISeriesApi<"Candlestick">;
    const adapter = createPivotChartAdapter(candleSeries);

    adapter.mount();
    const prior = {
      timeMs: 1,
      effectivePeriodId: "2026-09-02",
      p: 100,
      r1: 110,
      s1: 90,
    };
    adapter.update([prior], pivotOnlySettings);
    expect(createPriceLine).toHaveBeenCalledTimes(1);

    adapter.update([prior, null], pivotOnlySettings);

    expect(removePriceLine).toHaveBeenCalledTimes(1);
    expect(removePriceLine).toHaveBeenCalledWith(priceLine);
    expect(adapter.presentationHandles().size).toBe(0);
  });
});
