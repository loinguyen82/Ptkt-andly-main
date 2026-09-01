/**
 * A bounded, data-only view of the dashboard sent with each Sidekick turn.
 * It deliberately contains numbers and enum-like fields rather than arbitrary
 * UI text, so a browser client cannot turn the market context into prompt text.
 */
export interface SidekickWorkspaceCandle {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  closed: boolean;
}

export interface SidekickWorkspaceSeries {
  timeframe: string;
  candles: readonly SidekickWorkspaceCandle[];
}

export interface SidekickEngineZone {
  low: number;
  high: number;
}

export type SidekickBoundaryLifecycleState =
  | "CREATED"
  | "APPROACHING"
  | "TOUCHED"
  | "REJECTED"
  | "BROKEN"
  | "INVALIDATED";

export type SidekickBoundaryLifecycleReason =
  | "NEW_BOUNDARY"
  | "PRICE_APPROACHING"
  | "PRICE_TOUCHED"
  | "REJECTION_CONFIRMED"
  | "BREAK_CONFIRMED"
  | "BREAK_PERSISTED"
  | "HARD_INVALIDATION";

export interface SidekickBoundaryLifecycle {
  boundaryId: string;
  state: SidekickBoundaryLifecycleState;
  previousState?: SidekickBoundaryLifecycleState;
  reason: SidekickBoundaryLifecycleReason;
  candleCloseTime: number;
  transition: boolean;
  distanceToZoneBps: number;
  touchedThisCandle: boolean;
  touchCount: number;
  breakStreak: number;
  lastTouchedAt?: number;
}

export interface SidekickEngineCluster {
  zone: SidekickEngineZone;
  strengthScore?: number;
  independentSourceCount?: number;
  sourceEngines?: readonly string[];
  /** Deterministic closed-candle state produced by the shared boundary engine. */
  lifecycle?: SidekickBoundaryLifecycle;
}

export interface SidekickEngineContext {
  direction?: string;
  scenarioState?: string;
  scenarioDirection?: string;
  confidence?: string;
  /** Snapshot IDs make each numerical engine fact auditable. */
  snapshots?: readonly { engineId: string; snapshotId: string }[];
  structure?: {
    protectedLevel?: SidekickEngineZone;
    invalidation?: SidekickEngineZone;
    latestEvent?: string;
    latestEventState?: string;
  };
  priceMap?: {
    checkpoint?: SidekickEngineCluster;
    targetX?: SidekickEngineCluster;
    targetY?: SidekickEngineCluster;
    targetZ?: SidekickEngineCluster;
    invalidation?: SidekickEngineCluster;
    obstacleCount?: number;
  };
  pivot?: {
    p?: number;
    r1?: number;
    r2?: number;
    r3?: number;
    s1?: number;
    s2?: number;
    s3?: number;
    referenceMode?: string;
    nonCanonical?: boolean;
  };
  trendlines?: readonly {
    id: string;
    side: string;
    price: number;
    score?: number;
    touches?: number;
    distanceAtr?: number;
    tradeEligible?: boolean;
  }[];
  fibonacci?: {
    direction?: string;
    orientation?: string;
    start?: { price: number; time: number };
    end?: { price: number; time: number };
    levels?: readonly {
      ratio: number;
      price: number;
      role: string;
      confluenceScore?: number;
      qualified?: boolean;
      sourceFamilies?: readonly string[];
      touchEpisodes?: number;
      wickRejections?: number;
      rejectionRate?: number;
      lastTouchedAt?: number;
      lastRejectedAt?: number;
    }[];
  };
  ichimokuEngine?: {
    bias?: string;
    regime?: string;
    confidenceScore?: number;
    reactions?: readonly {
      component: string;
      event: string;
      direction: string;
      price: number;
      strength: number;
      confirmed: boolean;
    }[];
    targets?: readonly {
      rank: string;
      direction: string;
      low: number;
      high: number;
      attractionScore?: number;
      resistanceScore?: number;
    }[];
    invalidations?: readonly { type: string; direction: string; price: number }[];
  };
  volume?: {
    state?: string;
    partial?: boolean;
    poc?: SidekickEngineZone;
    liquidityZones?: readonly SidekickEngineZone[];
    sweepCount?: number;
    breakoutQuality?: string;
  };
}

