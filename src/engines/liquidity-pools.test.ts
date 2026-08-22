import { describe, expect, it } from "vitest";
import type { AnalysisContext, Candle } from "@/core/types";
import { detectLiquidityPools, detectSweeps, type LiquidityPool } from "./liquidity-pools";
import type { HorizontalZone } from "./structure-hierarchy";

const candle = (index: number, low: number, high: number, close: number, closed = true): Candle => ({
  openTime: index * 10,
  closeTime: index * 10 + 1,
  open: close,
  high,
  low,
  close,
  volume: 1,
  closed,
});
const context = (candles: Candle[]): AnalysisContext => ({
  symbol: "BTCUSDT",
  timeframe: "1H",
  timeframeRole: "PRIMARY_THESIS",
  candles,
  asOfCloseTime: candles.filter((bar) => bar.closed).at(-1)?.closeTime ?? 0,
  tickSize: 0.1,
});
const zone: HorizontalZone = { id: "z", zone: { low: 110, high: 111 }, side: "RESISTANCE", touches: 2, strength: 0.7, formationCloseTime: 1 };
const pool: LiquidityPool = { id: "p", side: "ABOVE_PRICE", zone: { low: 110, high: 111 }, strength: 1, swept: false, active: true, formationCloseTime: 0 };

describe("liquidity pools and sweeps", () => {
  it("keeps resistance above-price after price closes beyond it", () => {
    const bars = [candle(0, 99, 101, 100), candle(1, 109, 112, 111.5)];
    const result = detectLiquidityPools(context(bars), [zone]);
    expect(result.payload?.[0].side).toBe("ABOVE_PRICE");
    expect(result.payload?.[0].formationCloseTime).toBe(1);
  });

  it("classifies a resistance breakout as accepted instead of an inverted sweep", () => {
    const bars = [candle(0, 99, 101, 100), candle(1, 109, 112, 111.5)];
    const detectedPool = detectLiquidityPools(context(bars), [zone]).payload?.[0];
    expect(detectedPool).toBeDefined();
    expect(detectSweeps(context(bars), [detectedPool!]).payload).toEqual([
      expect.objectContaining({ poolId: "liquidity:z", state: "BREAK_ACCEPTED" }),
    ]);
  });

  it("does not call a close still inside the zone an accepted break", () => {
    const result = detectSweeps(context([candle(0, 109, 111, 110.5)]), [pool]);
    expect(result.payload).toEqual([]);
  });

  it("distinguishes rejection sweeps from closes beyond the far edge", () => {
    const rejected = detectSweeps(context([candle(0, 109, 112, 109.5)]), [pool]);
    const accepted = detectSweeps(context([candle(0, 109, 112, 111.5)]), [pool]);
    expect(rejected.payload?.[0].state).toBe("SWEEP_CONFIRMED");
    expect(accepted.payload?.[0].state).toBe("BREAK_ACCEPTED");
  });

  it("scans for sweeps strictly after pool formation", () => {
    const formedOnFirstBar = { ...pool, formationCloseTime: 1 };
    const formationBar = candle(0, 109, 112, 109.5);
    const noTouch = candle(1, 100, 105, 103);
    const postFormationSweep = candle(2, 109, 112, 109.5);

    expect(detectSweeps(
      context([formationBar, noTouch]),
      [formedOnFirstBar],
    ).payload).toEqual([]);
    expect(detectSweeps(
      context([formationBar, noTouch, postFormationSweep]),
      [formedOnFirstBar],
    ).payload?.[0].closeTime).toBe(postFormationSweep.closeTime);
  });

  it("publishes the canonical integration engine identity", () => {
    expect(detectSweeps(context([candle(0, 109, 112, 109.5)]), [pool]).engineId).toBe("LIQUIDITY_SWEEPS");
  });

  it("includes effective zones and pools in snapshot identity", () => {
    const bars = [candle(0, 99, 101, 100)];
    const poolSnapshot = detectLiquidityPools(context(bars), [zone]);
    const changedZoneSnapshot = detectLiquidityPools(context(bars), [
      { ...zone, strength: 0.8 },
    ]);
    const futureZoneSnapshot = detectLiquidityPools(context(bars), [
      zone,
      { ...zone, id: "future", formationCloseTime: 2 },
    ]);
    expect(changedZoneSnapshot.snapshotId).not.toBe(poolSnapshot.snapshotId);
    expect(futureZoneSnapshot.snapshotId).toBe(poolSnapshot.snapshotId);

    const sweepSnapshot = detectSweeps(context([candle(0, 109, 112, 109.5)]), [pool]);
    const changedPoolSnapshot = detectSweeps(
      context([candle(0, 109, 112, 109.5)]),
      [{ ...pool, strength: 0.5 }],
    );
    const inactivePoolSnapshot = detectSweeps(
      context([candle(0, 109, 112, 109.5)]),
      [pool, { ...pool, id: "inactive", active: false }],
    );
    expect(changedPoolSnapshot.snapshotId).not.toBe(sweepSnapshot.snapshotId);
    expect(inactivePoolSnapshot.snapshotId).toBe(sweepSnapshot.snapshotId);
  });

  it("uses the shared closed-candle boundary and rejects non-chronological official input", () => {
    const later = candle(2, 109, 112, 109.5);
    const earlier = candle(1, 109, 112, 111.5);
    const malformedContext: AnalysisContext = {
      ...context([earlier, later]),
      candles: [later, earlier],
      asOfCloseTime: later.closeTime,
    };

    expect(() => detectSweeps(malformedContext, [pool])).toThrow("Invalid closed candle sequence");
  });
});
