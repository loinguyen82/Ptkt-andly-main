import { evaluateFormula } from "./formula.js";
import { normalizedColor } from "./math.js";
import type {
  FormulaEvaluation,
  RankedTrendline,
  TrendlineEngineProfile,
} from "./types.js";

export function scoreAndRank(
  lines: RankedTrendline[],
  profile: TrendlineEngineProfile,
): RankedTrendline[] {
  const enabled = profile.formulas.filter(row => row.enabled);
  for (const line of lines) line.evaluations = [];

  enabled.forEach((formula, formulaOrder) => {
    const scored = lines.map(line => ({
      line,
      score: evaluateFormula(formula.expression, line.context),
    }));
    scored.sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      return a.line.geometry.id.localeCompare(b.line.geometry.id);
    });
    const denominator = Math.max(1, scored.length - 1);
    scored.forEach((entry, index) => {
      const evaluation: FormulaEvaluation = {
        formulaId: formula.id,
        trendSetKey: normalizedColor(formula.configuredColor),
        rawScore: entry.score,
        rank: index + 1,
        percentile: 1 - index / denominator,
      };
      entry.line.evaluations.push(evaluation);
    });

    // Formula order is deliberately encoded only as a deterministic final tie-break.
    void formulaOrder;
  });

  for (const line of lines) {
    line.evaluations.sort((a, b) => {
      if (a.percentile !== b.percentile) return b.percentile - a.percentile;
      const aIndex = enabled.findIndex(row => row.id === a.formulaId);
      const bIndex = enabled.findIndex(row => row.id === b.formulaId);
      return aIndex - bIndex;
    });
    line.allTrendSetMemberships = [...new Set(line.evaluations.map(item => item.trendSetKey))];
    const owner = line.evaluations[0];
    if (owner) {
      line.ownerTrendSetKey = owner.trendSetKey;
      line.ownerFormulaId = owner.formulaId;
    }
  }
  return lines;
}