export interface SidekickWorkspaceContext {
  version: 1;
  contextId: string;
  market: {
    symbol: string;
    timeframe: string;
    currentPrice: number;
    dataSource?: "SERVER_BINANCE" | "CLIENT_BINANCE_LIVE" | "BROWSER_CONTEXT_FALLBACK";
    asOfCloseTime?: number;
    updatedAt?: number;
    pricePrecision?: number;
  };
  ticker?: {
    priceChangePercent?: number;
    highPrice?: number;
    lowPrice?: number;
    quoteVolume?: number;
  };
  derivatives?: {
    markPrice?: number;
    indexPrice?: number;
    fundingRate?: number;
    nextFundingTime?: number;
    openInterest?: number;
    longShortRatio?: number;
  };
  indicators?: {
    rsi14?: number;
    macd?: number;
    atr14?: number;
    ichimoku?: {
      tenkan?: number;
      kijun?: number;
      cloudUpper?: number;
      cloudLower?: number;
      futureCloudUpper?: number;
      futureCloudLower?: number;
      pricePosition?: string;
      tenkanVsKijun?: string;
      currentCloudPolarity?: string;
      futureCloudPolarity?: string;
      chikouClearanceScore?: number;
    };
  };
  candles: {
    primary: SidekickWorkspaceSeries;
    lower?: SidekickWorkspaceSeries;
    higher?: SidekickWorkspaceSeries;
  };
  engine?: SidekickEngineContext;
  /** Bounded results from the browser scanner, used for AI ranking only. */
  scanner?: {
    running: boolean;
    updatedAt?: number;
    results: readonly {
      symbol: string;
      timeframe: string;
      score: number;
      type: "LONG" | "SHORT";
      price: number;
      distancePercent: number;
      touches: number;
      confirmedReactions: number;
    }[];
  };
  /** UI metadata is descriptive only; numerical market claims still come from server tools. */
  ui?: {
    activeTab?: string;
    watchlistIds?: readonly string[];
    chart?: {
      chartId?: string;
      visibleRange?: { from: number; to: number };
      indicators: readonly { type: string; period?: number; enabled?: boolean }[];
      drawings: readonly {
        id?: string;
        type: string;
        price?: number;
        from?: number;
        to?: number;
        label?: string;
      }[];
    };
  };
}

const MAX_CONTEXT_ID_LENGTH = 200;
const MAX_SYMBOL_LENGTH = 40;
const MAX_TIMEFRAME_LENGTH = 12;
const MAX_CANDLES_PER_SERIES = 140;
const MAX_UI_INDICATORS = 32;
const MAX_UI_DRAWINGS = 64;
const MAX_WATCHLIST_IDS = 100;
const MAX_ENGINE_SNAPSHOTS = 16;
const MAX_ENGINE_TRENDLINES = 8;
const MAX_ENGINE_FIB_LEVELS = 16;
const MAX_ENGINE_REACTIONS = 8;
const MAX_ENGINE_TARGETS = 8;
const MAX_ENGINE_INVALIDATIONS = 6;
const MAX_ENGINE_LIQUIDITY_ZONES = 6;
const MAX_SCANNER_RESULTS = 100;

const LIFECYCLE_STATES = new Set<SidekickBoundaryLifecycleState>([
  "CREATED",
  "APPROACHING",
  "TOUCHED",
  "REJECTED",
  "BROKEN",
  "INVALIDATED",
]);
const LIFECYCLE_REASONS = new Set<SidekickBoundaryLifecycleReason>([
  "NEW_BOUNDARY",
  "PRICE_APPROACHING",
  "PRICE_TOUCHED",
  "REJECTION_CONFIRMED",
  "BREAK_CONFIRMED",
  "BREAK_PERSISTED",
  "HARD_INVALIDATION",
]);

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function finite(value: unknown, minimum?: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && (minimum === undefined || value >= minimum)
    ? value
    : undefined;
}

function nonNegativeInteger(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : undefined;
}

function text(value: unknown, maximum: number): string | undefined {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized && normalized.length <= maximum ? normalized : undefined;
}

