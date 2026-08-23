import { confluenceTolerance } from "./tolerance";
import type {
  ConfluenceSourceLevel,
  FibConfluenceConfig,
  FibConfluenceEvidence,
  FibConfluenceResult,
  FibConfluenceSource,
} from "./types";

function validateConfig(config: FibConfluenceConfig): void {
  if (!Number.isFinite(config.minimumScore) || config.minimumScore < 0) throw new Error("Confluence minimumScore must be non-negative and finite");
  if (!Number.isInteger(config.minimumFamilies) || config.minimumFamilies < 0) throw new Error("Confluence minimumFamilies must be a non-negative integer");
  if (!Number.isFinite(config.diversityWeight) || config.diversityWeight < 0) throw new Error("Confluence diversityWeight must be non-negative and finite");
}

function evidenceContribution(item: FibConfluenceEvidence, config: FibConfluenceConfig): number {
  return config.sourceWeights[item.source]
    * item.strength
    * Math.max(0, 1 - item.normalizedDistance);
}

function betterEvidence(
  candidate: FibConfluenceEvidence,
  current: FibConfluenceEvidence,
  config: FibConfluenceConfig,
): boolean {
  const candidateContribution = evidenceContribution(candidate, config);
  const currentContribution = evidenceContribution(current, config);
  if (candidateContribution !== currentContribution) return candidateContribution > currentContribution;
  if (candidate.normalizedDistance !== current.normalizedDistance) return candidate.normalizedDistance < current.normalizedDistance;
  if (candidate.strength !== current.strength) return candidate.strength > current.strength;
  if ((candidate.referenceId ?? "") !== (current.referenceId ?? "")) {
    return (candidate.referenceId ?? "").localeCompare(current.referenceId ?? "") < 0;
  }
  return candidate.sourcePrice < current.sourcePrice;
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
  const candidates: FibConfluenceEvidence[] = sources.flatMap((source) => {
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
  });

  // Multiple nearby levels from one engine/family are correlated evidence, not
  // independent confirmations. Count only the strongest member of each family
  // so dense Pivot/Ichimoku/Fib clusters cannot inflate the score by quantity.
  const bestByFamily = new Map<FibConfluenceSource, FibConfluenceEvidence>();
  for (const candidate of candidates) {
    const current = bestByFamily.get(candidate.source);
    if (!current || betterEvidence(candidate, current, config)) {
      bestByFamily.set(candidate.source, candidate);
    }
  }

  const evidence = [...bestByFamily.values()].sort((a, b) => a.normalizedDistance - b.normalizedDistance
    || a.source.localeCompare(b.source)
    || (a.referenceId ?? "").localeCompare(b.referenceId ?? "")
    || a.sourcePrice - b.sourcePrice);
  const raw = evidence.reduce((score, item) => score + evidenceContribution(item, config), 0);
  const families = new Set(evidence.map((item) => item.source));
  const score = raw + families.size * config.diversityWeight;
  return {
    qualified: score >= config.minimumScore && families.size >= config.minimumFamilies,
    score,
    evidence,
  };
}
