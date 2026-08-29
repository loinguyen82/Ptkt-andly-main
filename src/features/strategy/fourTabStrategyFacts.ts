import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { isActionableRoute } from "@/integration/four-tab-snapshot-v2";
import type { StrategyFacts } from "./ruleEngine";
import type { StrategyScript } from "./strategyScript";

export const FOUR_TAB_STRATEGY_FACTS = {
  symbol: "market.symbol",
  timeframe: "market.timeframe",
  close: "market.close",
  structureDirection: "structure.direction",
  structureLatestEvent: "structure.latestEvent",
  scenarioState: "scenario.state",
  scenarioDirection: "scenario.direction",
  scenarioConfidence: "scenario.confidence",
  scenarioConfidenceRank: "scenario.confidenceRank",
  routeActionable: "route.actionable",
  checkpointPrice: "route.checkpoint.price",
  checkpointStrength: "route.checkpoint.strength",
  checkpointIndependentSources: "route.checkpoint.independentSources",
  checkpointDistancePercent: "route.checkpoint.distancePercent",
  targetXPrice: "route.targetX.price",
  targetXDistancePercent: "route.targetX.distancePercent",
  invalidationPrice: "route.invalidation.price",
  invalidationDistancePercent: "route.invalidation.distancePercent",
  obstacleCount: "route.obstacleCount",
  participationLabel: "participation.label",
  participationPartial: "participation.partial",
  participationSweepCount: "participation.sweepCount",
  participationBreakoutQuality: "participation.breakoutQuality",
  mtfLowerAvailable: "mtf.lowerAvailable",
  mtfHigherAvailable: "mtf.higherAvailable",
  mtfCounterTrend: "mtf.counterTrend",
  coverageLabel: "coverage.label",
  coverageAvailableCount: "coverage.availableCount",
  coverageMissingCount: "coverage.missingCount",
  evidenceGroupCount: "evidence.groupCount",
  checkpointBoundaryState: "boundary.checkpoint.state",
  checkpointBoundaryReason: "boundary.checkpoint.reason",
  checkpointBoundaryTransition: "boundary.checkpoint.transition",
  checkpointBoundaryDistanceBps: "boundary.checkpoint.distanceBps",
  checkpointBoundaryTouchedThisCandle: "boundary.checkpoint.touchedThisCandle",
  checkpointBoundaryTouchCount: "boundary.checkpoint.touchCount",
  checkpointBoundaryBreakStreak: "boundary.checkpoint.breakStreak",
  checkpointBoundaryLastTouchedAt: "boundary.checkpoint.lastTouchedAt",
  targetXBoundaryState: "boundary.targetX.state",
  targetXBoundaryReason: "boundary.targetX.reason",
  targetXBoundaryTransition: "boundary.targetX.transition",
  targetXBoundaryDistanceBps: "boundary.targetX.distanceBps",
  targetXBoundaryTouchedThisCandle: "boundary.targetX.touchedThisCandle",
  targetXBoundaryTouchCount: "boundary.targetX.touchCount",
  targetXBoundaryBreakStreak: "boundary.targetX.breakStreak",
  targetXBoundaryLastTouchedAt: "boundary.targetX.lastTouchedAt",
  invalidationBoundaryState: "boundary.invalidation.state",
  invalidationBoundaryReason: "boundary.invalidation.reason",
  invalidationBoundaryTransition: "boundary.invalidation.transition",
  invalidationBoundaryDistanceBps: "boundary.invalidation.distanceBps",
  invalidationBoundaryTouchedThisCandle: "boundary.invalidation.touchedThisCandle",
  invalidationBoundaryTouchCount: "boundary.invalidation.touchCount",
  invalidationBoundaryBreakStreak: "boundary.invalidation.breakStreak",
  invalidationBoundaryLastTouchedAt: "boundary.invalidation.lastTouchedAt",
} as const;

const FOUR_TAB_FACT_NAMES = new Set<string>(Object.values(FOUR_TAB_STRATEGY_FACTS));

export function strategyScriptCompatibleWithFourTabFacts(script: StrategyScript): boolean {
  return script.timeframePolicy === "PRIMARY"
    && script.conditions.length > 0
    && script.conditions.every((condition) => (
      FOUR_TAB_FACT_NAMES.has(condition.fact) && !condition.timeframe?.trim()
    ));
}

function clusterMidpoint(cluster: LevelCluster | undefined): number | undefined {
  if (!cluster) return undefined;
  const midpoint = (cluster.zone.low + cluster.zone.high) / 2;
  return Number.isFinite(midpoint) ? midpoint : undefined;
}

function distancePercent(price: number | undefined, close: number): number | undefined {
  if (price === undefined || !Number.isFinite(close) || close <= 0) return undefined;
  return ((price - close) / close) * 100;
}

function confidenceRank(confidence: FourTabAnalysisSnapshot["decisionScenario"]["confidence"]): number {
  if (confidence === "Cao") return 4;
  if (confidence === "Khá") return 3;
  if (confidence === "Trung bình") return 2;
  return 1;
}