function enumText(value: unknown): string | undefined {
  const normalized = text(value, 60);
  return normalized && /^[A-Z0-9_ -]+$/u.test(normalized) ? normalized : undefined;
}

function safeId(value: unknown, maximum = 160): string | undefined {
  const normalized = text(value, maximum);
  return normalized && /^[A-Za-z0-9:_-]+$/u.test(normalized) ? normalized : undefined;
}

function normalizeCandle(value: unknown): SidekickWorkspaceCandle | null {
  const item = record(value);
  if (!item) return null;
  const openTime = finite(item.openTime, 0);
  const closeTime = finite(item.closeTime, 0);
  const open = finite(item.open, 0);
  const high = finite(item.high, 0);
  const low = finite(item.low, 0);
  const close = finite(item.close, 0);
  const volume = finite(item.volume, 0);
  if (
    openTime === undefined || closeTime === undefined || open === undefined || high === undefined
    || low === undefined || close === undefined || volume === undefined
    || !Number.isSafeInteger(openTime) || !Number.isSafeInteger(closeTime) || closeTime <= openTime
    || open <= 0 || high <= 0 || low <= 0 || close <= 0
    || high < Math.max(open, close, low) || low > Math.min(open, close, high)
  ) return null;
  return { openTime, closeTime, open, high, low, close, volume, closed: item.closed === true };
}

function normalizeSeries(value: unknown): SidekickWorkspaceSeries | null {
  const item = record(value);
  const timeframe = text(item?.timeframe, MAX_TIMEFRAME_LENGTH);
  if (!item || !timeframe || !Array.isArray(item.candles)) return null;
  const byOpenTime = new Map<number, SidekickWorkspaceCandle>();
  for (const raw of item.candles.slice(-MAX_CANDLES_PER_SERIES)) {
    const candle = normalizeCandle(raw);
    if (candle) byOpenTime.set(candle.openTime, candle);
  }
  const candles = [...byOpenTime.values()].sort((left, right) => left.openTime - right.openTime);
  return candles.length ? { timeframe, candles } : null;
}

function normalizeUi(value: unknown): SidekickWorkspaceContext["ui"] | undefined {
  const item = record(value);
  if (!item) return undefined;
  const rawChart = record(item.chart);
  const chart = rawChart ? {
    ...(text(rawChart.chartId, 120) ? { chartId: text(rawChart.chartId, 120) } : {}),
    ...(record(rawChart.visibleRange)
      && finite(record(rawChart.visibleRange)?.from, 0) !== undefined
      && finite(record(rawChart.visibleRange)?.to, 0) !== undefined
      ? {
        visibleRange: {
          from: Math.floor(finite(record(rawChart.visibleRange)?.from, 0)!),
          to: Math.floor(finite(record(rawChart.visibleRange)?.to, 0)!),
        },
      }
      : {}),
    indicators: Array.isArray(rawChart.indicators)
      ? rawChart.indicators.slice(0, MAX_UI_INDICATORS).flatMap((raw) => {
        const indicator = record(raw);
        const type = text(indicator?.type, 40);
        if (!type) return [];
        const period = finite(indicator?.period, 1);
        return [{
          type,
          ...(period !== undefined && Number.isInteger(period) ? { period: Math.min(500, period) } : {}),
          ...(typeof indicator?.enabled === "boolean" ? { enabled: indicator.enabled } : {}),
        }];
      })
      : [],
    drawings: Array.isArray(rawChart.drawings)
      ? rawChart.drawings.slice(0, MAX_UI_DRAWINGS).flatMap((raw) => {
        const drawing = record(raw);
        const type = text(drawing?.type, 40);
        if (!type) return [];
        const price = finite(drawing?.price, 0);
        const from = finite(drawing?.from);
        const to = finite(drawing?.to);
        return [{
          ...(text(drawing?.id, 120) ? { id: text(drawing?.id, 120) } : {}),
          type,
          ...(price !== undefined ? { price } : {}),
          ...(from !== undefined ? { from } : {}),
          ...(to !== undefined ? { to } : {}),
          ...(text(drawing?.label, 120) ? { label: text(drawing?.label, 120) } : {}),
        }];
      })
      : [],
  } : undefined;
  const watchlistIds = Array.isArray(item.watchlistIds)
    ? item.watchlistIds.slice(0, MAX_WATCHLIST_IDS).flatMap((value) => (
      typeof value === "string" && value.trim().length <= 120 ? [value.trim()] : []
    ))
    : undefined;
  const activeTab = text(item.activeTab, 40);
  return chart || watchlistIds?.length || activeTab ? {
    ...(activeTab ? { activeTab } : {}),
    ...(watchlistIds?.length ? { watchlistIds } : {}),
    ...(chart ? { chart } : {}),
  } : undefined;
}

