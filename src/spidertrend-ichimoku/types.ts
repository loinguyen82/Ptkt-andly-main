export type Timeframe =
  | "1M"
  | "3M"
  | "5M"
  | "15M"
  | "30M"
  | "1H"
  | "2H"
  | "4H"
  | "6H"
  | "8H"
  | "12H"
  | "1D"
  | "1W";

export interface Candle {
  symbol: string;
  timeframe: Timeframe;
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  isClosed: boolean;
}

export interface IchimokuParams {
  tenkanLength: number;
  kijunLength: number;
  displacement: number;
  senkouBLength: number;
}

export type MaybeNumber = number | undefined;
export type NumberSeries = MaybeNumber[];

export interface IchimokuSeries {
  tenkanRaw: NumberSeries;
  kijunRaw: NumberSeries;
  senkouARaw: NumberSeries;
  senkouBRaw: NumberSeries;
  chikouSource: NumberSeries;
  currentSpanA: NumberSeries;
  currentSpanB: NumberSeries;
  currentCloudUpper: NumberSeries;
  currentCloudLower: NumberSeries;
  futureSpanA: NumberSeries;
  futureSpanB: NumberSeries;
  senkouAPlot: NumberSeries;
  senkouBPlot: NumberSeries;
  chikouPlot: NumberSeries;
}

export interface DisplacedSeries {
  id: string;
  raw: NumberSeries;
  plotOffset: number;
  firstValidRawIndex: number;
}

export type RuleTruth = "TRUE" | "FALSE" | "UNDEFINED";

export type Bias = "BULLISH" | "BEARISH" | "NEUTRAL";

export type MarketRegime =
  | "STRONG_BULL"
  | "WEAK_BULL"
  | "BULL_PULLBACK"
  | "NEUTRAL_RANGE"
  | "TRANSITION"
  | "BEAR_PULLBACK"
  | "WEAK_BEAR"
  | "STRONG_BEAR";

export type IchimokuComponent =
  | "TENKAN"
  | "KIJUN"
  | "SENKOU_A"
  | "SENKOU_B"
  | "KUMO_UPPER"
  | "KUMO_LOWER"
  | "CHIKOU";

export type ReactionType =
  | "TOUCH"
  | "BOUNCE"
  | "REJECTION"
  | "BREAK"
  | "BREAK_CONFIRMED"
  | "RECLAIM"
  | "LOSS"
  | "CLEARANCE";

export interface ReactionEvent {
  id: string;
  component: IchimokuComponent;
  event: ReactionType;
  direction: Bias;
  timeframe: Timeframe;
  candleIndex: number;
  candleCloseTime: number;
  chartCoordinate: number;
  price: number;
  lineValue: number;
  strength: number;
  confirmed: boolean;
  reason: string;
}

export type EvidenceFamily =
  | "ICHIMOKU"
  | "STRUCTURE"
  | "GEOMETRY"
  | "LIQUIDITY"
  | "VOLUME"
  | "VOLATILITY"
  | "TIMEFRAME"
  | "MOMENTUM";

export interface Evidence {
  id: string;
  label: string;
  detail: string;
  family: EvidenceFamily;
  direction: Bias;
  score: number;
  redundancyGroup?: string;
  timeframe?: Timeframe;
  price?: number;
}

export interface RuleResult {
  ruleId: string;
  state: "TRIGGERED" | "ACTIVE" | "WEAKENING" | "INVALIDATED" | "UNDEFINED";
  direction: Bias;
  strength: number;
  confidenceContribution: number;
  timeframe: Timeframe;
  validFromCandle: number;
  expiresAfterBars?: number;
  evidence: Evidence[];
  contradictions: Evidence[];
  linkedChartObjects: string[];
  provisional: boolean;
}

export type ConfluenceSource =
  | "ICHIMOKU"
  | "PIVOT"
  | "TRENDLINE"
  | "SUPPLY_DEMAND"
  | "LIQUIDITY"
  | "FIBONACCI"
  | "VOLUME"
  | "VWAP"
  | "VOLATILITY"
  | "SESSION_LEVEL";

export interface ConfluenceLevel {
  id: string;
  source: ConfluenceSource;
  family: EvidenceFamily;
  priceMin: number;
  priceMax: number;
  strength: number;
  timeframe: Timeframe;
  label: string;
  metadata?: Record<string, unknown>;
}

export interface TargetZone {
  id: string;
  rank: "CHECKPOINT" | "X" | "Y" | "Z";
  direction: Bias;
  priceMin: number;
  priceMax: number;
  representativePrice: number;
  distancePercentMin: number;
  distancePercentMid: number;
  distancePercentMax: number;
  distanceAtr: number;
  confluences: ConfluenceLevel[];
  attractionScore: number;
  resistanceScore: number;
  reachabilityScore: number;
  breakScore: number;
  touchProbability?: number;
  breakProbability?: number;
}

export interface PathSegment {
  fromPrice: number;
  toPrice: number;
  obstacleDensity: number;
  expectedSpeed: "FAST" | "NORMAL" | "SLOW";
  obstacles: ConfluenceLevel[];
  likelyBehavior: "IMPULSE" | "RETEST" | "CONSOLIDATION" | "REACTION" | "BREAKOUT_TEST";
}

export interface InvalidationLevel {
  type: "SOFT" | "STRUCTURAL" | "FULL";
  price: number;
  label: string;
  source: string;
  direction: Bias;
}

