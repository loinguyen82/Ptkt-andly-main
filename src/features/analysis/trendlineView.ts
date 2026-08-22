import type { EngineOutput, Trendline } from "@/spidertrend-auto-trendline";
import type { TrendlineUiSettings } from "@/trendlineSettings";

/** Selects the exact line universe exposed by the UI controls before render. */
export function selectTrendlineViewLines(
  output: EngineOutput | undefined,
  settings: TrendlineUiSettings,
): Trendline[] {
  if (!output) return [];
  const universe = settings.qualityMode === "ALL"
    ? output.allLines
    : settings.qualityMode === "MORE_LINES"
      ? output.moreLines
      : output.mostRelevantLines;

  return universe
    // A non-Most-Relevant line is supplementary in the expanded universes.
    // The core output stays immutable; this is presentation metadata only.
    .map((line) => ({
      ...line,
      supplemental: line.supplemental ?? !line.membership.inMostRelevant,
    }))
    .filter((line) => (line.score?.totalScore ?? 0) >= settings.minimumScore)
    .filter((line) => settings.supplementalLines || !line.supplemental)
    .slice(0, settings.primaryLineCount);
}
