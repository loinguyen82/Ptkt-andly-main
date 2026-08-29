import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import {
  evaluateBoundaryLifecycle,
  evaluateBoundaryLifecycleSeries,
  type BoundaryDefinition,
  type BoundaryLifecyclePolicy,
} from "./boundary-lifecycle";

const support: BoundaryDefinition = { id: "support", role: "SUPPORT", zone: { low: 100, high: 101 } };
const resistance: BoundaryDefinition = { id: "resistance", role: "RESISTANCE", zone: { low: 100, high: 101 } };
const policy: BoundaryLifecyclePolicy = {
  approachBps: 20,
  rejectionBps: 5,
  breakBps: 5,
  invalidationBps: 30,
  breakConfirmations: 2,
};

function candle(closeTime: number, open: number, high: number, low: number, close: number, closed = true): Candle {
  return { openTime: closeTime - 60_000, closeTime, open, high, low, close, volume: 1, closed };
}

describe("boundary lifecycle", () => {
  it("detects approach and wick rejection on closed support candles", () => {
    const approaching = evaluateBoundaryLifecycle(
      support,
      candle(60_000, 101.15, 101.15, 101.12, 101.12),
      undefined,
      policy,
    );
    const rejected = evaluateBoundaryLifecycle(
      support,
      candle(120_000, 101.1, 102, 100.4, 101.2),
      approaching,
      policy,
    );

    expect(approaching.state).toBe("APPROACHING");
    expect(rejected.state).toBe("REJECTED");
    expect(rejected.reason).toBe("REJECTION_CONFIRMED");
    expect(rejected.touchCount).toBe(1);
  });

  it("counts a continuous multi-candle contact as one touch episode", () => {
    const first = evaluateBoundaryLifecycle(
      support,
      candle(60_000, 101.1, 102, 100.4, 101.2),
      undefined,
      policy,
    );
    const second = evaluateBoundaryLifecycle(
      support,
      candle(120_000, 101.2, 101.8, 100.6, 101.3),
      first,
      policy,
    );
    const away = evaluateBoundaryLifecycle(
      support,
      candle(180_000, 102, 102.4, 101.8, 102.2),
      second,
      policy,
    );
    const returned = evaluateBoundaryLifecycle(
      support,
      candle(240_000, 101.2, 101.7, 100.5, 101.2),
      away,
      policy,
    );

    expect(first.touchCount).toBe(1);
    expect(second.touchCount).toBe(1);
    expect(returned.touchCount).toBe(2);
  });

  it("turns persistent breaks into sticky invalidation", () => {
    const replay = evaluateBoundaryLifecycleSeries(
      support,
      [
        candle(60_000, 100.2, 100.4, 99.7, 99.8),
        candle(120_000, 99.8, 99.9, 99.6, 99.75),
        candle(180_000, 99.7, 100.2, 99.4, 99.9),
      ],
      policy,
    );

    expect(replay.map((item) => item.state)).toEqual(["BROKEN", "INVALIDATED", "INVALIDATED"]);
    expect(replay[2].transition).toBe(false);
  });

  it("mirrors rejection semantics for resistance", () => {
    const result = evaluateBoundaryLifecycle(
      resistance,
      candle(60_000, 99.9, 100.6, 99, 99.8),
      undefined,
      policy,
    );
    expect(result.state).toBe("REJECTED");
  });

  it("rejects forming and non-monotonic candles", () => {
    expect(() => evaluateBoundaryLifecycle(support, candle(60_000, 102, 102, 102, 102, false), undefined, policy))
      .toThrow("closed candles");
    const previous = evaluateBoundaryLifecycle(support, candle(60_000, 102, 102, 102, 102), undefined, policy);
    expect(() => evaluateBoundaryLifecycle(support, candle(60_000, 102, 102, 102, 102), previous, policy))
      .toThrow("advance monotonically");
  });
});
