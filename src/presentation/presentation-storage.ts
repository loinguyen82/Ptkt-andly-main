import type { AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
import type { PresentationSettings } from "./presentation-settings";
const SOURCE_KEY = "spidertrend-analysis-sources-v2";
const PRESENTATION_KEY = "spidertrend-presentation-v2";

function record(value: unknown): Record<string, unknown> | null { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; }

export function loadAnalysisSources<T extends AnalysisSourceSettings>(fallback: T): T {
  try {
    const parsed = record(JSON.parse(localStorage.getItem(SOURCE_KEY) ?? "{}"));
    if (!parsed) return fallback;
    const next = { ...fallback };
    for (const key of ["trendline", "fib", "pivot", "ichimoku", "volume"] as const) if (typeof parsed[key] === "boolean") next[key] = parsed[key];
    return next;
  } catch { return fallback; }
}
export function saveAnalysisSources(value: AnalysisSourceSettings): void { try { localStorage.setItem(SOURCE_KEY, JSON.stringify(value)); } catch { /* Persistence is best-effort. */ } }
export function loadPresentationSettings<T extends PresentationSettings>(fallback: T): T {
  try {
    const parsed = record(JSON.parse(localStorage.getItem(PRESENTATION_KEY) ?? "{}"));
    if (!parsed) return fallback;
    const mode = parsed.mode === "HIGHLIGHT" || parsed.mode === "MINIMAL" || parsed.mode === "TEXT_ONLY" ? parsed.mode : fallback.mode;
    return {
      ...fallback,
      mode,
      temporaryReferenceWhenLayerHidden: typeof parsed.temporaryReferenceWhenLayerHidden === "boolean" ? parsed.temporaryReferenceWhenLayerHidden : fallback.temporaryReferenceWhenLayerHidden,
      dimUnrelatedAutomaticObjects: typeof parsed.dimUnrelatedAutomaticObjects === "boolean" ? parsed.dimUnrelatedAutomaticObjects : fallback.dimUnrelatedAutomaticObjects,
      preserveUserPinnedObjects: true,
      preserveUserLockedObjects: true,
    };
  } catch { return fallback; }
}
export function savePresentationSettings(value: PresentationSettings): void { try { localStorage.setItem(PRESENTATION_KEY, JSON.stringify({ ...value, preserveUserPinnedObjects: true, preserveUserLockedObjects: true })); } catch { /* Persistence is best-effort. */ } }
