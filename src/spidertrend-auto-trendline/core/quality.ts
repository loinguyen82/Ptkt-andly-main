import type { EngineSettings, FormulaEvaluation, Trendline, TrendlineSide } from "../types.js";

function sortRanked(lines: readonly Trendline[]): Trendline[] {
  return [...lines].sort((a, b) =>
    Number(b.features.tradeEligible) - Number(a.features.tradeEligible)
    || b.nomination.bestPercentile - a.nomination.bestPercentile
    || b.features.hits - a.features.hits
    || b.features.points - a.features.points
    || b.features.points2x - a.features.points2x
    || a.features.violations - b.features.violations
    || a.features.currentDistanceAtr - b.features.currentDistanceAtr
    || a.id.localeCompare(b.id),
  );
}

function passesProximity(line: Trendline, settings: EngineSettings): boolean {
  return line.features.currentDistanceAtr <= settings.proximityAtrFactor;
}

function ensureMinimumPerSide(selected: Trendline[], ranked: readonly Trendline[], minimum: number): Trendline[] {
  if (minimum <= 0) return selected;
  const out = new Map(selected.map(x => [x.id, x]));
  for (const side of ["UPPER", "LOWER"] as TrendlineSide[]) {
    let count = [...out.values()].filter(x => x.geometry.side === side).length;
    for (const line of ranked) {
      if (count >= minimum) break;
      if (line.geometry.side === side && !out.has(line.id)) { out.set(line.id, line); count++; }
    }
  }
  return [...out.values()];
}

export function selectMoreLines(lines: readonly Trendline[], evaluations: readonly FormulaEvaluation[], settings: EngineSettings): Trendline[] {
  const policy = settings.moreLinesPolicy;
  if (policy.mode === "DISABLED_UNTIL_CALIBRATED") return [];
  if (policy.mode === "LOOSE_GLOBAL_PERCENTILE") {
    const ranked = sortRanked(lines);
    const count = Math.max(1, Math.ceil(ranked.length * policy.percentile));
    return ranked.slice(0, count);
  }
  const byFormula = new Map<string, FormulaEvaluation[]>();
  // Evaluations are produced before geometric deduplication. A discarded
  // duplicate must not consume a per-formula quota and leave the surviving
  // universe with fewer "More" lines than requested.
  const availableIds = new Set(lines.map((line) => line.id));
  for (const e of evaluations) {
    if (!availableIds.has(e.lineId)) continue;
    const bucket = byFormula.get(e.formulaId) ?? [];
    bucket.push(e); byFormula.set(e.formulaId, bucket);
  }
  const ids = new Set<string>();
  for (const rows of byFormula.values()) {
    [...rows].sort((a, b) => a.rank - b.rank).slice(0, policy.quotaPerFormula).forEach(x => ids.add(x.lineId));
  }
  return lines.filter(x => ids.has(x.id));
}

export function selectMostRelevant(lines: readonly Trendline[], settings: EngineSettings): Trendline[] {
  if (lines.length === 0) return [];
  const ranked = sortRanked(lines);
  const target = Math.max(1, Math.ceil(ranked.length * settings.mostRelevantTopPercent));
  let selected: Trendline[];
  if (settings.mostRelevantSelectionPolicy === "PROXIMITY_THEN_TOP_PERCENT") {
    selected = ranked.filter(x => passesProximity(x, settings)).slice(0, target);
  } else if (settings.mostRelevantSelectionPolicy === "TOP_PERCENT_THEN_PROXIMITY_WITH_BACKFILL") {
    // Keep ranking primary, but do not leave the configured quota empty when
    // the highest-ranked historical lines are no longer near the market.
    selected = ranked.filter(x => passesProximity(x, settings)).slice(0, target);
  } else {
    // Most Relevant is ranked over the complete unfiltered universe first.
    // Under the explicit no-backfill policy, a distant top-ranked line leaves
    // the slot empty instead of silently substituting another line.
    selected = ranked.slice(0, target).filter(x => passesProximity(x, settings));
  }
  return ensureMinimumPerSide(selected, ranked.filter(x => passesProximity(x, settings)), settings.minimumPerSide).slice(0, settings.mostRelevantMaxLines);
}
