export interface CalibrationSegment { symbol: string; timeframe: string; regime: string; engineVersion: string; }
export type WalkForwardProtocol = "ROLLING_ORIGIN_OOS_V1";
export interface WalkForwardMetrics {
  protocol: WalkForwardProtocol;
  trainBars: number;
  testBars: number;
  stepBars: number;
  windowCount: number;
  evaluatedWindowCount: number;
  skippedWindowCount: number;
  resolvedCount: number;
  ambiguousCount: number;
  unresolvedCount: number;
  provenanceVerifiedCount: number;
  provenanceUnverifiedCount: number;
  lookaheadRejectedCount: number;
  winRate: number;
  generatedAt: number;
}
export interface CalibrationReport {
  version: string;
  segment: CalibrationSegment;
  sampleCount: number;
  reliabilityError: number;
  confidenceIntervalWidth: number;
  meanPredictedProbability?: number;
  observedHitRate?: number;
  brierScore?: number;
  walkForward?: WalkForwardMetrics;
}
export interface ProbabilityGate { allowed: boolean; reason?: string; }

function isUnitInterval(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function validWalkForwardMetrics(report: CalibrationReport): boolean {
  const metrics = report.walkForward;
  if (!metrics) return true;
  if (metrics.protocol !== "ROLLING_ORIGIN_OOS_V1"
    || ![metrics.trainBars, metrics.testBars, metrics.stepBars].every((value) => Number.isInteger(value) && value > 0)
    || ![
      metrics.windowCount,
      metrics.evaluatedWindowCount,
      metrics.skippedWindowCount,
      metrics.resolvedCount,
      metrics.ambiguousCount,
      metrics.unresolvedCount,
      metrics.provenanceVerifiedCount,
      metrics.provenanceUnverifiedCount,
      metrics.lookaheadRejectedCount,
    ].every(isNonNegativeInteger)
    || !isUnitInterval(metrics.winRate)
    || !Number.isFinite(metrics.generatedAt)
    || metrics.generatedAt < 0) return false;

  return metrics.windowCount === metrics.evaluatedWindowCount + metrics.skippedWindowCount
    && metrics.evaluatedWindowCount === metrics.resolvedCount + metrics.ambiguousCount + metrics.unresolvedCount
    && metrics.evaluatedWindowCount === metrics.provenanceVerifiedCount + metrics.provenanceUnverifiedCount
    && report.sampleCount === metrics.resolvedCount
    && metrics.lookaheadRejectedCount <= metrics.skippedWindowCount;
}

export function probabilityGate(report: CalibrationReport | null | undefined, minimumSamples = 100, maximumReliabilityError = 0.08, maximumIntervalWidth = 0.15): ProbabilityGate {
  if (!Number.isInteger(minimumSamples) || minimumSamples < 1 || !Number.isFinite(maximumReliabilityError) || maximumReliabilityError < 0 || maximumReliabilityError > 1 || !Number.isFinite(maximumIntervalWidth) || maximumIntervalWidth < 0 || maximumIntervalWidth > 1) throw new Error("Ngưỡng calibration không hợp lệ");
  if (!report) return { allowed: false, reason: "Không có calibration report" };
  if (!Number.isInteger(report.sampleCount) || report.sampleCount < 0
    || !isUnitInterval(report.reliabilityError)
    || !isUnitInterval(report.confidenceIntervalWidth)
    || (report.meanPredictedProbability !== undefined && !isUnitInterval(report.meanPredictedProbability))
    || (report.observedHitRate !== undefined && !isUnitInterval(report.observedHitRate))
    || (report.brierScore !== undefined && !isUnitInterval(report.brierScore))
    || !validWalkForwardMetrics(report)) return { allowed: false, reason: "Calibration report không hợp lệ" };
  if (report.meanPredictedProbability !== undefined
    && report.observedHitRate !== undefined
    && Math.abs(report.meanPredictedProbability - report.observedHitRate) > report.reliabilityError + 1e-12) {
    return { allowed: false, reason: "Calibration report không nhất quán" };
  }
  if (report.walkForward?.lookaheadRejectedCount) return { allowed: false, reason: "Có cửa sổ dùng sai mốc thời gian" };
  if (report.walkForward?.provenanceUnverifiedCount) return { allowed: false, reason: "Kịch bản chưa chứng minh được train cutoff" };
  if (report.sampleCount < minimumSamples) return { allowed: false, reason: "Thiếu mẫu calibration" };
  if (report.reliabilityError > maximumReliabilityError || report.confidenceIntervalWidth > maximumIntervalWidth) return { allowed: false, reason: "Reliability chưa đạt" };
  return { allowed: true };
}