export function fourTabStrategyFacts(
  snapshot: FourTabAnalysisSnapshot,
  marketClose: number,
  lifecycleFacts: StrategyFacts = {},
): StrategyFacts {
  const checkpointPrice = clusterMidpoint(snapshot.priceMap.checkpoint);
  const targetXPrice = clusterMidpoint(snapshot.priceMap.targetX);
  const invalidationPrice = clusterMidpoint(snapshot.priceMap.invalidation);
  const mtf = snapshot.dataCoverage?.mtfContext;

  return {
    [FOUR_TAB_STRATEGY_FACTS.symbol]: snapshot.symbol,
    [FOUR_TAB_STRATEGY_FACTS.timeframe]: snapshot.primaryTimeframe,
    [FOUR_TAB_STRATEGY_FACTS.close]: Number.isFinite(marketClose) && marketClose > 0 ? marketClose : undefined,
    [FOUR_TAB_STRATEGY_FACTS.structureDirection]: snapshot.directionStructure.direction,
    [FOUR_TAB_STRATEGY_FACTS.structureLatestEvent]: snapshot.directionStructure.latestEvent,
    [FOUR_TAB_STRATEGY_FACTS.scenarioState]: snapshot.decisionScenario.state,
    [FOUR_TAB_STRATEGY_FACTS.scenarioDirection]: snapshot.decisionScenario.direction,
    [FOUR_TAB_STRATEGY_FACTS.scenarioConfidence]: snapshot.decisionScenario.confidence,
    [FOUR_TAB_STRATEGY_FACTS.scenarioConfidenceRank]: confidenceRank(snapshot.decisionScenario.confidence),
    [FOUR_TAB_STRATEGY_FACTS.routeActionable]: isActionableRoute(
      snapshot.decisionScenario.direction,
      snapshot.priceMap.checkpoint,
      snapshot.priceMap.targetX,
      snapshot.priceMap.invalidation,
    ),
    [FOUR_TAB_STRATEGY_FACTS.checkpointPrice]: checkpointPrice,
    [FOUR_TAB_STRATEGY_FACTS.checkpointStrength]: snapshot.priceMap.checkpoint?.strengthScore,
    [FOUR_TAB_STRATEGY_FACTS.checkpointIndependentSources]: snapshot.priceMap.checkpoint?.independentSourceCount,
    [FOUR_TAB_STRATEGY_FACTS.checkpointDistancePercent]: distancePercent(checkpointPrice, marketClose),
    [FOUR_TAB_STRATEGY_FACTS.targetXPrice]: targetXPrice,
    [FOUR_TAB_STRATEGY_FACTS.targetXDistancePercent]: distancePercent(targetXPrice, marketClose),
    [FOUR_TAB_STRATEGY_FACTS.invalidationPrice]: invalidationPrice,
    [FOUR_TAB_STRATEGY_FACTS.invalidationDistancePercent]: distancePercent(invalidationPrice, marketClose),
    [FOUR_TAB_STRATEGY_FACTS.obstacleCount]: snapshot.priceMap.obstacleCount,
    [FOUR_TAB_STRATEGY_FACTS.participationLabel]: snapshot.participationLiquidity.label,
    [FOUR_TAB_STRATEGY_FACTS.participationPartial]: snapshot.participationLiquidity.partial,
    [FOUR_TAB_STRATEGY_FACTS.participationSweepCount]: snapshot.participationLiquidity.sweepCount,
    [FOUR_TAB_STRATEGY_FACTS.participationBreakoutQuality]: snapshot.participationLiquidity.breakoutQuality,
    [FOUR_TAB_STRATEGY_FACTS.mtfLowerAvailable]: mtf ? mtf.lowerTiming === "AVAILABLE" : undefined,
    [FOUR_TAB_STRATEGY_FACTS.mtfHigherAvailable]: mtf ? mtf.higherRegime === "AVAILABLE" : undefined,
    [FOUR_TAB_STRATEGY_FACTS.mtfCounterTrend]: mtf?.counterTrend,
    [FOUR_TAB_STRATEGY_FACTS.coverageLabel]: snapshot.dataCoverage?.label,
    [FOUR_TAB_STRATEGY_FACTS.coverageAvailableCount]: snapshot.dataCoverage?.availableTimeframes.length,
    [FOUR_TAB_STRATEGY_FACTS.coverageMissingCount]: snapshot.dataCoverage?.missingTimeframes.length,
    [FOUR_TAB_STRATEGY_FACTS.evidenceGroupCount]: snapshot.evidenceGroupCount,
    ...lifecycleFacts,
  };
}

export function fourTabStrategySnapshotIds(snapshot: FourTabAnalysisSnapshot): string[] {
  const retained = Object.values(snapshot.retainedEngineSnapshotIds ?? {}).flatMap((ids) => [...ids]);
  return [...new Set([
    snapshot.snapshotId,
    ...Object.values(snapshot.engineSnapshotIds),
    ...retained,
  ])]
    .map((id) => id.trim())
    .filter(Boolean)
    .sort();
}
