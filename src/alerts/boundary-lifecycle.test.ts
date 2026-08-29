import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import {
  evaluateBoundaryLifecycle,
  evaluateBoundaryLifecycleSeries,
  type BoundaryDefinition,
  type BoundaryLifecyclePolicy,
} from "./boundary-lifecycle";

const support: BoundaryDefinition = {
  id: "checkpoint-support",
  role: "SUPPORT",
  zone: { low: 100, high: 101 },
};

const resistance: BoundaryDefinition = {
  id: "target-resistance",
  role: "RESISTANCE",
  zone: { low: 100, high: 101 },
};

const policy: BoundaryLifecyclePolicy = {
  approachBps: 20,
  rejectionBps: 5,
  breakBps: 5,
  invalidationBps: 30,
  breakConfirmations: 2,
};

function candle(
  closeTime: number,
  values: Partial<Pick<Candle, "open" | "high" | "low" | "close" | "closed">> = {},
): Candle {
  const close = values.close ?? 102;
  return {
    openTime: closeTime - 60_000,
    closeTime,
    open: values.open ?? close,
    high: values.high ?? close,
    low: values.low ?? close,
    close,
    volume: 1,
    closed: values.closed ?? true,
  };
}

describe("boundary lifecycle", () => {
  it("marks price approaching without requiring a touch", () => {
    const result = evaluateBoundaryLifecycle(
      support,
      candle(60_000, { open: 101.15, high: 101.15, low: 101.12, close: 101.12 }),
      undefined,
      policy,
    );

    expect(result.state).toBe("APPROACHING");
    expect(result.reason).toBe("PRICE_APPROACHING");
    expect(result.touchedThisCandle).toBe(false);
    expect(result.touchCount).toBe(0);
  });

  it("confirms a support rejection from a wick touch and favorable close", () => {
    const result = evaluateBoundaryLifecycle(
      support,
      candle(60_000, { open: 101.1, high: 102, low: 100.4, close: 101.2 }),
      undefined,
      policy,
    );

    expect(result.state).toBe("REJECTED");
    expect(result.reason).toBe("REJECTION_CONFIRMED");
    expect(result.touchedThisCandle).toBe(true);
    expect(result.touchCount).toBe(1);
    expect(result.lastTouchedAt).toBe(60_000);
  });

  it("turns a confirmed break into invalidation only after the configured streak", () => {
    const firstBreak = evaluateBoundaryLifecycle(
      support,
      candle(60_000, { open: 100.2, high: 100.4, low: 99.7, close: 99.8 }),
      undefined,
      policy,
    );
    const persistedBreak = evaluateBoundaryLifecycle(
      support,
      candle(120_000, { open: 99.8, high: 99.9, low: 99.6, close: 99.75 }),
      firstBreak,
      policy,
    );

    expect(firstBreak.state).toBe("BROKEN");
    expect(firstBreak.breakStreak).toBe(1);
    expect(persistedBreak.state).toBe("INVALIDATED");
    expect(persistedBreak.reason).toBe("BREAK_PERSISTED");
    expect(persistedBreak.breakStreak).toBe(2);
  });

  it("invalidates immediately when price closes through the hard threshold", () => {
    const result = evaluateBoundaryLifecycle(
      support,
      candle(60_000, { open: 100, high: 100, low: 99, close: 99.4 }),
      undefined,
      policy,
    );

    expect(result.state).toBe("INVALIDATED");
    expect(result.reason).toBe("HARD_INVALIDATION");
  });

  it("mirrors touch and rejection semantics for resistance", () => {
    const result = evaluateBoundaryLifecycle(
      resistance,
      candle(60_000, { open: 99.9, high: 100.6, low: 99, close: 99.8 }),
      undefined,
      policy,
    );

    expect(result.state).toBe("REJECTED");
    expect(result.touchCount).toBe(1);
  });

  it("replays the same transition semantics and ignores candles before boundary creation", () => {
    const history = [
      candle(60_000, { open: 102, high: 102, low: 102, close: 102 }),
      candle(120_000, { open: 101.15, high: 101.15, low: 101.12, close: 101.12 }),
      candle(180_000, { open: 101.1, high: 102, low: 100.4, close: 101.2 }),
      candle(240_000, { open: 100.2, high: 100.4, low: 99.7, close: 99.8 }),
      candle(300_000, { open: 99.8, high: 99.9, low: 99.6, close: 99.75 }),
    ];

    const replay = evaluateBoundaryLifecycleSeries(support, history, policy, 120_000);
    const last = replay[replay.length - 1];

    expect(replay.map((item) => item.state)).toEqual([
      "APPROACHING",
      "REJECTED",
      "BROKEN",
      "INVALIDATED",
    ]);
    expect(last?.touchCount).toBe(2);
    expect(last?.reason).toBe("BREAK_PERSISTED");
  });

  it("rejects forming candles and non-monotonic state updates", () => {
    expect(() => evaluateBoundaryLifecycle(
      support,
      candle(60_000, { closed: false }),
      undefined,
      policy,
    )).toThrow("closed candles");

    const previous = evaluateBoundaryLifecycle(
      support,
      candle(60_000, { open: 102, high: 102, low: 102, close: 102 }),
      undefined,
      policy,
    );

    expect(() => evaluateBoundaryLifecycle(
      support,
      candle(60_000, { open: 102, high: 102, low: 102, close: 102 }),
      previous,
      policy,
    )).toThrow("advance monotonically");
  });
});
