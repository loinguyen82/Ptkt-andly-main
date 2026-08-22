import type { QualityMode, RenderableTrendline, Trendline } from "./types.js";
import { linePriceAt } from "./core/geometry.js";

export interface TrendlinePresentationCursor {
  currentIndex: number;
  currentTime: number;
  includesRunningCandle: boolean;
}

/**
 * Advances only the presentation endpoint to the forming candle. Engine
 * geometry remains indexed to its immutable closed-candle snapshot.
 */
export function trendlinePresentationCursor(
  closedCandleCount: number,
  lastClosedOpenTime: number | undefined,
  runningOpenTime: number | undefined,
): TrendlinePresentationCursor {
  const currentIndex = Math.max(0, Math.trunc(closedCandleCount) - 1);
  const includesRunningCandle = Number.isFinite(runningOpenTime)
    && runningOpenTime! > (lastClosedOpenTime ?? Number.NEGATIVE_INFINITY);
  return {
    currentIndex: currentIndex + (includesRunningCandle ? 1 : 0),
    currentTime: includesRunningCandle ? runningOpenTime! : lastClosedOpenTime ?? 0,
    includesRunningCandle,
  };
}

export function toRenderable(lines: readonly Trendline[], currentIndex: number, currentTime: number, quality: QualityMode, currentPrice?: number, nearTouchAtrFactor = 0.15): RenderableTrendline[] {
  return lines.map(line => {
    const endPrice = linePriceAt(line.geometry, currentIndex);
    // `currentDistanceAtr` belongs to the closed-bar snapshot. The chart can
    // extend geometry to a forming candle and receives a live ticker, so use
    // the actual rendered endpoint for the visual-only near-touch state.
    const atr = line.features.currentDistanceAtr > 0
      ? line.features.currentDistance / line.features.currentDistanceAtr
      : undefined;
    const hasLivePrice = currentPrice !== undefined
      && Number.isFinite(currentPrice)
      && currentPrice > 0;
    // A zero-distance endpoint is unambiguously at the live price even when
    // the closed snapshot did not have a usable ATR yet.
    const exactLiveTouch = hasLivePrice
      && Math.abs(endPrice - currentPrice!) <= Number.EPSILON;
    const nearTouch = exactLiveTouch || (hasLivePrice
      && atr !== undefined
      && Number.isFinite(atr)
      && atr >= 0
      && Math.abs(endPrice - currentPrice!) <= atr * nearTouchAtrFactor);
    return {
      id: line.id,
      startTime: line.geometry.anchorA.time,
      startPrice: line.geometry.anchorA.price,
      endTime: currentTime,
      endPrice,
      side: line.geometry.side,
      color: line.supplemental ? "#f97316" : line.displayColor,
      width: nearTouch ? 3 : quality === "MOST_RELEVANT" ? 2 : 1,
      dashed: false,
      opacity: quality === "ALL" ? 0.25 : quality === "MORE_LINES" ? 0.55 : 0.95,
      semanticTrendSetId: line.semanticTrendSetId,
      supplemental: line.supplemental,
      nearTouch,
    };
  });
}
