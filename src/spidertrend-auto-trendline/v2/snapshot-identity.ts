import { fingerprint } from "@/core/fingerprint";
import { SPIDERTREND_CANONICAL_V2 } from "./profile";
import type { Candle, TrendlineEngineProfile, TruthWindow } from "./types";

export interface TrendlineV2SnapshotIdentityInput {
  symbol: string;
  timeframe: string;
  tickSize: number;
  candles: readonly Candle[];
  profile?: TrendlineEngineProfile;
  truthWindow?: TruthWindow | null;
}

/**
 * A V2 snapshot identity owns both market input and the full effective engine
 * configuration. Profile IDs are labels, not configuration hashes: runtime
 * overrides such as Analysis Type can change behavior without changing id.
 */
export function trendlineV2SnapshotId(input: TrendlineV2SnapshotIdentityInput): string {
  const profile = input.profile ?? SPIDERTREND_CANONICAL_V2;
  return `v2:${input.symbol}:${input.timeframe}:${fingerprint({
    profile,
    tickSize: input.tickSize,
    candles: input.candles,
    truthWindow: input.truthWindow ?? null,
  })}`;
}
