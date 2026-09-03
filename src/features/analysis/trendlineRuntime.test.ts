import { describe, expect, it } from "vitest";
import type { EngineInput } from "@/spidertrend-auto-trendline";
import { analyzeTrendlineRuntime } from "./trendlineRuntime";

function input(closedCount = 1): EngineInput {
  return {
    symbol: "BTCUSDT",
    timeframe: "1H",
    tickSize: 0.1,
    candles: Array.from({ length: closedCount + 1 }, (_, index) => ({ time: index, open: 100, high: 101, low: 99, close: 100, volume: 10, closed: index < closedCount })),
    drawingInput: "WICK",
  };
}

describe("Trendline V2-first runtime", () => {
  it("uses only closed candles and keeps valid V2 emptiness without falling back", () => {
    const output = analyzeTrendlineRuntime({ input: input(21), maxRuntimeMs: 1_000 });

    expect(output.engineVersion).toBe("V2");
    expect(output.diagnostics.candleCount).toBe(21);
    expect(output.diagnostics.warnings).toContain("V2_NO_CONFIRMED_LINES");
  });

  it("gives not-ready outputs distinct identities when effective V2 configuration changes", () => {
    const enhanced = analyzeTrendlineRuntime({
      input: { ...input(5), settings: { hlLength: 3 } },
    });
    const original = analyzeTrendlineRuntime({
      input: { ...input(5), settings: { hlLength: 13 } },
    });

    expect(enhanced.diagnostics.warnings).toContain("V2_NOT_READY");
    expect(original.diagnostics.warnings).toContain("V2_NOT_READY");
    expect(enhanced.snapshotId).not.toBe(original.snapshotId);
  });

  it("passes the configured H/L base-point distance into the V2 profile", () => {
    let observedHlLength: number | undefined;
    const configured = {
      ...input(21),
      settings: { hlLength: 3 },
    };
    const output = analyzeTrendlineRuntime({
      input: configured,
      v2Analyzer: (_candles, _window, profile) => {
        observedHlLength = profile.reaction.hlLength;
        throw new Error("captured profile");
      },
    });

    expect(observedHlLength).toBe(3);
    expect(output.engineVersion).toBe("V1_FALLBACK");
  });

  it("preserves canonical Most Relevant quality ordering without proximity backfill", () => {
    let observedOrdering: string | undefined;
    let observedBackfill: string | undefined;
    const output = analyzeTrendlineRuntime({
      input: input(21),
      v2Analyzer: (_candles, _window, profile) => {
        observedOrdering = profile.proximity.ordering;
        observedBackfill = profile.proximity.backfill;
        throw new Error("captured profile");
      },
    });

    expect(observedOrdering).toBe("AFTER_QUALITY");
    expect(observedBackfill).toBe("NO_BACKFILL");
    expect(output.engineVersion).toBe("V1_FALLBACK");
  });

  it("falls back to V1 only when V2 throws and labels the output", () => {
    const output = analyzeTrendlineRuntime({
      input: input(21),
      v2Analyzer: () => { throw new Error("V2_BROKEN"); },
    });

    expect(output.engineVersion).toBe("V1_FALLBACK");
    expect(output.diagnostics.engineVersion).toBe("V1_FALLBACK");
    expect(output.diagnostics.warnings).toContain("V2_FALLBACK_V1:V2_BROKEN");
  });
});
