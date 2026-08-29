import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import {
  assertBoundaryLifecycleEngineValid,
  validateBoundaryLifecycleEngine,
} from "./boundary-lifecycle-validator";

const boundary = {
  id: "support-100",
  role: "SUPPORT" as const,
  zone: { low: 100, high: 101 },
};

function candle(closeTime: number, open: number, high: number, low: number, close: number): Candle {
  return {
    openTime: closeTime - 60_000,
    closeTime,
    open,
    high,
    low,
    close,
    volume: 1,
    closed: true,
  };
}

describe("boundary lifecycle validator", () => {
  it("proves incremental/live and replay paths remain equivalent", () => {
    const report = validateBoundaryLifecycleEngine(
      boundary,
      [
        candle(60_000, 103, 103, 102, 102),
        candle(120_000, 101.1, 102, 100.5, 101.3),
        candle(180_000, 100.2, 100.4, 99.7, 99.8),
        candle(240_000, 99.8, 99.9, 99.5, 99.7),
        candle(300_000, 99.7, 100.2, 99.4, 99.9),
      ],
      {
        approachBps: 20,
        rejectionBps: 5,
        breakBps: 5,
        invalidationBps: 30,
        breakConfirmations: 2,
      },
      120_000,
    );

    expect(report.valid).toBe(true);
    expect(report.evaluatedBars).toBe(4);
    expect(report.finalState).toBe("INVALIDATED");
    expect(report.issues).toEqual([]);
    expect(() => assertBoundaryLifecycleEngineValid(report)).not.toThrow();
  });

  it("fails immediately on invalid/non-monotonic source history instead of scoring it", () => {
    expect(() => validateBoundaryLifecycleEngine(
      boundary,
      [
        candle(120_000, 102, 102, 102, 102),
        candle(120_000, 101, 101, 101, 101),
      ],
    )).toThrow("advance monotonically");
  });
});
