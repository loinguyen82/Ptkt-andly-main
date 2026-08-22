import type { EqualExtremePolicy, StructuralPoint } from "./types";

function stronger(a: StructuralPoint, b: StructuralPoint) { return a.kind === "high" ? b.price > a.price : b.price < a.price; }
export function buildAlternatingChain(candidates: readonly StructuralPoint[], distance: number, policy: EqualExtremePolicy): StructuralPoint[] {
  if (!Number.isInteger(distance) || distance <= 0) throw new Error("Structural distance must be a positive integer");
  const chain: StructuralPoint[] = [];
  const ordered = [...candidates].sort((a, b) => a.index - b.index
    || a.confirmedAtIndex - b.confirmedAtIndex
    || (a.kind === "low" ? -1 : 1));
  for (const candidate of ordered) {
    const previous = chain.at(-1);
    if (!previous) { chain.push(candidate); continue; }
    if (candidate.index - previous.index < distance && candidate.kind !== previous.kind) continue;
    if (candidate.kind === previous.kind) {
      if (stronger(previous, candidate) || (candidate.price === previous.price && policy === "keep-latest")) chain[chain.length - 1] = candidate;
      else if (candidate.price === previous.price && policy === "invalidate") chain.pop();
      continue;
    }
    chain.push(candidate);
  }
  return chain;
}
