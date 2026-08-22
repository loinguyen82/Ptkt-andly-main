import { wilderAtr } from "./atr.js";
import { linePriceAt } from "./geometry.js";
import { ceilMinOne } from "./math.js";
import type {
  Candle,
  QualityAllocation,
  RankedTrendline,
  TrendlineEngineProfile,
  TruthWindow,
} from "./types.js";

function bestPercentile(line: RankedTrendline): number {
  return line.evaluations[0]?.percentile ?? 1;
}

export function applyProximity(
  candles: readonly Candle[],
  lines: RankedTrendline[],
  window: TruthWindow,
  profile: TrendlineEngineProfile,
): void {
  const atr = wilderAtr(candles, profile.proximity.atrPeriod);
  const reference = candles[window.endIndex]!.close;
  const thresholdAtr = atr[window.endIndex] ?? 0;

  for (const line of lines) {
    const projected = linePriceAt(line.geometry, window.endIndex);
    const distance = Math.abs(projected - reference);
    line.proximityDistanceAtr = thresholdAtr === 0
      ? (distance === 0 ? 0 : Number.POSITIVE_INFINITY)
      : distance / thresholdAtr;
    line.passesProximity = distance <= thresholdAtr * profile.proximity.factor;
  }
}

export function allocateQuality(
  lines: readonly RankedTrendline[],
  profile: TrendlineEngineProfile,
): QualityAllocation {
  const allIds = lines.map(line => line.geometry.id);
  const moreQuota = ceilMinOne(lines.length, profile.quality.moreFraction);
  const mrQuota = ceilMinOne(lines.length, profile.quality.mostRelevantFraction);
  const moreCandidates = lines.filter(line => line.evaluations.some(e => e.rank <= moreQuota));
  const mrCandidates = lines.filter(line => line.evaluations.some(e => e.rank <= mrQuota));

  const moreIds = moreCandidates.map(line => line.geometry.id);
  let mostRelevant: RankedTrendline[];
  if (profile.proximity.backfill === "NO_BACKFILL") {
    mostRelevant = mrCandidates.filter(line => line.passesProximity);
  } else {
    const target = ceilMinOne(lines.length, profile.quality.mostRelevantFraction);
    mostRelevant = [...lines]
      .filter(line => line.passesProximity)
      .sort((a, b) => {
        const delta = bestPercentile(a) - bestPercentile(b);
        return delta !== 0 ? delta : a.geometry.id.localeCompare(b.geometry.id);
      })
      .slice(0, target);
  }

  return {
    allIds,
    moreIds: [...new Set([...moreIds, ...mostRelevant.map(line => line.geometry.id)])],
    mostRelevantIds: mostRelevant.map(line => line.geometry.id),
  };
}
