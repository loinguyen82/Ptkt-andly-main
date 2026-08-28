import type { AnalysisEvidence } from "./four-tab-snapshot-v2";

export interface EvidenceGroup {
  independenceKey: string;
  members: readonly AnalysisEvidence[];
  effectiveStrength: number;
  direction: AnalysisEvidence["direction"];
}

function cappedCorrelatedStrength(items: readonly AnalysisEvidence[]): number {
  const ranked = [...items].sort((a, b) => b.strength - a.strength || a.id.localeCompare(b.id));
  return Math.min(
    1,
    (ranked[0]?.strength ?? 0)
      + (ranked[1]?.strength ?? 0) * 0.15
      + (ranked[2]?.strength ?? 0) * 0.05,
  );
}

export function buildEvidenceGroups(evidence: readonly AnalysisEvidence[]): readonly EvidenceGroup[] {
  const groups = new Map<string, AnalysisEvidence[]>();
  const identities = new Set<string>();

  for (const item of evidence) {
    if (
      !item.id.trim()
      || !item.engineId.trim()
      || !item.engineSnapshotId.trim()
      || !item.independenceKey.trim()
      || !Number.isFinite(item.strength)
      || item.strength < 0
      || item.strength > 1
    ) throw new Error("Invalid analysis evidence");

    const identity = `${item.engineId}\u0000${item.engineSnapshotId}\u0000${item.id}`;
    if (identities.has(identity)) throw new Error(`Duplicate analysis evidence: ${item.id}`);
    identities.add(identity);
    groups.set(item.independenceKey, [...(groups.get(item.independenceKey) ?? []), item]);
  }

  return [...groups.entries()].map(([independenceKey, members]) => {
    const ranked = [...members].sort((a, b) => b.strength - a.strength || a.id.localeCompare(b.id));
    const bullishStrength = cappedCorrelatedStrength(ranked.filter(item => item.direction === "BULLISH"));
    const bearishStrength = cappedCorrelatedStrength(ranked.filter(item => item.direction === "BEARISH"));
    const neutralStrength = cappedCorrelatedStrength(ranked.filter(item => item.direction === "NEUTRAL"));

    let direction: AnalysisEvidence["direction"];
    let directionalStrength = 0;
    let opposingStrength = 0;

    if (bullishStrength > bearishStrength) {
      direction = "BULLISH";
      directionalStrength = bullishStrength;
      opposingStrength = bearishStrength;
    } else if (bearishStrength > bullishStrength) {
      direction = "BEARISH";
      directionalStrength = bearishStrength;
      opposingStrength = bullishStrength;
    } else {
      direction = "NEUTRAL";
    }

    // Evidence sharing one independence key is correlated by definition. Let
    // secondary same-direction items add only a small amount, while opposing
    // evidence reduces confidence instead of being ignored after the first
    // contradictory member. Exact directional ties become neutral.
    const effectiveStrength = direction === "NEUTRAL"
      ? neutralStrength
      : Math.max(0, Math.min(1, directionalStrength - opposingStrength * 0.25));

    return { independenceKey, members: ranked, effectiveStrength, direction };
  });
}

export function flattenIndependentEvidence(groups: readonly EvidenceGroup[]): readonly AnalysisEvidence[] {
  return groups.map((group) => {
    const representative = group.members.find(item => item.direction === group.direction)
      ?? group.members.find(item => item.direction === "NEUTRAL")
      ?? group.members[0];
    if (!representative) throw new Error(`Empty evidence group: ${group.independenceKey}`);
    return { ...representative, direction: group.direction, strength: group.effectiveStrength };
  });
}
