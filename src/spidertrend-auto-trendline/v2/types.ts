export type EvidenceLevel =
  | "XAC_NHAN_TRUC_TIEP"
  | "XAC_NHAN_UI_BLACK_BOX"
  | "SUY_LUAN_RAT_MANH"
  | "SUY_LUAN_MANH"
  | "GIA_THUYET"
  | "CHUA_BIET"
  | "MAU_THUAN_NGUON";

export type ProfileEra =
  | "LEGACY_2018"
  | "LEGACY_2019"
  | "UNVERSIONED_DOCS"
  | "CURRENT_UI"
  | "SPIDERTREND_CANONICAL_V2";

export interface EvidenceTag {
  level: EvidenceLevel;
  claim: string;
  source: string;
  profile: ProfileEra;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  leftVwap?: number;
  rightVwap?: number;
}

export interface TruthWindow {
  startIndex: number;
  endIndex: number;
  mode: "LOCKED" | "LIVE";
  snapshotId: string;
}

export type LineSide = "RESISTANCE" | "SUPPORT";

export interface AnchorPoint {
  index: number;
  time: number;
  price: number;
  side: LineSide;
  isPointN: boolean;
  isPoint2N: boolean;
}

export interface TrendlineGeometry {
  id: string;
  side: LineSide;
  anchorA: AnchorPoint;
  anchorB: AnchorPoint;
  slopePerBar: number;
  intercept: number;
  sourcePairs: Array<[number, number]>;
}

export interface ReactionFlags {
  highN: boolean[];
  lowN: boolean[];
  high2N: boolean[];
  low2N: boolean[];
}

export interface BarInteraction {
  index: number;
  linePrice: number;
  highTouch: boolean;
  lowTouch: boolean;
  bounceUp: boolean;
  bounceDown: boolean;
  peakUp: boolean;
  peakDown: boolean;
  violation: boolean;
  point: boolean;
  point2x: boolean;
  deviation: number;
}

export interface FormulaContext {
  length: number;
  seriesLength: number;
  hits: number;
  points: number;
  points2x: number;
  bounceUp: number;
  bounceDown: number;
  peaksUp: number;
  peaksDown: number;
  violations: number;
  priceDev25: number;
  priceDev50: number;
  priceDev75: number;
}

export interface FormulaRow {
  id: string;
  title: string;
  expression: string;
  configuredColor: string;
  enabled: boolean;
}

export interface FormulaEvaluation {
  formulaId: string;
  trendSetKey: string;
  rawScore: number;
  rank: number;
  percentile: number;
}

export interface RankedTrendline {
  geometry: TrendlineGeometry;
  interactions: BarInteraction[];
  context: FormulaContext;
  evaluations: FormulaEvaluation[];
  allTrendSetMemberships: string[];
  ownerTrendSetKey?: string;
  ownerFormulaId?: string;
  passesProximity: boolean;
  proximityDistanceAtr: number;
}

export interface QualityAllocation {
  allIds: string[];
  moreIds: string[];
  mostRelevantIds: string[];
}

export interface TrendlineSnapshot {
  profileId: string;
  truthWindow: TruthWindow;
  reactionFlags: ReactionFlags;
  lines: RankedTrendline[];
  quality: QualityAllocation;
}

export type DrawingInput = "WICK" | "BODY";
export type ChartType = "CANDLE" | "RAINDROP";

export type UnknownPolicy = "THROW" | "USE_CANONICAL_CHOICE";

export interface TrendlineEngineProfile {
  id: string;
  era: ProfileEra;
  strictEvidenceMode: boolean;
  unknownPolicy: UnknownPolicy;

  chartType: ChartType;
  drawingInput: DrawingInput;

  atr: {
    period: number;
    method: "WILDER";
  };

  reaction: {
    hlLength: number;
    detector: "CENTERED_STRICT_EXTREMA";
    pairSpacingComparator: "GTE";
    requirePoint2xSubset: true;
  };

  geometry: {
    evaluationStart: "ANCHOR_A";
    evaluationEnd: "TRUTH_END";
    dedupePriceEpsilon: number;
  };

  gap: {
    islands: "RESPECT" | "IGNORE";
    detector: "TRUE_GAP_GT_ATR_FACTOR";
    atrFactor: number;
  };

  touch: {
    comparator: "EXACT" | "EPSILON";
    epsilon: number;
  };

  confirmation: {
    minimumDistinctPoints: number;
    includeAnchors: boolean;
  };

  bounce: {
    adjacency: "PREVIOUS_ONLY" | "NEXT_ONLY" | "BOTH_NEIGHBORS_NON_TOUCH";
  };

  peaks: {
    atrPeriod: number;
    atrFactor: number;
    adjacentProminence: "PREVIOUS" | "NEXT" | "MIN_BOTH";
    peakDownSource: "LOW_VS_LOW" | "HIGH_VS_HIGH";
  };

  violations: {
    rule: "BAR_RANGE_CROSS" | "CLOSE_CROSS" | "CLOSE_CROSS_NEXT_CONFIRM";
    equalityIsViolation: boolean;
  };

  candidateCap: {
    maxLines: 2000;
    stage: "POST_GEOMETRY_DEDUPE_PRE_SCORE";
    overflowOrder: "RECENT_SECOND_ANCHOR_THEN_LONGER";
  };

  formulas: FormulaRow[];

  ranking: {
    merge: "PER_FORMULA_PERCENTILE_UNION";
    dedupeWithinTrendSet: true;
    crossSetOwner: "BEST_PERCENTILE_THEN_FORMULA_ORDER";
  };

  quality: {
    moreFraction: number;
    mostRelevantFraction: 0.01;
    rounding: "CEIL_MIN_ONE";
  };

  proximity: {
    scope: "MOST_RELEVANT_ONLY";
    reference: "TRUTH_END_CLOSE";
    atrPeriod: 14;
    factor: number;
    ordering: "AFTER_QUALITY";
    backfill: "NO_BACKFILL" | "SCAN_AND_FILL";
  };

  rendering: {
    canonicalYDomain: "RAW_PRICE";
    logMode: "PROJECT_RAW_PRICE_TO_LOG";
  };
}
