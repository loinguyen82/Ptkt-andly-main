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
    method?: string;
    p?: number;
    r1?: number;
    r2?: number;
    r3?: number;
    r4?: number;
    s1?: number;
    s2?: number;
    s3?: number;
    s4?: number;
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
}
