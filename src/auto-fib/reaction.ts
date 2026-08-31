import type { AutoFibSnapshot, Candle } from "./types";

export interface FibWickReactionOptions {
  /** How close price may come to a Fib level and still count as a touch. */
  readonly touchToleranceTicks?: number;
  /** Minimum rejection wick as a fraction of the candle's full range. */
  readonly minimumWickFraction?: number;
}

export interface FibWickReactionStat {
  readonly ratio: number;
  readonly price: number;
  readonly touchEpisodes: number;
  readonly wickRejections: number;
  readonly rejectionRate: number;
  readonly lastTouchedAt?: number;
  readonly lastRejectedAt?: number;
}

function validCandle(candle: Candle): boolean {
  return candle.isClosed === true
    && [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite)
    && candle.low <= Math.min(candle.open, candle.close)
    && candle.high >= Math.max(candle.open, candle.close);
}

function touchesLevel(candle: Candle, price: number, tolerance: number): boolean {
  return candle.low <= price + tolerance && candle.high >= price - tolerance;
}

function isWickRejection(
  candle: Candle,
  direction: AutoFibSnapshot["direction"],
  price: number,
  tickSize: number,
  minimumWickFraction: number,
): boolean {
  const range = candle.high - candle.low;
  if (!(range > 0)) return false;
  const minimumWick = Math.max(tickSize * 2, range * minimumWickFraction);
  if (direction === "bullish") {
    const lowerWick = Math.min(candle.open, candle.close) - candle.low;
    return candle.close >= price && lowerWick >= minimumWick;
  }
  const upperWick = candle.high - Math.max(candle.open, candle.close);
  return candle.close <= price && upperWick >= minimumWick;
}

/**
 * Measures closed-candle Fib touch episodes after the selected move was known.
 * Consecutive candles touching the same level are one episode, preventing a
 * slow grind around a level from inflating the reaction count.
 */
export function measureFibWickReactions(
  snapshot: AutoFibSnapshot,
  candles: readonly Candle[],
  tickSize: number,
  options: FibWickReactionOptions = {},
): FibWickReactionStat[] {
  if (!Number.isFinite(tickSize) || tickSize <= 0) throw new Error("Fib reaction tickSize must be positive and finite");
  const touchToleranceTicks = options.touchToleranceTicks ?? 5;
  const minimumWickFraction = options.minimumWickFraction ?? 0.25;
  if (!Number.isFinite(touchToleranceTicks) || touchToleranceTicks < 0) throw new Error("Fib touchToleranceTicks must be non-negative");
  if (!Number.isFinite(minimumWickFraction) || minimumWickFraction < 0 || minimumWickFraction > 1) throw new Error("Fib minimumWickFraction must be between 0 and 1");

  const tolerance = tickSize * touchToleranceTicks;
  const startIndex = Math.max(0, snapshot.end.confirmedAtIndex + 1);
  return snapshot.levels
    .filter((level) => level.role === "retracement" && level.ratio > 0 && level.ratio < 1)
    .map((level) => {
      let touchEpisodes = 0;
      let wickRejections = 0;
      let insideEpisode = false;
      let episodeRejected = false;
      let lastTouchedAt: number | undefined;
      let lastRejectedAt: number | undefined;

      const closeEpisode = () => {
        if (insideEpisode && episodeRejected) wickRejections += 1;
        insideEpisode = false;
        episodeRejected = false;
      };

      for (let index = startIndex; index < candles.length; index += 1) {
        const candle = candles[index];
        if (!validCandle(candle)) {
          closeEpisode();
          continue;
        }
        if (!touchesLevel(candle, level.rawPrice, tolerance)) {
          closeEpisode();
          continue;
        }
        if (!insideEpisode) {
          insideEpisode = true;
          touchEpisodes += 1;
        }
        lastTouchedAt = candle.time;
        if (isWickRejection(candle, snapshot.direction, level.rawPrice, tickSize, minimumWickFraction)) {
          episodeRejected = true;
          lastRejectedAt = candle.time;
        }
      }
      closeEpisode();

      return {
        ratio: level.ratio,
        price: level.rawPrice,
        touchEpisodes,
        wickRejections,
        rejectionRate: touchEpisodes === 0 ? 0 : wickRejections / touchEpisodes,
        ...(lastTouchedAt === undefined ? {} : { lastTouchedAt }),
        ...(lastRejectedAt === undefined ? {} : { lastRejectedAt }),
      };
    });
}
