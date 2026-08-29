import { buildSnapshot, fingerprint } from "@/core/fingerprint";
import {
  confirmedCandles,
  type AnalysisContext,
  type Candle,
  type EngineSnapshot,
  type PriceZone,
} from "@/core/types";
import type { BoundaryDefinition } from "@/alerts/boundary-lifecycle";
import { analyzeStructure, type StructurePivot } from "./structure-hierarchy";

export interface SupportResistanceHeatmapPolicy {
  readonly pivotWindow: number;
  readonly atrPeriod: number;
  readonly clusterAtrFraction: number;
  readonly clusterMinBps: number;
  readonly recencyHalfLifeBars: number;
  readonly minTouchesForPromotion: number;
  readonly minScoreForPromotion: number;
  readonly maxZones: number;
}

export const DEFAULT_SUPPORT_RESISTANCE_HEATMAP_POLICY: SupportResistanceHeatmapPolicy = {
  pivotWindow: 3,
  atrPeriod: 14,
  clusterAtrFraction: 0.18,
  clusterMinBps: 8,
  recencyHalfLifeBars: 48,
  minTouchesForPromotion: 2,
  minScoreForPromotion: 0.55,
  maxZones: 12,
};

export interface SupportResistanceHeatmapZone {
  readonly id: string;
  readonly role: "SUPPORT" | "RESISTANCE";
  readonly zone: PriceZone;
  readonly midpoint: number;
  readonly score: number;
  readonly touchCount: number;
  readonly pivotIds: readonly string[];
  readonly firstConfirmedAt: number;
  readonly lastConfirmedAt: number;
  readonly tolerance: number;
  readonly promoted: boolean;
}

export interface SupportResistanceHeatmapSnapshot {
  readonly atr: number;
  readonly tolerance: number;
  readonly zones: readonly SupportResistanceHeatmapZone[];
}

function validatePolicy(policy: SupportResistanceHeatmapPolicy): void {
  if (!Number.isInteger(policy.pivotWindow) || policy.pivotWindow <= 0) throw new Error("Heatmap pivotWindow must be a positive integer");
  if (!Number.isInteger(policy.atrPeriod) || policy.atrPeriod <= 0) throw new Error("Heatmap atrPeriod must be a positive integer");
  if (!Number.isFinite(policy.clusterAtrFraction) || policy.clusterAtrFraction < 0) throw new Error("Heatmap clusterAtrFraction must be non-negative and finite");
  if (!Number.isFinite(policy.clusterMinBps) || policy.clusterMinBps < 0) throw new Error("Heatmap clusterMinBps must be non-negative and finite");
  if (!Number.isFinite(policy.recencyHalfLifeBars) || policy.recencyHalfLifeBars <= 0) throw new Error("Heatmap recencyHalfLifeBars must be positive and finite");
  if (!Number.isInteger(policy.minTouchesForPromotion) || policy.minTouchesForPromotion < 1) throw new Error("Heatmap minTouchesForPromotion must be a positive integer");
  if (!Number.isFinite(policy.minScoreForPromotion) || policy.minScoreForPromotion < 0 || policy.minScoreForPromotion > 1) throw new Error("Heatmap minScoreForPromotion must be between 0 and 1");
  if (!Number.isInteger(policy.maxZones) || policy.maxZones < 1) throw new Error("Heatmap maxZones must be a positive integer");
}

function trueRange(candles: readonly Candle[], index: number): number {
  const candle = candles[index];
  const previous = candles[index - 1];
  if (!previous) return candle.high - candle.low;
  return Math.max(
    candle.high - candle.low,
    Math.abs(candle.high - previous.close),
    Math.abs(candle.low - previous.close),
  );
}