function normalizeScanner(value: unknown): SidekickWorkspaceContext["scanner"] | undefined {
  const item = record(value);
  if (!item || typeof item.running !== "boolean" || !Array.isArray(item.results)) return undefined;
  const results = item.results.slice(0, MAX_SCANNER_RESULTS).flatMap((raw) => {
    const result = record(raw);
    const symbol = text(result?.symbol, MAX_SYMBOL_LENGTH);
    const timeframe = text(result?.timeframe, MAX_TIMEFRAME_LENGTH);
    const type = result?.type === "LONG" || result?.type === "SHORT" ? result.type : undefined;
    const score = finite(result?.score, 0);
    const price = finite(result?.price, 0);
    const distancePercent = finite(result?.distancePercent, 0);
    const touches = finite(result?.touches, 0);
    const confirmedReactions = finite(result?.confirmedReactions, 0);
    if (
      !symbol || !timeframe || !type || score === undefined || price === undefined
      || distancePercent === undefined || touches === undefined || confirmedReactions === undefined
    ) return [];
    return [{
      symbol,
      timeframe,
      type: type as "LONG" | "SHORT",
      score,
      price,
      distancePercent,
      touches,
      confirmedReactions,
    }];
  });
  const updatedAt = finite(item.updatedAt, 0);
  return { running: item.running, results, ...(updatedAt !== undefined ? { updatedAt } : {}) };
}

function optionalNumbers(value: unknown, fields: readonly string[]): Record<string, number> {
  const item = record(value);
  if (!item) return {};
  return Object.fromEntries(fields.flatMap((field) => {
    const number = finite(item[field]);
    return number === undefined ? [] : [[field, number]];
  }));
}

function normalizeZone(value: unknown): SidekickEngineZone | undefined {
  const item = record(value);
  const low = finite(item?.low, 0);
  const high = finite(item?.high, 0);
  return low !== undefined && high !== undefined && low <= high ? { low, high } : undefined;
}

function normalizeLifecycle(value: unknown): SidekickBoundaryLifecycle | undefined {
  const item = record(value);
  if (!item) return undefined;
  const boundaryId = safeId(item.boundaryId, 200);
  const state = typeof item.state === "string" && LIFECYCLE_STATES.has(item.state as SidekickBoundaryLifecycleState)
    ? item.state as SidekickBoundaryLifecycleState
    : undefined;
  const previousState = typeof item.previousState === "string" && LIFECYCLE_STATES.has(item.previousState as SidekickBoundaryLifecycleState)
    ? item.previousState as SidekickBoundaryLifecycleState
    : undefined;
  const reason = typeof item.reason === "string" && LIFECYCLE_REASONS.has(item.reason as SidekickBoundaryLifecycleReason)
    ? item.reason as SidekickBoundaryLifecycleReason
    : undefined;
  const candleCloseTime = nonNegativeInteger(item.candleCloseTime);
  const distanceToZoneBps = finite(item.distanceToZoneBps, 0);
  const touchCount = nonNegativeInteger(item.touchCount);
  const breakStreak = nonNegativeInteger(item.breakStreak);
  const lastTouchedAt = item.lastTouchedAt === undefined ? undefined : nonNegativeInteger(item.lastTouchedAt);
  if (
    !boundaryId || !state || !reason || candleCloseTime === undefined
    || typeof item.transition !== "boolean" || distanceToZoneBps === undefined
    || typeof item.touchedThisCandle !== "boolean" || touchCount === undefined || breakStreak === undefined
    || (item.lastTouchedAt !== undefined && lastTouchedAt === undefined)
    || (lastTouchedAt !== undefined && lastTouchedAt > candleCloseTime)
  ) return undefined;
  return {
    boundaryId,
    state,
    ...(previousState ? { previousState } : {}),
    reason,
    candleCloseTime,
    transition: item.transition,
    distanceToZoneBps,
    touchedThisCandle: item.touchedThisCandle,
    touchCount,
    breakStreak,
    ...(lastTouchedAt !== undefined ? { lastTouchedAt } : {}),
  };
}

