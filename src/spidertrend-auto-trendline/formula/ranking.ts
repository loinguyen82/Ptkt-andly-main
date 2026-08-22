import type { FormulaDefinition, FormulaEvaluation, FormulaNomination, Trendline } from "../types.js";
import { evaluateFormula } from "./runtime.js";

export function evaluateAndRank(lines: readonly Trendline[], formulas: readonly FormulaDefinition[]): FormulaEvaluation[] {
  const out: FormulaEvaluation[] = [];
  for (const formula of formulas) {
    const eligible = lines.filter(line => formula.directionHint === "BOTH" || formula.directionHint === line.geometry.side);
    const scored = eligible.map(line => ({ lineId: line.id, score: evaluateFormula(formula.expression, line.features) }))
      .sort((a, b) => b.score - a.score || a.lineId.localeCompare(b.lineId));
    const denominator = Math.max(scored.length - 1, 1);
    scored.forEach((item, index) => out.push({
      lineId: item.lineId,
      formulaId: formula.id,
      trendSetId: formula.trendSetId,
      rawScore: item.score,
      rank: index + 1,
      percentile: 1 - index / denominator
    }));
  }
  return out;
}

export function nominateBestFormula(evaluations: readonly FormulaEvaluation[]): FormulaNomination[] {
  const byLine = new Map<string, FormulaEvaluation[]>();
  for (const e of evaluations) {
    const bucket = byLine.get(e.lineId) ?? [];
    bucket.push(e);
    byLine.set(e.lineId, bucket);
  }
  return [...byLine.entries()].map(([lineId, rows]) => {
    const winner = [...rows].sort((a, b) => b.percentile - a.percentile || a.rank - b.rank || a.formulaId.localeCompare(b.formulaId))[0]!;
    return { lineId, ownerFormulaId: winner.formulaId, ownerTrendSetId: winner.trendSetId, bestPercentile: winner.percentile, rawOwnerScore: winner.rawScore };
  });
}
