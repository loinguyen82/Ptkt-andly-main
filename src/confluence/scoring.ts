import { confluenceTolerance } from "./tolerance";
import type { ConfluenceSourceLevel, FibConfluenceConfig, FibConfluenceEvidence, FibConfluenceResult } from "./types";

function validateConfig(config: FibConfluenceConfig): void {
  if (!Number.isFinite(config.minimumScore) || config.minimumScore < 0) throw new Error("Confluence minimumScore must be non-negative and finite");
  if (!Number.isInteger(config.minimumFamilies) || config.minimumFamilies < 0) throw new Error("Confluence minimumFamilies must be a non-negative integer");
  if (!Number.isFinite(config.diversityWeight) || config.diversityWeight < 0) throw new Error("Confluence diversityWeight must be non-negative and finite");
}

export function scoreFibConfluence(
  price: number,
  sources: readonly ConfluenceSourceLevel[],
  config: FibConfluenceConfig,
  tickSize: number,
  atr?: number,
): FibConfluenceResult {
  validateConfig(config);
  const tolerance = confluenceTolerance(price, tickSize, config.tolerance, atr);
  const evidence: FibConfluenceEvidence[] = sources.flatMap((source) => {
    const sourceWeight = config.sourceWeights[source.source];
    if (!Number.isFinite(sourceWeight) || sourceWeight <= 0
      || !Number.isFinite(source.price) || !Number.isFinite(source.strength) || source.strength <= 0) return [];
    const absoluteDistance = Math.abs(price - source.price);
    if (absoluteDistance > tolerance) return [];
    return [{
      source: source.source,
      sourceTimeframe: source.timeframe,
      sourcePrice: source.price,
      absoluteDistance,
      normalizedDistance: tolerance === 0 ? (absoluteDistance === 0 ? 0 : Number.POSITIVE_INFINITY) : absoluteDistance / tolerance,
      strength: source.strength,
      referenceId: source.referenceId,
    }];
  }).sort((a, b) => a.normalizedDistance - b.normalizedDistance
    || a.source.localeCompare(b.source)
    || (a.referenceId ?? "").localeCompare(b.referenceId ?? "")
    || a.sourcePrice - b.sourcePrice);
  const raw = evidence.reduce((score, item) => {
    const sourceWeight = config.sourceWeights[item.source];
    return score + sourceWeight * item.strength * Math.max(0, 1 - item.normalizedDistance);
  }, 0);
  const families = new Set(evidence.map((item) => item.source));
  const score = raw + families.size * config.diversityWeight;
  return {
    qualified: score >= config.minimumScore && families.size >= config.minimumFamilies,
    score,
    evidence,
  };
}