function normalizeCluster(value: unknown): SidekickEngineCluster | undefined {
  const item = record(value);
  const zone = normalizeZone(item?.zone);
  if (!item || !zone) return undefined;
  const strengthScore = finite(item.strengthScore, 0);
  const independentSourceCount = finite(item.independentSourceCount, 1);
  const sourceEngines = Array.isArray(item.sourceEngines)
    ? [...new Set(item.sourceEngines.slice(0, 8).flatMap((source) => (
      safeId(source, 60) ? [safeId(source, 60)!] : []
    )))]
    : [];
  const lifecycle = normalizeLifecycle(item.lifecycle);
  return {
    zone,
    ...(strengthScore !== undefined && strengthScore <= 1 ? { strengthScore } : {}),
    ...(independentSourceCount !== undefined && Number.isInteger(independentSourceCount) ? { independentSourceCount } : {}),
    ...(sourceEngines.length ? { sourceEngines } : {}),
    ...(lifecycle ? { lifecycle } : {}),
  };
}

function normalizeEngine(value: unknown): SidekickEngineContext | undefined {
  const item = record(value);
  if (!item) return undefined;
  const summary = Object.fromEntries([
    "direction",
    "scenarioState",
    "scenarioDirection",
    "confidence",
  ].flatMap((field) => {
    const enumValue = enumText(item[field]);
    return enumValue ? [[field, enumValue]] : [];
  }));

  const rawStructure = record(item.structure);
  const protectedLevel = normalizeZone(rawStructure?.protectedLevel);
  const structureInvalidation = normalizeZone(rawStructure?.invalidation);
  const latestEvent = enumText(rawStructure?.latestEvent);
  const latestEventState = enumText(rawStructure?.latestEventState);
  const structure = rawStructure ? {
    ...(protectedLevel ? { protectedLevel } : {}),
    ...(structureInvalidation ? { invalidation: structureInvalidation } : {}),
    ...(latestEvent ? { latestEvent } : {}),
    ...(latestEventState ? { latestEventState } : {}),
  } : undefined;

  const rawPriceMap = record(item.priceMap);
  const checkpoint = normalizeCluster(rawPriceMap?.checkpoint);
  const targetX = normalizeCluster(rawPriceMap?.targetX);
  const targetY = normalizeCluster(rawPriceMap?.targetY);
  const targetZ = normalizeCluster(rawPriceMap?.targetZ);
  const invalidation = normalizeCluster(rawPriceMap?.invalidation);
  const priceMap = rawPriceMap ? {
    ...(checkpoint ? { checkpoint } : {}),
    ...(targetX ? { targetX } : {}),
    ...(targetY ? { targetY } : {}),
    ...(targetZ ? { targetZ } : {}),
    ...(invalidation ? { invalidation } : {}),
    ...(Number.isInteger(rawPriceMap.obstacleCount) && Number(rawPriceMap.obstacleCount) >= 0
      ? { obstacleCount: Number(rawPriceMap.obstacleCount) }
      : {}),
  } : undefined;

  const rawPivot = record(item.pivot);
  const pivotNumbers = optionalNumbers(rawPivot, ["p", "r1", "r2", "r3", "s1", "s2", "s3"]);
  const referenceMode = enumText(rawPivot?.referenceMode);
  const pivot = rawPivot && (Object.keys(pivotNumbers).length || referenceMode || typeof rawPivot.nonCanonical === "boolean") ? {
    ...pivotNumbers,
    ...(referenceMode ? { referenceMode } : {}),
    ...(typeof rawPivot.nonCanonical === "boolean" ? { nonCanonical: rawPivot.nonCanonical } : {}),
  } : undefined;

  const snapshots = Array.isArray(item.snapshots) ? item.snapshots.slice(0, MAX_ENGINE_SNAPSHOTS).flatMap((raw) => {
    const snapshot = record(raw);
    const engineId = safeId(snapshot?.engineId, 80);
    const snapshotId = safeId(snapshot?.snapshotId);
    return engineId && snapshotId ? [{ engineId, snapshotId }] : [];
  }) : [];

  const trendlines = Array.isArray(item.trendlines) ? item.trendlines.slice(0, MAX_ENGINE_TRENDLINES).flatMap((raw) => {
    const line = record(raw);
    const id = safeId(line?.id);
    const side = enumText(line?.side);
    const price = finite(line?.price, 0);
    if (!id || !side || price === undefined || price <= 0) return [];
    const score = finite(line?.score, 0);
    const touches = finite(line?.touches, 0);
    const distanceAtr = finite(line?.distanceAtr);
    return [{
      id,
      side,
      price,
      ...(score !== undefined && score <= 100 ? { score } : {}),
      ...(touches !== undefined && Number.isInteger(touches) ? { touches } : {}),
      ...(distanceAtr !== undefined ? { distanceAtr } : {}),
      ...(typeof line?.tradeEligible === "boolean" ? { tradeEligible: line.tradeEligible } : {}),
    }];
  }) : [];

  const rawFib = record(item.fibonacci);
  const fibDirection = enumText(rawFib?.direction);
  const fibOrientation = enumText(rawFib?.orientation);
  const rawFibStart = record(rawFib?.start);
  const rawFibEnd = record(rawFib?.end);
  const startPrice = finite(rawFibStart?.price, 0);
  const startTime = finite(rawFibStart?.time, 0);
  const endPrice = finite(rawFibEnd?.price, 0);
  const endTime = finite(rawFibEnd?.time, 0);
  const fibonacci = rawFib ? {
    ...(fibDirection ? { direction: fibDirection } : {}),
    ...(fibOrientation ? { orientation: fibOrientation } : {}),
    ...(startPrice !== undefined && startTime !== undefined ? { start: { price: startPrice, time: startTime } } : {}),
    ...(endPrice !== undefined && endTime !== undefined ? { end: { price: endPrice, time: endTime } } : {}),
    ...(Array.isArray(rawFib.levels) ? {
      levels: rawFib.levels.slice(0, MAX_ENGINE_FIB_LEVELS).flatMap((raw) => {
        const level = record(raw);
        const ratio = finite(level?.ratio);
        const price = finite(level?.price, 0);
        const role = enumText(level?.role);
        if (ratio === undefined || price === undefined || price <= 0 || !role) return [];
        const confluenceScore = finite(level?.confluenceScore, 0);
        const touchEpisodes = nonNegativeInteger(level?.touchEpisodes);
        const wickRejections = nonNegativeInteger(level?.wickRejections);
        const rejectionRate = finite(level?.rejectionRate, 0);
        const lastTouchedAt = level?.lastTouchedAt === undefined ? undefined : nonNegativeInteger(level.lastTouchedAt);
        const lastRejectedAt = level?.lastRejectedAt === undefined ? undefined : nonNegativeInteger(level.lastRejectedAt);
        const sourceFamilies = Array.isArray(level?.sourceFamilies)
          ? [...new Set(level.sourceFamilies.slice(0, 8).flatMap((source) => enumText(source) ? [enumText(source)!] : []))]
          : [];
        return [{
          ratio,
          price,
          role,
          ...(confluenceScore !== undefined && confluenceScore <= 100 ? { confluenceScore } : {}),
          ...(typeof level?.qualified === "boolean" ? { qualified: level.qualified } : {}),
          ...(sourceFamilies.length ? { sourceFamilies } : {}),
          ...(touchEpisodes !== undefined ? { touchEpisodes } : {}),
          ...(wickRejections !== undefined ? { wickRejections } : {}),
          ...(rejectionRate !== undefined && rejectionRate <= 1 ? { rejectionRate } : {}),
          ...(lastTouchedAt !== undefined ? { lastTouchedAt } : {}),
          ...(lastRejectedAt !== undefined ? { lastRejectedAt } : {}),
        }];
      }),
    } : {}),
  } : undefined;

  const rawIchi = record(item.ichimokuEngine);
  const ichiBias = enumText(rawIchi?.bias);
  const ichiRegime = enumText(rawIchi?.regime);
  const ichiConfidence = finite(rawIchi?.confidenceScore, 0);
  const ichimokuEngine = rawIchi ? {
    ...(ichiBias ? { bias: ichiBias } : {}),
    ...(ichiRegime ? { regime: ichiRegime } : {}),
    ...(ichiConfidence !== undefined ? { confidenceScore: ichiConfidence } : {}),
    ...(Array.isArray(rawIchi.reactions) ? {
      reactions: rawIchi.reactions.slice(0, MAX_ENGINE_REACTIONS).flatMap((raw) => {
        const reaction = record(raw);
        const component = enumText(reaction?.component);
        const event = enumText(reaction?.event);
        const direction = enumText(reaction?.direction);
        const price = finite(reaction?.price, 0);
        const strength = finite(reaction?.strength, 0);
        return component && event && direction && price !== undefined && price > 0
          && strength !== undefined && strength <= 1
          ? [{ component, event, direction, price, strength, confirmed: reaction?.confirmed === true }]
          : [];
      }),
    } : {}),
    ...(Array.isArray(rawIchi.targets) ? {
      targets: rawIchi.targets.slice(0, MAX_ENGINE_TARGETS).flatMap((raw) => {
        const target = record(raw);
        const rank = enumText(target?.rank);
        const direction = enumText(target?.direction);
        const low = finite(target?.low, 0);
        const high = finite(target?.high, 0);
        if (!rank || !direction || low === undefined || high === undefined || low > high) return [];
        const attractionScore = finite(target?.attractionScore, 0);
        const resistanceScore = finite(target?.resistanceScore, 0);
        return [{
          rank,
          direction,
          low,
          high,
          ...(attractionScore !== undefined && attractionScore <= 1 ? { attractionScore } : {}),
          ...(resistanceScore !== undefined && resistanceScore <= 1 ? { resistanceScore } : {}),
        }];
      }),
    } : {}),
    ...(Array.isArray(rawIchi.invalidations) ? {
      invalidations: rawIchi.invalidations.slice(0, MAX_ENGINE_INVALIDATIONS).flatMap((raw) => {
        const item = record(raw);
        const type = enumText(item?.type);
        const direction = enumText(item?.direction);
        const price = finite(item?.price, 0);
        return type && direction && price !== undefined && price > 0 ? [{ type, direction, price }] : [];
      }),
    } : {}),
  } : undefined;

  const rawVolume = record(item.volume);
  const liquidityZones = Array.isArray(rawVolume?.liquidityZones)
    ? rawVolume.liquidityZones.slice(0, MAX_ENGINE_LIQUIDITY_ZONES).flatMap((raw) => {
      const zone = normalizeZone(raw);
      return zone ? [zone] : [];
    })
    : [];
  const volumeState = enumText(rawVolume?.state);
  const poc = normalizeZone(rawVolume?.poc);
  const breakoutQuality = enumText(rawVolume?.breakoutQuality);
  const volume = rawVolume ? {
    ...(volumeState ? { state: volumeState } : {}),
    ...(typeof rawVolume.partial === "boolean" ? { partial: rawVolume.partial } : {}),
    ...(poc ? { poc } : {}),
    ...(liquidityZones.length ? { liquidityZones } : {}),
    ...(Number.isInteger(rawVolume.sweepCount) && Number(rawVolume.sweepCount) >= 0
      ? { sweepCount: Number(rawVolume.sweepCount) }
      : {}),
    ...(breakoutQuality ? { breakoutQuality } : {}),
  } : undefined;

  const result = {
    ...summary,
    ...(snapshots.length ? { snapshots } : {}),
    ...(structure && Object.keys(structure).length ? { structure } : {}),
    ...(priceMap && Object.keys(priceMap).length ? { priceMap } : {}),
    ...(pivot ? { pivot } : {}),
    ...(trendlines.length ? { trendlines } : {}),
    ...(fibonacci && Object.keys(fibonacci).length ? { fibonacci } : {}),
    ...(ichimokuEngine && Object.keys(ichimokuEngine).length ? { ichimokuEngine } : {}),
    ...(volume && Object.keys(volume).length ? { volume } : {}),
  } satisfies SidekickEngineContext;
  return Object.keys(result).length ? result : undefined;
}

