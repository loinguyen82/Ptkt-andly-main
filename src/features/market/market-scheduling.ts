/** Binance Futures ticker streams publish nominally twice per second. */
export const LIVE_MARKET_UPDATE_INTERVAL_MS = 500;

/**
 * REST is a degraded transport, not a second live stream. Keep its normal
 * cadence comfortably below the exchange stream while leaving room for a
 * transient outage to back off without creating a request storm.
 */
export const MARKET_FALLBACK_POLL_INTERVAL_MS = 2_000;
export const MARKET_FALLBACK_MAX_POLL_INTERVAL_MS = 30_000;
export const MARKET_HIDDEN_POLL_INTERVAL_MS = 30_000;
export const MARKET_FALLBACK_JITTER_RATIO = 0.2;

export type MarketPollVisibility = "visible" | "hidden";

/** Periodic history refreshes are unnecessary while the document is hidden. */
export function shouldRefreshPeriodicHistory(visibility: MarketPollVisibility): boolean {
  return visibility === "visible";
}

/**
 * Return the next degraded-feed delay. A small bounded jitter prevents every
 * open tab from retrying the same Binance endpoint on one synchronized tick.
 * Hidden documents are deliberately throttled to the maximum interval.
 */
export function fallbackPollDelayMs(
  consecutiveFailures: number,
  visibility: MarketPollVisibility = "visible",
  randomValue = Math.random(),
): number {
  if (visibility === "hidden") return MARKET_HIDDEN_POLL_INTERVAL_MS;
  const safeFailures = Math.max(0, Math.trunc(consecutiveFailures));
  const base = Math.min(
    MARKET_FALLBACK_MAX_POLL_INTERVAL_MS,
    MARKET_FALLBACK_POLL_INTERVAL_MS * 2 ** Math.min(safeFailures, 20),
  );
  const entropy = Number.isFinite(randomValue)
    ? Math.min(1, Math.max(0, randomValue))
    : 0.5;
  const jittered = base * (1 + ((entropy * 2) - 1) * MARKET_FALLBACK_JITTER_RATIO);
  return Math.min(
    MARKET_FALLBACK_MAX_POLL_INTERVAL_MS,
    Math.max(1, Math.round(jittered)),
  );
}

export interface AdaptiveMarketPoller {
  start: (immediate?: boolean) => void;
  stop: () => void;
  reschedule: () => void;
}

type MarketPollTimer = ReturnType<typeof globalThis.setTimeout>;

interface AdaptiveMarketPollerOptions {
  isHidden?: () => boolean;
  random?: () => number;
  setTimeout?: (handler: () => void, timeout: number) => MarketPollTimer;
  clearTimeout?: (handle: MarketPollTimer) => void;
}

/**
 * Schedule one REST request at a time with failure backoff. Recursive
 * timeouts are intentional: unlike setInterval, a slow request cannot queue
 * another request and a failed request can lengthen the next delay.
 */
export function createAdaptiveMarketPoller(
  poll: () => Promise<boolean> | boolean,
  options: AdaptiveMarketPollerOptions = {},
): AdaptiveMarketPoller {
  const isHidden = options.isHidden ?? (() => (
    typeof document !== "undefined" && document.visibilityState === "hidden"
  ));
  const random = options.random ?? (() => Math.random());
  const scheduleTimeout = options.setTimeout ?? ((handler, timeout) => globalThis.setTimeout(handler, timeout));
  const cancelTimeout = options.clearTimeout ?? ((handle) => globalThis.clearTimeout(handle));
  let active = false;
  let inFlight = false;
  let timer: MarketPollTimer | undefined;
  let consecutiveFailures = 0;

  const clearScheduled = () => {
    if (timer !== undefined) cancelTimeout(timer);
    timer = undefined;
  };

  const schedule = (immediate = false) => {
    if (!active || inFlight || timer !== undefined) return;
    const delay = immediate
      ? 0
      : fallbackPollDelayMs(
        consecutiveFailures,
        isHidden() ? "hidden" : "visible",
        random(),
      );
    timer = scheduleTimeout(() => {
      timer = undefined;
      if (!active || inFlight) return;
      inFlight = true;
      Promise.resolve()
        .then(() => poll())
        .then((succeeded) => {
          if (!active) return;
          consecutiveFailures = succeeded ? 0 : consecutiveFailures + 1;
        })
        .catch(() => {
          if (active) consecutiveFailures += 1;
        })
        .finally(() => {
          inFlight = false;
          schedule();
        });
    }, delay);
  };

  return {
    start: (immediate = false) => {
      if (active) return;
      active = true;
      consecutiveFailures = 0;
      schedule(immediate);
    },
    stop: () => {
      active = false;
      clearScheduled();
      consecutiveFailures = 0;
    },
    reschedule: () => {
      if (!active || inFlight) return;
      clearScheduled();
      schedule();
    },
  };
}

export function reconnectDelayMs(attempt: number, baseMs = 600, maximumMs = 30_000): number {
  const safeAttempt = Math.max(0, Math.trunc(attempt));
  const safeBase = Math.max(1, Math.trunc(baseMs));
  const safeMaximum = Math.max(safeBase, Math.trunc(maximumMs));
  return Math.min(safeMaximum, safeBase * 2 ** Math.min(safeAttempt, 20));
}
