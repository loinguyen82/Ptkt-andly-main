export type TrendlineSide = "UPPER" | "LOWER";
export type PriceScaleMode = "LINEAR" | "LOG";
export type QualityMode = "MOST_RELEVANT" | "MORE_LINES" | "ALL";

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  closed: boolean;
}

export interface ReactionPoint {
  id: string;
  index: number;
  time: number;
  price: number;
  side: TrendlineSide;
  segmentId: number;
  confirmedAtIndex: number;
}

export interface TrendlineGeometry {
  id: string;
  side: TrendlineSide;
  anchorA: ReactionPoint;
  anchorB: ReactionPoint;
  scaleMode: PriceScaleMode;
  slope: number;
  intercept: number;
}

export interface TrendlineTouch {
  index: number;
  time: number;
  price: number;
  isAnchor: boolean;
}

export interface TrendlineFeatures {
  hits: number;
  points: number;
  points2x: number;
  pointsHigh: number;
  pointsLow: number;
  pointsHigh2x: number;
  pointsLow2x: number;
  bounceUp: number;
  bounceDown: number;
  peaksUp: number;
  peaksDown: number;
  violations: number;
  length: number;
  seriesLength: number;
  priceDev25: number;
  priceDev50: number;
  priceDev75: number;
  rawPriceDev25: number;
  rawPriceDev50: number;
  rawPriceDev75: number;
  currentDistance: number;
  currentDistanceAtr: number;
  lastTouchIndex?: number;
  tradeEligible: boolean;
  touches: readonly TrendlineTouch[];
}

export type FormulaDirection = TrendlineSide | "BOTH";

export interface FormulaDefinition {
  id: string;
  name: string;
  expression: string;
  trendSetId: string;
  displayColor: string;
  directionHint: FormulaDirection;
}

export interface FormulaEvaluation {
  lineId: string;
  formulaId: string;
  trendSetId: string;
  rawScore: number;
  rank: number;
  percentile: number;
}

export interface FormulaNomination {
  lineId: string;
  ownerFormulaId: string;
  ownerTrendSetId: string;
  bestPercentile: number;
  rawOwnerScore: number;
}

export interface Trendline {
  id: string;
  geometry: TrendlineGeometry;
  features: TrendlineFeatures;
  nomination: FormulaNomination;
  semanticTrendSetId: string;
  displayColor: string;
  score?: TrendlineScore;
  supplemental?: boolean;
  membership: {
    inAll: boolean;
    inMoreLines: boolean;
    inMostRelevant: boolean;
  };
}

export type ReactionTiePolicy = "STRICT" | "FIRST" | "LAST" | "ALL_EQUAL";
export type PairDistancePolicy = "INDEX_DELTA_GTE_N" | "N_CANDLES_BETWEEN";
export type GapPolicy = "RESPECT" | "IGNORE";
export type MoreLinesPolicy =
  | { mode: "DISABLED_UNTIL_CALIBRATED" }
  | { mode: "LOOSE_GLOBAL_PERCENTILE"; percentile: number }
  | { mode: "PER_FORMULA_QUOTA_UNION"; quotaPerFormula: number };

export type MostRelevantSelectionPolicy =
  | "PROXIMITY_THEN_TOP_PERCENT"
  | "TOP_PERCENT_THEN_PROXIMITY_NO_BACKFILL"
  | "TOP_PERCENT_THEN_PROXIMITY_WITH_BACKFILL";

export interface EngineSettings {
  hlLength: number;
  reactionLeftBars: number;
  reactionRightBars: number;
  reactionTiePolicy: ReactionTiePolicy;
  pairDistancePolicy: PairDistancePolicy;
  gapPolicy: GapPolicy;
  atrLength: number;
  islandAtrFactor: number;
  priceScaleMode: PriceScaleMode;
  maxAllLines: number;
  minimumTradeTouches: number;
  touchTickTolerance: number;
  pointsWindow: number;
  peakAtrMultiplier: number;
  proximityAtrFactor: number;
  mostRelevantTopPercent: number;
  mostRelevantMaxLines: number;
  /** Minimum application score required for curated More/Most Relevant views. */
  minimumScore: number;
  mostRelevantSelectionPolicy: MostRelevantSelectionPolicy;
  minimumPerSide: number;
  moreLinesPolicy: MoreLinesPolicy;
  formulas: readonly FormulaDefinition[];
}

export interface EngineInput {
  symbol: string;
  timeframe: string;
  candles: readonly Candle[];
  tickSize: number;
  drawingInput?: "WICK" | "BODY";
  /**
   * Deprecated compatibility field. Production selection is exclusively
   * Trendline-native; this value is ignored, including when snapshot identity
   * is calculated. Cross-engine confluence belongs in the integration layer.
   */
  pivotRange?: { s3: number; r3: number };
  /** Deprecated compatibility field. Integration owns cross-engine confluence. */
  confluenceLevels?: readonly { price: number; strength: number }[];
  settings?: Partial<EngineSettings>;
}

export interface EngineDiagnostics {
  candleCount: number;
  segmentCount: number;
  reactionHighCount: number;
  reactionLowCount: number;
  latentPairCount: number;
  generatedGeometryCount: number;
  cappedGeometryCount: number;
  dedupedGeometryCount: number;
  allCount: number;
  moreCount: number;
  mostRelevantCount: number;
  capApplied: boolean;
  runtimeMs: number;
  warnings: string[];
  engineVersion?: "V1" | "V2" | "V1_FALLBACK";
}

export interface EngineOutput {
  snapshotId: string;
  symbol: string;
  timeframe: string;
  engineVersion?: "V1" | "V2" | "V1_FALLBACK";
  allLines: readonly Trendline[];
  moreLines: readonly Trendline[];
  mostRelevantLines: readonly Trendline[];
  diagnostics: EngineDiagnostics;
}

export type SignalType =
  | "LONG_BOUNCE"
  | "SHORT_BOUNCE"
  | "LONG_BREAKOUT"
  | "SHORT_BREAKDOWN";

export interface TradeSignal {
  id: string;
  symbol: string;
  timeframe: string;
  type: SignalType;
  sourceLineId: string;
  generatedAt: number;
  executionAt: "NEXT_CANDLE_OPEN";
  indicativeEntryPrice: number;
  stopPrice: number;
  target1: number;
  target2?: number;
  target3?: number;
  dynamicTargetLineId?: string;
  riskReward: number;
  confidence: number;
  status: "PENDING_NEXT_OPEN" | "ACTIVE" | "CANCELLED" | "TARGET_HIT" | "STOPPED";
}

export interface SignalSettings {
  minimumRiskReward: number;
  stopBufferTicks: number;
  targetAtrBand: number;
  enableBounceSignals: boolean;
  enableBreakoutSignals: boolean;
}

export interface TrendlineScore {
  totalScore: number;
  rejectionScore: number;
  touchScore: number;
  violationScore: number;
  confluenceScore: number;
  proximityScore: number;
  reasons: readonly string[];
}

export interface RenderableTrendline {
  id: string;
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
  side: TrendlineSide;
  color: string;
  width: number;
  dashed: boolean;
  opacity: number;
  semanticTrendSetId: string;
  supplemental?: boolean;
  nearTouch?: boolean;
}
