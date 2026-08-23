import { confirmedCandles, type Candle } from "@/core/types";
import { candleFingerprint, fingerprint } from "@/core/fingerprint";
import type { LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { replayScenarioLifecycle } from "@/replay/scenario-replay";
import type { Outcome } from "@/replay/replay-runner";
import { buildFourTabTrainingSnapshot } from "./four-tab-training-builder";
import { aggregateCalibration, type CalibrationObservation } from "./trace-aggregation";
import { probabilityGate, type CalibrationReport, type CalibrationSegment } from "./confidence-calibration";

export interface WalkForwardScenario {
  modelSnapshotId: string;
  direction: "BULLISH" | "BEARISH";
  trigger: LevelCluster;
  invalidation: LevelCluster;
  targetX: LevelCluster;
  predictedProbability: number;
  /** Optional for legacy builders. The probability gate remains closed without matching provenance. */
  trainingCutoffCloseTime?: number;
  /** Fingerprint of every closed training series used by the scenario. */
  trainingFingerprint?: string;
}

export interface WalkForwardTrainingContext {
  segment: CalibrationSegment;
  tickSize: number;
  trainCandles: readonly Candle[];
  /** Primary plus every auxiliary timeframe, all sliced at the same training cutoff. */
  trainSeries: Readonly<Record<string, readonly Candle[]>>;
  trainStart: number;
  trainEnd: number;
  testStart: number;
  testEnd: number;
  trainingCutoffCloseTime: number;
  trainingFingerprint: string;
}

export type WalkForwardScenarioBuilder = (context: WalkForwardTrainingContext) => WalkForwardScenario | null;

export interface WalkForwardInput {
  segment: CalibrationSegment;
  candles: readonly Candle[];
  /** Closed auxiliary histories keyed by timeframe, for example 15M/4H/1D. */
  auxiliaryCandles?: Readonly<Record<string, readonly Candle[]>>;
  tickSize: number;
  trainBars: number;
  testBars: number;
  stepBars: number;
  buildScenario?: WalkForwardScenarioBuilder;
}

export interface WalkForwardWindowEvaluation {
  trainStart: number;
  testStart: number;
  testEnd: number;
  status: "EVALUATED" | "NO_ACTIONABLE_SCENARIO" | "INVALID_SCENARIO";
  modelSnapshotId?: string;
  predictedProbability?: number;
  trainingCutoffCloseTime?: number;
  provenance?: "VERIFIED" | "LEGACY_UNVERIFIED";
  outcome?: Outcome;
  reason?: "INVALID_GEOMETRY" | "TRAINING_PROVENANCE_MISMATCH" | "REPLAY_ERROR";
}

export interface WalkForwardResult {
  report: CalibrationReport;
  gate: ReturnType<typeof probabilityGate>;
  windows: readonly { trainStart: number; testStart: number; testEnd: number }[];
  evaluations: readonly WalkForwardWindowEvaluation[];
}

function confidenceProbability(label: string): number {
  if (label === "Cao") return 0.8;
  if (label.startsWith("Kh")) return 0.65;
  if (label.startsWith("Trung")) return 0.5;
  return 0.35;
}

export const buildFourTabWalkForwardScenario: WalkForwardScenarioBuilder = (context) => {
  const last = context.trainCandles.at(-1);
  if (!last) return null;
  const built = buildFourTabTrainingSnapshot({
    symbol: context.segment.symbol,
    timeframe: context.segment.timeframe,
    tickSize: context.tickSize,
    asOfCloseTime: context.trainingCutoffCloseTime,
    seriesByTimeframe: context.trainSeries,
  });
  if (!built?.protectedComplete || !built.mtfComplete) return null;
  const snapshot = built.snapshot;
  const primary = snapshot.decisionScenario.branches?.find((branch) => branch.type === "PRIMARY");
  if (!primary || primary.direction === "NEUTRAL" || !primary.checkpoint || !primary.invalidation || !primary.targetX) return null;
  return {
    modelSnapshotId: snapshot.snapshotId,
    direction: primary.direction,
    trigger: primary.checkpoint,
    invalidation: primary.invalidation,
    targetX: primary.targetX,
    predictedProbability: confidenceProbability(snapshot.decisionScenario.confidence),
    trainingCutoffCloseTime: context.trainingCutoffCloseTime,
    trainingFingerprint: context.trainingFingerprint,
  };
};

function scenarioIsValid(scenario: WalkForwardScenario): boolean {
  const trigger = (scenario.trigger.zone.low + scenario.trigger.zone.high) / 2;
  const invalidation = (scenario.invalidation.zone.low + scenario.invalidation.zone.high) / 2;
  const target = (scenario.targetX.zone.low + scenario.targetX.zone.high) / 2;
  return Boolean(scenario.modelSnapshotId.trim())
    && [trigger, invalidation, target, scenario.predictedProbability].every(Number.isFinite)
    && scenario.predictedProbability >= 0
    && scenario.predictedProbability <= 1
    && (scenario.direction === "BULLISH"
      ? invalidation < trigger && target > trigger
      : invalidation > trigger && target < trigger);
}

function scenarioProvenance(
  scenario: WalkForwardScenario,
  context: Pick<WalkForwardTrainingContext, "trainingCutoffCloseTime" | "trainingFingerprint">,
): "VERIFIED" | "LEGACY_UNVERIFIED" | "MISMATCH" {
  const hasCutoff = scenario.trainingCutoffCloseTime !== undefined;
  const hasFingerprint = scenario.trainingFingerprint !== undefined;
  if (!hasCutoff && !hasFingerprint) return "LEGACY_UNVERIFIED";
  if (!hasCutoff || !hasFingerprint) return "MISMATCH";
  return scenario.trainingCutoffCloseTime === context.trainingCutoffCloseTime
    && scenario.trainingFingerprint === context.trainingFingerprint
    ? "VERIFIED"
    : "MISMATCH";
}

function immutableTrainingSlice(candles: readonly Candle[], start: number, end: number): readonly Candle[] {
  return Object.freeze(candles.slice(start, end).map((candle) => Object.freeze({ ...candle })));
}

function immutableSeriesThrough(candles: readonly Candle[], cutoff: number): readonly Candle[] {
  return Object.freeze(confirmedCandles(candles, cutoff).map((candle) => Object.freeze({ ...candle })));
}

function trainingSeries(
  input: WalkForwardInput,
  primary: readonly Candle[],
  cutoff: number,
): Readonly<Record<string, readonly Candle[]>> {
  const entries = Object.entries(input.auxiliaryCandles ?? {})
    .filter(([timeframe]) => timeframe !== input.segment.timeframe)
    .map(([timeframe, candles]) => [timeframe, immutableSeriesThrough(candles, cutoff)] as const);
  return Object.freeze(Object.fromEntries([
    ...entries,
    [input.segment.timeframe, primary] as const,
  ]));
}

function compositeTrainingFingerprint(
  series: Readonly<Record<string, readonly Candle[]>>,
  cutoff: number,
): string {
  return fingerprint(Object.entries(series)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([timeframe, candles]) => ({ timeframe, fingerprint: candleFingerprint(candles, cutoff) })));
}

