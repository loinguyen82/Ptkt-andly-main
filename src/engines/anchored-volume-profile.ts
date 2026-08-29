import { buildSnapshot } from "@/core/fingerprint";
import { confirmedCandles, type AnalysisContext, type Candle, type EngineSnapshot } from "@/core/types";
import { resolveAnchoredCandleIndex, type AnchoredVwapAnchor } from "./anchored-vwap";
import { calculateVolumeProfile, type VolumeProfileOptions, type VolumeProfileResult } from "./volume";

export type AnchoredVolumeProfileAnchor = AnchoredVwapAnchor;

export interface AnchoredVolumeProfilePolicy extends Omit<VolumeProfileOptions, "lowerCandles"> {
  readonly anchor: AnchoredVolumeProfileAnchor;
  readonly lowerCandles?: readonly Candle[];
}

export interface AnchoredVolumeProfileSnapshot extends VolumeProfileResult {
  readonly anchorType: AnchoredVolumeProfileAnchor["type"];
  readonly anchorCloseTime: number;
  readonly anchorIndex: number;
}

function normalizedConfig(policy: AnchoredVolumeProfilePolicy, profileSnapshotId?: string) {
  return {
    anchor: policy.anchor,
    binCount: policy.binCount ?? 24,
    valueFraction: policy.valueFraction ?? 0.7,
    ...(profileSnapshotId ? { profileSnapshotId } : {}),
  };
}

function validatePolicy(policy: AnchoredVolumeProfilePolicy): void {
  if (policy.anchor.type === "CUSTOM") {
    if (!Number.isFinite(policy.anchor.closeTime) || policy.anchor.closeTime <= 0) {
      throw new Error("Anchored Volume Profile custom closeTime must be positive and finite");
    }
  } else if (!Number.isInteger(policy.anchor.lookback) || policy.anchor.lookback <= 0) {
    throw new Error("Anchored Volume Profile lookback must be a positive integer");
  }
  if (policy.binCount !== undefined && (!Number.isInteger(policy.binCount) || policy.binCount <= 0)) {
    throw new Error("Anchored Volume Profile binCount must be a positive integer");
  }
  if (policy.valueFraction !== undefined && (!Number.isFinite(policy.valueFraction) || policy.valueFraction <= 0 || policy.valueFraction > 1)) {
    throw new Error("Anchored Volume Profile valueFraction must be in (0, 1]");
  }
}

export function calculateAnchoredVolumeProfile(
  context: AnalysisContext,
  policy: AnchoredVolumeProfilePolicy,
): EngineSnapshot<AnchoredVolumeProfileSnapshot | null> {
  validatePolicy(policy);
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  const empty = (profileSnapshotId?: string) => buildSnapshot({
    engineId: "ANCHORED_VOLUME_PROFILE",
    engineVersion: "1.0.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: normalizedConfig(policy, profileSnapshotId),
    payload: null,
  });
  if (!candles.length) return empty();

  const anchorIndex = resolveAnchoredCandleIndex(candles, policy.anchor);
  if (anchorIndex < 0) return empty();

  const anchorCandle = candles[anchorIndex];
  const anchoredCandles = candles.slice(anchorIndex);
  const lowerCandles = policy.lowerCandles
    ? confirmedCandles(policy.lowerCandles, context.asOfCloseTime).filter((candle) => candle.openTime >= anchorCandle.openTime)
    : undefined;
  const anchoredContext: AnalysisContext = {
    ...context,
    candles: anchoredCandles,
  };
  const profile = calculateVolumeProfile(anchoredContext, {
    ...(policy.binCount !== undefined ? { binCount: policy.binCount } : {}),
    ...(policy.valueFraction !== undefined ? { valueFraction: policy.valueFraction } : {}),
    ...(lowerCandles ? { lowerCandles } : {}),
  });
  const profilePayload = profile.payload;
  if (!profilePayload || profilePayload.source === "UNAVAILABLE") return empty(profile.snapshotId);

  return buildSnapshot({
    engineId: "ANCHORED_VOLUME_PROFILE",
    engineVersion: "1.0.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: normalizedConfig(policy, profile.snapshotId),
    payload: {
      ...profilePayload,
      anchorType: policy.anchor.type,
      anchorCloseTime: anchorCandle.closeTime,
      anchorIndex,
    },
  });
}