function atr(candles: readonly Candle[], period: number): number {
  const start = Math.max(0, candles.length - period);
  const values: number[] = [];
  for (let index = start; index < candles.length; index += 1) values.push(trueRange(candles, index));
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function barsSinceConfirmation(candles: readonly Candle[], closeTime: number): number {
  const firstAfter = candles.findIndex((candle) => candle.closeTime >= closeTime);
  return firstAfter < 0 ? candles.length : Math.max(0, candles.length - 1 - firstAfter);
}

function clusterRole(
  role: SupportResistanceHeatmapZone["role"],
  pivots: readonly StructurePivot[],
  candles: readonly Candle[],
  tolerance: number,
  policy: SupportResistanceHeatmapPolicy,
): SupportResistanceHeatmapZone[] {
  const sorted = [...pivots].sort((left, right) => left.price - right.price || left.confirmedAtCloseTime - right.confirmedAtCloseTime || left.id.localeCompare(right.id));
  const groups: StructurePivot[][] = [];
  for (const pivot of sorted) {
    const current = groups.at(-1);
    const currentMax = current ? Math.max(...current.map((item) => item.price)) : undefined;
    if (!current || currentMax === undefined || pivot.price - currentMax > tolerance) groups.push([pivot]);
    else current.push(pivot);
  }

  return groups.map((group) => {
    const prices = group.map((pivot) => pivot.price);
    const rawLow = Math.min(...prices);
    const rawHigh = Math.max(...prices);
    const halfPadding = tolerance / 2;
    const zone = { low: Math.max(0, rawLow - halfPadding), high: rawHigh + halfPadding };
    const midpoint = (zone.low + zone.high) / 2;
    const firstConfirmedAt = Math.min(...group.map((pivot) => pivot.confirmedAtCloseTime));
    const lastConfirmedAt = Math.max(...group.map((pivot) => pivot.confirmedAtCloseTime));
    const ageBars = barsSinceConfirmation(candles, lastConfirmedAt);
    const recency = Math.pow(0.5, ageBars / policy.recencyHalfLifeBars);
    const touchStrength = Math.min(1, group.length / 4);
    const span = Math.max(0, rawHigh - rawLow);
    const concentration = tolerance > 0 ? Math.max(0, 1 - span / Math.max(tolerance * Math.max(1, group.length - 1), tolerance)) : 1;
    const score = Math.max(0, Math.min(1, touchStrength * 0.55 + recency * 0.3 + concentration * 0.15));
    const pivotIds = group.map((pivot) => pivot.id).sort();
    const stableSeed = fingerprint({ role, pivotIds });
    return {
      id: `sr-heatmap:${role.toLowerCase()}:${stableSeed}`,
      role,
      zone,
      midpoint,
      score,
      touchCount: group.length,
      pivotIds,
      firstConfirmedAt,
      lastConfirmedAt,
      tolerance,
      promoted: group.length >= policy.minTouchesForPromotion && score >= policy.minScoreForPromotion,
    };
  });
}

export function analyzeSupportResistanceHeatmap(
  context: AnalysisContext,
  policy: SupportResistanceHeatmapPolicy = DEFAULT_SUPPORT_RESISTANCE_HEATMAP_POLICY,
): EngineSnapshot<SupportResistanceHeatmapSnapshot> {
  validatePolicy(policy);
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  const structure = analyzeStructure(context, policy.pivotWindow);
  const pivots = (structure.payload?.pivots ?? []).filter((pivot) => pivot.confirmedAtCloseTime <= context.asOfCloseTime);
  const currentAtr = atr(candles, policy.atrPeriod);
  const referencePrice = candles.at(-1)?.close ?? 0;
  const tolerance = Math.max(
    context.tickSize * 5,
    currentAtr * policy.clusterAtrFraction,
    referencePrice * policy.clusterMinBps / 10_000,
  );
  const support = clusterRole("SUPPORT", pivots.filter((pivot) => pivot.kind === "LOW"), candles, tolerance, policy);
  const resistance = clusterRole("RESISTANCE", pivots.filter((pivot) => pivot.kind === "HIGH"), candles, tolerance, policy);
  const zones = [...support, ...resistance]
    .sort((left, right) => right.score - left.score || right.touchCount - left.touchCount || right.lastConfirmedAt - left.lastConfirmedAt || left.id.localeCompare(right.id))
    .slice(0, policy.maxZones);

  return buildSnapshot({
    engineId: "SUPPORT_RESISTANCE_HEATMAP",
    engineVersion: "1.0.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: policy,
    payload: { atr: currentAtr, tolerance, zones },
  });
}

/**
 * Freeze a qualified heatmap cell into an immutable lifecycle boundary.
 * The returned zone is copied so later ATR/cluster changes cannot move it.
 */
export function promoteHeatmapZoneToBoundary(zone: SupportResistanceHeatmapZone): BoundaryDefinition | null {
  if (!zone.promoted) return null;
  return {
    id: `heatmap-boundary:${zone.id}:${zone.lastConfirmedAt}`,
    role: zone.role,
    zone: { low: zone.zone.low, high: zone.zone.high },
  };
}