export function runWalkForward(input: WalkForwardInput): WalkForwardResult {
  for (const [name, value] of [["trainBars", input.trainBars], ["testBars", input.testBars], ["stepBars", input.stepBars]] as const) {
    if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  }
  if (!input.segment.symbol.trim() || !input.segment.timeframe.trim() || !input.segment.regime.trim() || !input.segment.engineVersion.trim()) {
    throw new Error("Calibration segment is invalid");
  }
  if (!Number.isFinite(input.tickSize) || input.tickSize <= 0) throw new Error("Calibration tickSize is invalid");

  const candles = confirmedCandles(input.candles, Number.MAX_SAFE_INTEGER);
  for (const auxiliary of Object.values(input.auxiliaryCandles ?? {})) confirmedCandles(auxiliary, Number.MAX_SAFE_INTEGER);
  const builder = input.buildScenario ?? buildFourTabWalkForwardScenario;
  const observations: CalibrationObservation[] = [];
  const windows: { trainStart: number; testStart: number; testEnd: number }[] = [];
  const evaluations: WalkForwardWindowEvaluation[] = [];
  let provenanceVerifiedCount = 0;
  let provenanceUnverifiedCount = 0;
  let lookaheadRejectedCount = 0;

  for (let testStart = input.trainBars; testStart + input.testBars <= candles.length; testStart += input.stepBars) {
    const trainStart = testStart - input.trainBars;
    const testEnd = testStart + input.testBars;
    const trainCandles = immutableTrainingSlice(candles, trainStart, testStart);
    const testCandles = candles.slice(testStart, testEnd);
    const window = { trainStart, testStart, testEnd };
    windows.push(window);
    const trainingCutoffCloseTime = trainCandles.at(-1)!.closeTime;
    const trainSeries = trainingSeries(input, trainCandles, trainingCutoffCloseTime);
    const trainingFingerprint = compositeTrainingFingerprint(trainSeries, trainingCutoffCloseTime);
    if (trainingCutoffCloseTime > testCandles[0].openTime) {
      throw new Error("Walk-forward train/test windows overlap in time");
    }
    const context: WalkForwardTrainingContext = {
      segment: input.segment,
      tickSize: input.tickSize,
      trainCandles,
      trainSeries,
      trainStart,
      trainEnd: testStart,
      testStart,
      testEnd,
      trainingCutoffCloseTime,
      trainingFingerprint,
    };
    const scenario = builder(context);
    if (!scenario) {
      evaluations.push({ ...window, status: "NO_ACTIONABLE_SCENARIO", trainingCutoffCloseTime });
      continue;
    }
    if (!scenarioIsValid(scenario)) {
      evaluations.push({ ...window, status: "INVALID_SCENARIO", modelSnapshotId: scenario.modelSnapshotId, trainingCutoffCloseTime, reason: "INVALID_GEOMETRY" });
      continue;
    }
    const provenance = scenarioProvenance(scenario, context);
    if (provenance === "MISMATCH") {
      lookaheadRejectedCount += 1;
      evaluations.push({ ...window, status: "INVALID_SCENARIO", modelSnapshotId: scenario.modelSnapshotId, trainingCutoffCloseTime, reason: "TRAINING_PROVENANCE_MISMATCH" });
      continue;
    }
    try {
      const trace = replayScenarioLifecycle({
        symbol: input.segment.symbol,
        timeframe: input.segment.timeframe,
        direction: scenario.direction,
        candles: testCandles,
        trigger: scenario.trigger,
        invalidation: scenario.invalidation,
        targetX: scenario.targetX,
        structureClear: true,
      });
      observations.push({ trace, predictedProbability: scenario.predictedProbability });
      if (provenance === "VERIFIED") provenanceVerifiedCount += 1;
      else provenanceUnverifiedCount += 1;
      evaluations.push({
        ...window,
        status: "EVALUATED",
        modelSnapshotId: scenario.modelSnapshotId,
        predictedProbability: scenario.predictedProbability,
        trainingCutoffCloseTime,
        provenance,
        outcome: trace.outcome?.outcome,
      });
    } catch {
      evaluations.push({ ...window, status: "INVALID_SCENARIO", modelSnapshotId: scenario.modelSnapshotId, trainingCutoffCloseTime, reason: "REPLAY_ERROR" });
    }
  }

  const base = aggregateCalibration(input.segment, observations);
  const resolved = observations.filter((observation) => observation.trace.outcome && observation.trace.outcome.outcome !== "AMBIGUOUS_INTRABAR_ORDER");
  const wins = resolved.filter((observation) => observation.trace.outcome?.outcome === "TARGET_X").length;
  const ambiguousCount = observations.filter((observation) => observation.trace.outcome?.outcome === "AMBIGUOUS_INTRABAR_ORDER").length;
  const unresolvedCount = observations.filter((observation) => !observation.trace.outcome).length;
  const report: CalibrationReport = {
    ...base,
    walkForward: {
      protocol: "ROLLING_ORIGIN_OOS_V1",
      trainBars: input.trainBars,
      testBars: input.testBars,
      stepBars: input.stepBars,
      windowCount: windows.length,
      evaluatedWindowCount: observations.length,
      skippedWindowCount: windows.length - observations.length,
      resolvedCount: resolved.length,
      ambiguousCount,
      unresolvedCount,
      provenanceVerifiedCount,
      provenanceUnverifiedCount,
      lookaheadRejectedCount,
      winRate: resolved.length ? wins / resolved.length : 0,
      generatedAt: Date.now(),
    },
  };
  return { report, gate: probabilityGate(report), windows, evaluations };
}
