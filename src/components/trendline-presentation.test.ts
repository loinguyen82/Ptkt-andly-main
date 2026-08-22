import { describe, expect, it, vi } from "vitest";
import { SafeRendererPresentationBridge } from "@/presentation/renderer-presentation-bridge";

describe("trendline chart presentation", () => {
  it("emphasizes the original rendered trendline instead of requiring a duplicate reference", () => {
    const series = { applyOptions: vi.fn() };
    const bridge = new SafeRendererPresentationBridge(new Map([["trendline:1H:line-1", {
      emphasize: () => series.applyOptions({ lineWidth: 4, color: "#f8fafc" }),
      dim: () => series.applyOptions({ lineWidth: 1, color: "#475569" }),
      reset: () => series.applyOptions({ lineWidth: 2, color: "#22c55e" }),
    }]]));

    expect(bridge.emphasize("trendline:1H:line-1")).toBe(true);
    expect(series.applyOptions).toHaveBeenCalledWith({ lineWidth: 4, color: "#f8fafc" });
  });
});