export interface Scenario {
  id: string;
  type: "PRIMARY" | "ALTERNATIVE" | "FAILURE";
  direction: Bias | "SIDEWAYS";
  narrative: string;
  triggerConditions: string[];
  continuationConditions: string[];
  invalidationConditions: string[];
  path: PathSegment[];
  targets: TargetZone[];
  confidenceScore: number;
  calibratedProbability?: number;
}

export interface TimeframeContextRow {
  timeframe: Timeframe;
  regime: MarketRegime;
  bias: Bias;
  confidenceScore: number;
  lastClosedCandleTime: number;
  relationshipToPrimary: "ALIGNED" | "CONFLICTING" | "NEUTRAL";
}

export interface IchimokuFeatures {
  pricePosition: "ABOVE_KUMO" | "INSIDE_KUMO" | "BELOW_KUMO" | "UNDEFINED";
  tenkanVsKijun: "ABOVE" | "EQUAL" | "BELOW" | "UNDEFINED";
  currentCloudPolarity: "BULLISH" | "FLAT" | "BEARISH" | "UNDEFINED";
  futureCloudPolarity: "BULLISH" | "FLAT" | "BEARISH" | "UNDEFINED";
  tenkanSlope: number;
  kijunSlope: number;
  spanASlope: number;
  spanBSlope: number;
  cloudThickness: number;
  cloudThicknessAtr: number;
  cloudExpansionRate: number;
  tenkanFlatBars: number;
  kijunFlatBars: number;
  spanAFlatBars: number;
  spanBFlatBars: number;
  futureSpanAFlatBars: number;
  futureSpanBFlatBars: number;
  distanceToTenkanAtr: number;
  distanceToKijunAtr: number;
  distanceToCloudAtr: number;
  chikouClearanceScore: number;
  chikouObstacleCount: number;
  kumoTwistDistanceBars?: number;
}

export interface DataQualityReport {
  candleCount: number;
  missingCandles: number;
  duplicateCandles: number;
  ichimokuReady: boolean;
  chikouCloudReady: boolean;
  structureReady: boolean;
  warnings: string[];
}

export type ActionState =
  | "WAIT"
  | "WATCH"
  | "SETUP_FORMING"
  | "CONFIRMED"
  | "WEAKENING"
  | "INVALIDATED";

export type SignalClarity = "LOW" | "MEDIUM" | "HIGH";

export type DisplayLevelRole =
  | "REACTION"
  | "BULLISH_CONFIRMATION"
  | "BEARISH_CONFIRMATION"
  | "CHECKPOINT"
  | "TARGET_X"
  | "TARGET_Y"
  | "TARGET_Z"
  | "SOFT_INVALIDATION"
  | "STRUCTURAL_INVALIDATION"
  | "FULL_INVALIDATION";

export interface DisplayLevel {
  role: DisplayLevelRole;
  label: string;
  priceMin: number;
  priceMax: number;
  explanation: string;
  active: boolean;
}

export interface DecisionBranch {
  direction: "BULLISH" | "BEARISH";
  title: string;
  state: "LOCKED" | "AVAILABLE" | "ACTIVE" | "FAILED";
  triggerPrice?: number;
  triggerText: string;
  steps: string[];
  targetSummary?: string;
}

export interface ConfidenceBreakdownItem {
  family: EvidenceFamily;
  label: string;
  score: number;
  maxScore: number;
  reason: string;
}

export interface AnalysisChange {
  field: "ACTION" | "BIAS" | "REGIME" | "CONFIDENCE" | "TARGET" | "REACTION" | "NO_CHANGE";
  previous?: string;
  current: string;
  reason: string;
}

export interface PlainReactionExplanation {
  component: IchimokuComponent;
  event: ReactionType;
  title: string;
  explanation: string;
  price: number;
  chartCoordinate: number;
  confirmed: boolean;
}

export interface NaturalLanguageAnalysis {
  actionState: ActionState;
  signalClarity: SignalClarity;

  headline: string;
  summary: string;
  actionAdvice: string;

  currentPosition: string;
  currentReaction?: PlainReactionExplanation;

  bullishConfirmation: DecisionBranch;
  bearishConfirmation: DecisionBranch;

  bullishPath: string[];
  bearishPath: string[];
  nextCandleWatch: string;

  reasons: string[];
  warnings: string[];
  levelMap: DisplayLevel[];

  confidenceExplanation: string;
  confidenceBreakdown: ConfidenceBreakdownItem[];
  changeLog: AnalysisChange[];

  pathNarrative: string;
  targetNarratives: string[];
  invalidationNarrative: string;
  mtfNarrative: string;
  changeNarrative?: string;
}

export interface IchimokuAnalysisSnapshot {
  version: string;
  symbol: string;
  timeframe: Timeframe;
  candleOpenTime: number;
  candleCloseTime: number;
  generatedAt: number;
  provisional: false;
  params: IchimokuParams;
  features: IchimokuFeatures;
  bias: Bias;
  regime: MarketRegime;
  confidenceScore: number;
  calibratedProbability?: number;
  activeRules: RuleResult[];
  reactions: ReactionEvent[];
  primaryScenario: Scenario;
  alternativeScenario: Scenario;
  failureScenario: Scenario;
  targets: TargetZone[];
  invalidations: InvalidationLevel[];
  confluences: ConfluenceLevel[];
  contradictions: Evidence[];
  timeframeContext: TimeframeContextRow[];
  explanation: NaturalLanguageAnalysis;
  dataQuality: DataQualityReport;
  ichimoku: IchimokuSeries;
  atr: NumberSeries;
}
