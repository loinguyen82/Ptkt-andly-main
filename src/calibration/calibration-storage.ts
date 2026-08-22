import type { CalibrationReport } from "./confidence-calibration";
const KEY = "spidertrend-calibration-summaries-v2";
const MAX_REPORTS = 100;

function isCalibrationReport(value: unknown): value is CalibrationReport {
  if (!value || typeof value !== "object") return false;
  const report = value as Partial<CalibrationReport>; const segment = report.segment as Partial<CalibrationReport["segment"]> | undefined;
  return typeof report.version === "string" && report.version.length > 0
    && Boolean(segment && typeof segment.symbol === "string" && segment.symbol && typeof segment.timeframe === "string" && segment.timeframe && typeof segment.regime === "string" && segment.regime && typeof segment.engineVersion === "string" && segment.engineVersion)
    && Number.isInteger(report.sampleCount) && (report.sampleCount ?? -1) >= 0
    && Number.isFinite(report.reliabilityError) && (report.reliabilityError ?? -1) >= 0 && (report.reliabilityError ?? 2) <= 1
    && Number.isFinite(report.confidenceIntervalWidth) && (report.confidenceIntervalWidth ?? -1) >= 0 && (report.confidenceIntervalWidth ?? 2) <= 1;
}

export function loadCalibrationSummaries(): readonly CalibrationReport[] {
  try { const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(parsed) ? parsed.filter(isCalibrationReport).slice(-MAX_REPORTS) : []; } catch { return []; }
}
export function saveCalibrationSummary(report: CalibrationReport): void {
  if (!isCalibrationReport(report)) throw new Error("Calibration report không hợp lệ");
  const identity = `${report.segment.symbol}:${report.segment.timeframe}:${report.segment.regime}:${report.segment.engineVersion}`;
  const existing = loadCalibrationSummaries().filter((item) => `${item.segment.symbol}:${item.segment.timeframe}:${item.segment.regime}:${item.segment.engineVersion}` !== identity);
  try { localStorage.setItem(KEY, JSON.stringify([...existing, report].slice(-MAX_REPORTS))); } catch { /* Storage is best-effort; the in-memory report remains usable. */ }
}
