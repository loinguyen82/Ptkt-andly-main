import { buildSnapshot } from "@/core/fingerprint";
import { confirmedCandles, type AnalysisContext, type EngineSnapshot, type PriceZone } from "@/core/types";
import type { HorizontalZone } from "./structure-hierarchy";

export interface LiquidityPool {
  id: string;
  side: "ABOVE_PRICE" | "BELOW_PRICE";
  zone: PriceZone;
  strength: number;
  swept: boolean;
  active: boolean;
  formationCloseTime: number;
}
export function detectLiquidityPools(context: AnalysisContext, zones: readonly HorizontalZone[]): EngineSnapshot<readonly LiquidityPool[]> {
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  const effectiveZones = zones.filter(
    (zone) => zone.formationCloseTime <= context.asOfCloseTime,
  );
  const payload = effectiveZones.map((zone) => ({
    id: "liquidity:" + zone.id,
    // A pool keeps the side on which it formed. Reclassifying it from the
    // latest close would turn a resistance breakout into a below-price sweep.
    side: (zone.side === "RESISTANCE" ? "ABOVE_PRICE" : "BELOW_PRICE") as LiquidityPool["side"],
    zone: zone.zone,
    strength: zone.strength,
    swept: false,
    active: true,
    formationCloseTime: zone.formationCloseTime,
  }));
  return buildSnapshot({
    engineId: "LIQUIDITY_POOLS",
    engineVersion: "2.3.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: { zones: effectiveZones },
    payload,
  });
}

export type SweepState = "UNTOUCHED" | "SWEEP_CONFIRMED" | "BREAK_ACCEPTED";
export interface SweepEvent { poolId: string; state: SweepState; closeTime: number; price: number; }
export function detectSweeps(context: AnalysisContext, pools: readonly LiquidityPool[]): EngineSnapshot<readonly SweepEvent[]> {
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  const effectivePools = pools.filter(
    (pool) => pool.active && pool.formationCloseTime <= context.asOfCloseTime,
  );
  const events: SweepEvent[] = [];
  for (const pool of effectivePools) {
    const event = [...candles].reverse().find(
      (candle) =>
        candle.closeTime > pool.formationCloseTime &&
        candle.high >= pool.zone.low &&
        candle.low <= pool.zone.high,
    );
    if (!event) continue;
    const above = pool.side === "ABOVE_PRICE";
    const rejected = above ? event.close < pool.zone.low : event.close > pool.zone.high;
    const accepted = above ? event.close > pool.zone.high : event.close < pool.zone.low;
    if (!rejected && !accepted) continue;
    events.push({ poolId: pool.id, state: rejected ? "SWEEP_CONFIRMED" : "BREAK_ACCEPTED", closeTime: event.closeTime, price: event.close });
  }
  return buildSnapshot({
    engineId: "LIQUIDITY_SWEEPS",
    engineVersion: "2.2.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: { pools: effectivePools },
    payload: events,
  });
}
