import { describe, expect, it } from "vitest";
import type { AutoFibSnapshot } from "@/auto-fib/types";
import { adaptFib } from "./existing-engine-adapters";
import { buildEvidenceGroups, flattenIndependentEvidence } from "./evidence-graph";
import { clusterLevels, type AnalysisEvidence, type RawPriceLevel } from "./four-tab-snapshot-v2";

function evidence(id: string, direction: AnalysisEvidence["direction"], strength: number): AnalysisEvidence {
  return {
    id,
    engineId: "TEST",
    engineSnapshotId: "snapshot-1",
    family: "FIBONACCI",
    direction,
    strength,
    independenceKey: "shared-origin",
    plainReason: id,
  };
}

describe("confluence accuracy hardening", () => {
  it("chooses the aggregate direction inside a correlated evidence group", () => {
    const [group] = buildEvidenceGroups([
      evidence("bull", "BULLISH", 0.6),
      evidence("bear-a", "BEARISH", 0.59),
      evidence("bear-b", "BEARISH", 0.58),
    ]);

    expect(group?.direction).toBe("BEARISH");
    expect(group?.effectiveStrength).toBeGreaterThan(0);
    expect(group?.effectiveStrength).toBeLessThan(0.59);
    expect(flattenIndependentEvidence([group!])[0]?.direction).toBe("BEARISH");
  });

  it("turns an exact directional tie into neutral instead of picking array order", () => {
    const [group] = buildEvidenceGroups([
      evidence("bull", "BULLISH", 0.6),
      evidence("bear", "BEARISH", 0.6),
    ]);

    expect(group?.direction).toBe("NEUTRAL");
    expect(group?.effectiveStrength).toBe(0);
    expect(flattenIndependentEvidence([group!])[0]).toMatchObject({ direction: "NEUTRAL", strength: 0 });
  });

  it("rejects duplicate evidence identities", () => {
    expect(() => buildEvidenceGroups([
      evidence("same", "BULLISH", 0.5),
      evidence("same", "BULLISH", 0.4),
    ])).toThrow("Duplicate analysis evidence");
  });

  it("does not reward two nearby levels from the same provenance as two independent sources", () => {
    const levels: RawPriceLevel[] = [
      { id: "a", engineId: "A", snapshotId: "1", zone: { low: 100, high: 100 }, strength: 0.5, independenceKey: "same-source", label: "A" },
      { id: "b", engineId: "A", snapshotId: "1", zone: { low: 100.4, high: 100.4 }, strength: 0.6, independenceKey: "same-source", label: "B" },
    ];

    const [cluster] = clusterLevels(levels, 1);
    expect(cluster?.independentSourceCount).toBe(1);
    expect(cluster?.strengthScore).toBe(0.6);
  });

  it("marks levels from one completed Fib move as one cluster provenance source", () => {
    const snapshot: AutoFibSnapshot = {
      snapshotId: "fib-snapshot",
      anchorVersion: 1,
      symbol: "BTCUSDT",
      timeframe: "1h",
      profile: { analysisType: "standard", profileVersion: "test" },
      input: "wick",
      orientation: "movement-direction",
      direction: "bullish",
      start: { index: 10, time: 10, price: 90, kind: "low", confirmedAtIndex: 12 },
      end: { index: 20, time: 20, price: 110, kind: "high", confirmedAtIndex: 22 },
      levels: [
        { ratio: 0.5, rawPrice: 100, displayPrice: 100, role: "retracement" },
        { ratio: 0.618, rawPrice: 100.4, displayPrice: 100.4, role: "retracement" },
      ],
      calculatedAt: 30,
      sourceBarCutoffIndex: 30,
      completionPolicyId: "test",
    };

    const adapted = adaptFib(snapshot);
    expect(new Set(adapted.levels.map(item => item.independenceKey)).size).toBe(1);
    expect(new Set(adapted.evidence.map(item => item.independenceKey)).size).toBe(2);

    const [cluster] = clusterLevels(adapted.levels, 1);
    expect(cluster?.independentSourceCount).toBe(1);
    expect(cluster?.strengthScore).toBe(0.55);
  });
});