/** Returns a safe, bounded context or null when the dashboard has no usable market data. */
export function normalizeSidekickWorkspaceContext(value: unknown): SidekickWorkspaceContext | null {
  const item = record(value);
  const market = record(item?.market);
  const contextId = text(item?.contextId, MAX_CONTEXT_ID_LENGTH);
  const symbol = text(market?.symbol, MAX_SYMBOL_LENGTH);
  const timeframe = text(market?.timeframe, MAX_TIMEFRAME_LENGTH);
  const currentPrice = finite(market?.currentPrice, 0);
  const candlesRecord = record(item?.candles);
  const primary = normalizeSeries(candlesRecord?.primary);
  if (!item || item.version !== 1 || !contextId || !symbol || !timeframe || currentPrice === undefined || currentPrice <= 0 || !primary) {
    return null;
  }

  const ticker = optionalNumbers(item.ticker, ["priceChangePercent", "highPrice", "lowPrice", "quoteVolume"]);
  const derivatives = optionalNumbers(item.derivatives, ["markPrice", "indexPrice", "fundingRate", "nextFundingTime", "openInterest", "longShortRatio"]);
  const indicatorNumbers = optionalNumbers(item.indicators, ["rsi14", "macd", "atr14"]);
  const rawIchimoku = record(record(item.indicators)?.ichimoku);
  const ichimokuNumbers = optionalNumbers(rawIchimoku, [
    "tenkan",
    "kijun",
    "cloudUpper",
    "cloudLower",
    "futureCloudUpper",
    "futureCloudLower",
    "chikouClearanceScore",
  ]);
  const ichimokuEnums = Object.fromEntries([
    "pricePosition",
    "tenkanVsKijun",
    "currentCloudPolarity",
    "futureCloudPolarity",
  ].flatMap((field) => {
    const enumValue = enumText(rawIchimoku?.[field]);
    return enumValue ? [[field, enumValue]] : [];
  }));
  const engine = normalizeEngine(item.engine);
  const ui = normalizeUi(item.ui);
  const scanner = normalizeScanner(item.scanner);
  const lower = normalizeSeries(candlesRecord?.lower);
  const higher = normalizeSeries(candlesRecord?.higher);
  const asOfCloseTime = finite(market?.asOfCloseTime, 0);
  const updatedAt = finite(market?.updatedAt, 0);

  return {
    version: 1,
    contextId,
    market: {
      symbol,
      timeframe,
      currentPrice,
      ...(market?.dataSource === "SERVER_BINANCE"
        || market?.dataSource === "CLIENT_BINANCE_LIVE"
        || market?.dataSource === "BROWSER_CONTEXT_FALLBACK"
        ? { dataSource: market.dataSource }
        : {}),
      ...(asOfCloseTime !== undefined ? { asOfCloseTime } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
      ...(Number.isInteger(market?.pricePrecision)
        && Number(market?.pricePrecision) >= 0
        && Number(market?.pricePrecision) <= 18
        ? { pricePrecision: Number(market?.pricePrecision) }
        : {}),
    },
    ...(Object.keys(ticker).length ? { ticker } : {}),
    ...(Object.keys(derivatives).length ? { derivatives } : {}),
    ...(Object.keys(indicatorNumbers).length || Object.keys(ichimokuNumbers).length || Object.keys(ichimokuEnums).length
      ? {
        indicators: {
          ...indicatorNumbers,
          ...(Object.keys(ichimokuNumbers).length || Object.keys(ichimokuEnums).length
            ? { ichimoku: { ...ichimokuNumbers, ...ichimokuEnums } }
            : {}),
        },
      }
      : {}),
    candles: {
      primary,
      ...(lower ? { lower } : {}),
      ...(higher ? { higher } : {}),
    },
    ...(engine ? { engine } : {}),
    ...(scanner ? { scanner } : {}),
    ...(ui ? { ui } : {}),
  };
}

export function sidekickWorkspaceFingerprint(context: SidekickWorkspaceContext): string {
  return `workspace:${context.contextId}`;
}

/** Compact JSON is easier for an LLM to inspect without lossy natural-language summaries. */
export function formatSidekickWorkspaceContext(context: SidekickWorkspaceContext): string {
  return JSON.stringify(context);
}
