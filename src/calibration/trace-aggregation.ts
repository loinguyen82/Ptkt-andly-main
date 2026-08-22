import type { CalibrationReport, CalibrationSegment } from "./confidence-calibration";
import type { ScenarioReplayTrace } from "@/replay/scenario-trace";

export interface CalibrationObservation {
  trace: ScenarioReplayTrace;
  predictedProbability: number;
}

const isResolved = (observation: CalibrationObservation) => Boolean(
  observation.trace.outcome
  && observation.trace.outcome.outcome !== "AMBIGUOUS_INTRABAR_ORDER",
);

function wilsonIntervalWidth(successes: number, sampleCount: number): number {
  if (sampleCount <= 0) return 1;
  const z = 1.96;
  const rate = successes / sampleCount;
  const denominator = 1 + z * z / sampleCount;
  const margin = z * Math.sqrt(rate * (1 - rate) / sampleCount + z * z / (4 * sampleCount * sampleCount)) / denominator;
  return Math.min(1, margin * 2);
}

export function aggregateCalibration(
  segment: CalibrationSegment,
  observations: readonly CalibrationObservation[],
): CalibrationReport {
  for (const observation of observations) {
    if (!Number.isFinite(observation.predictedProbability)
      || observation.predictedProbability < 0
      || observation.predictedProbability > 1) {
      throw new Error("Predicted calibration probability must be between 0 and 1");
    }
  }
  const resolved = observations.filter(isResolved);

  const sampleCount = resolved.length;
  const outcomes = resolved.map((observation) => observation.trace.outcome?.outcome === "TARGET_X" ? 1 : 0);
  const wins = outcomes.reduce((sum, outcome) => sum + outcome, 0);
  const meanPredictedProbability = sampleCount
    ? resolved.reduce((sum, observation) => sum + observation.predictedProbability, 0) / sampleCount
    : 0;
  const observedHitRate = sampleCount ? wins / sampleCount : 0;
  const brierScore = sampleCount
    ? resolved.reduce((sum, observation, index) => sum + (observation.predictedProbability - outcomes[index]) ** 2, 0) / sampleCount
    : 1;

  const bins = new Map<number, { predicted: number; outcomes: number; count: number }>();
  resolved.forEach((observation, index) => {
    const bin = Math.min(9, Math.floor(observation.predictedProbability * 10));
    const current = bins.get(bin) ?? { predicted: 0, outcomes: 0, count: 0 };
    current.predicted += observation.predictedProbability;
    current.outcomes += outcomes[index];
    current.count += 1;
    bins.set(bin, current);
  });
  const reliabilityError = sampleCount
    ? [...bins.values()].reduce((error, bin) => (
      error + bin.count / sampleCount * Math.abs(bin.predicted / bin.count - bin.outcomes / bin.count)
    ), 0)
    : 1;

  return {
    version: `calibration:${segment.engineVersion}`,
    segment,
    sampleCount,
    reliabilityError,
    confidenceIntervalWidth: wilsonIntervalWidth(wins, sampleCount),
    meanPredictedProbability,
    observedHitRate,
    brierScore,
  };
}
