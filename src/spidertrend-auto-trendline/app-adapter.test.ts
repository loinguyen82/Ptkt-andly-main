import { describe, expect, it } from "vitest";
import { AutoTrendlineAppAdapter } from "./app-adapter";
import type { Candle, EngineInput } from "./types";

const closed: Candle = {
  time: 1,
  open: 100,
  high: 102,
  low: 99,
  close: 101,
  volume: 10,
  closed: true,
};

const forming: Candle = {
  time: 2,
  open: 101,
  high: 103,
  low: 100,
  close: 102,
  volume: 5,
  closed: false,
};

const adapter = new AutoTrendlineAppAdapter(
  {} as never,
  {} as never,
  {} as never,
);

function input(overrides: Partial<EngineInput> = {}): EngineInput {
  return {
    symbol: "BTCUSDT",
    timeframe: "1H",
    tickSize: 0.1,
    candles: [closed, forming],
    ...overrides,
  };
}

describe("AutoTrendlineAppAdapter.shouldRecompute", () => {
  it("detects an OHLC revision even when candle count and last time are unchanged", () => {
    expect(adapter.shouldRecompute([closed], [{ ...closed, high: 103 }])).toBe(true);
  });

  it("ignores changes to a still-forming candle", () => {
    expect(adapter.shouldRecompute(
      [closed, forming],
      [closed, { ...forming, close: 999, high: 1_000 }],
    )).toBe(false);
  });

  it("detects settings and non-candle inputs that affect engine output", () => {
    const baseline = input();
    expect(adapter.shouldRecompute(baseline, input())).toBe(false);
    expect(adapter.shouldRecompute(baseline, input({ settings: { minimumScore: 80 } }))).toBe(true);
    expect(adapter.shouldRecompute(baseline, input({ tickSize: 1 }))).toBe(true);
    expect(adapter.shouldRecompute(baseline, input({ confluenceLevels: [{ price: 101, strength: 1 }] }))).toBe(false);
  });

  it("does not recompute for the ignored legacy Pivot range", () => {
    const baseline = input();
    expect(adapter.shouldRecompute(baseline, input({ pivotRange: { s3: 80, r3: 120 } }))).toBe(false);
  });
});
