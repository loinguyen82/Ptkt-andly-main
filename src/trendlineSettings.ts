import type { AutomatedAnalysisType } from "@/analysis-settings/automated-analysis-type";

export type TrendAnalysisType = AutomatedAnalysisType;

export interface TrendlineUiSettings {
  analysisType: TrendAnalysisType;
  drawingInput: "WICK" | "BODY";
  qualityMode: "MOST_RELEVANT" | "MORE_LINES" | "ALL";
  minimumScore: number;
  primaryLineCount: number;
  supplementalLines: boolean;
  nearTouchAtrFactor: number;
  pulseEnabled: boolean;
}
export const DEFAULT_TRENDLINE_UI_SETTINGS: TrendlineUiSettings = {
  analysisType: "standard",
  drawingInput: "WICK",
  qualityMode: "MOST_RELEVANT",
  minimumScore: 60,
  primaryLineCount: 6,
  supplementalLines: true,
  nearTouchAtrFactor: 0.15,
  // The 80ms canvas pulse is decorative only. Keep it opt-in so trendline
  // geometry/engine output remains identical without continuous chart work.
  pulseEnabled: false,
};

const STORAGE_KEY = "ptkt-trendline-settings-v2";
const LEGACY_STORAGE_KEY = "ptkt-trendline-settings";

function recordValue(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function boundedNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, value))
    : fallback;
}

/**
 * Treat persisted settings as untrusted input. This also drops obsolete keys
 * (such as the old, non-functional engine selector) when settings are saved.
 */
export function normalizeTrendlineUiSettings(value: unknown): TrendlineUiSettings {
  const candidate = recordValue(value);
  const analysisType = candidate.analysisType === "enhanced" || candidate.analysisType === "original" || candidate.analysisType === "standard"
    ? candidate.analysisType
    : DEFAULT_TRENDLINE_UI_SETTINGS.analysisType;
  const drawingInput = candidate.drawingInput === "BODY" || candidate.drawingInput === "WICK"
    ? candidate.drawingInput
    : DEFAULT_TRENDLINE_UI_SETTINGS.drawingInput;
  const qualityMode = candidate.qualityMode === "MORE_LINES" || candidate.qualityMode === "ALL" || candidate.qualityMode === "MOST_RELEVANT"
    ? candidate.qualityMode
    : DEFAULT_TRENDLINE_UI_SETTINGS.qualityMode;

  return {
    analysisType,
    drawingInput,
    qualityMode,
    minimumScore: Math.round(boundedNumber(candidate.minimumScore, DEFAULT_TRENDLINE_UI_SETTINGS.minimumScore, 0, 100)),
    primaryLineCount: Math.round(boundedNumber(candidate.primaryLineCount, DEFAULT_TRENDLINE_UI_SETTINGS.primaryLineCount, 1, 8)),
    supplementalLines: typeof candidate.supplementalLines === "boolean"
      ? candidate.supplementalLines
      : DEFAULT_TRENDLINE_UI_SETTINGS.supplementalLines,
    nearTouchAtrFactor: boundedNumber(candidate.nearTouchAtrFactor, DEFAULT_TRENDLINE_UI_SETTINGS.nearTouchAtrFactor, 0, 5),
    pulseEnabled: typeof candidate.pulseEnabled === "boolean"
      ? candidate.pulseEnabled
      : DEFAULT_TRENDLINE_UI_SETTINGS.pulseEnabled,
  };
}

export function loadTrendlineUiSettings(): TrendlineUiSettings {
  if (typeof window === "undefined") return { ...DEFAULT_TRENDLINE_UI_SETTINGS };
  try {
    const serialized = window.localStorage.getItem(STORAGE_KEY);
    if (serialized !== null) return normalizeTrendlineUiSettings(JSON.parse(serialized));

    const legacySerialized = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacySerialized === null) return { ...DEFAULT_TRENDLINE_UI_SETTINGS };

    // V1 enabled the 80ms decorative pulse by default, so a stored `true`
    // usually was not an explicit user choice. Preserve every analysis/view
    // preference while migrating the pulse to the new opt-in default.
    return {
      ...normalizeTrendlineUiSettings(JSON.parse(legacySerialized)),
      pulseEnabled: false,
    };
  } catch {
    return { ...DEFAULT_TRENDLINE_UI_SETTINGS };
  }
}

export function saveTrendlineUiSettings(settings: TrendlineUiSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeTrendlineUiSettings(settings)));
  } catch {
    // Browsers can deny storage (private mode, policy, full quota). Settings are
    // non-critical and must never take down the dashboard in that case.
  }
}
