import { describe, expect, it } from "vitest";
import { evaluateSelectiveTradePolicy, routeRewardRisk } from "./selective-trade-policy";
import type { LevelCluster } from "./four-tab-snapshot-v2";

function cluster(id: string, price: number, independentSourceCount = 2): LevelCluster {
  return {
    id,
    zone: { low: price, high: price },
    members: [{
      id: `${id}:member`,
      engineId: "TEST",
      snapshotId: "snapshot",
      zone: { low: price, high: price },
      strength: 0.8,
      independenceKey: `${id}:source`,
      label: id,
    }],
    independentSourceCount,
    strengthScore: 0.8,
  };
}

const baseInput = {
  direction: "BULLISH" as const,
  routeActionable: true,
  checkpoint: cluster("entry", 100, 2),
  targetX: cluster("target", 110, 2),
  invalidation: cluster("stop", 95, 2),
  scenarioState: "REACTION_CONFIRMED" as const,
  mtfContext: {
    lowerTiming: "AVAILABLE" as const,
    higherRegime: "AVAILABLE" as const,
    counterTrend: false,
  },
  participationState: "STRONG",
  volumeEnabled: true,
  derivatives: {
    coveragePassed: true,
    alignment: "ALIGNED" as const,
  },
  calibration: {
    allowed: true,
    pWinLowerBound: 0.78,
  },
};

describe("Selective V3 trade policy", () => {
  it("calculates reward/risk from route geometry", () => {
    expect(routeRewardRisk(baseInput)).toBe(2);
  });

  it("accepts a fully confirmed, calibrated and aligned route", () => {
    const result = evaluateSelectiveTradePolicy(baseInput, { mode: "SELECTIVE_V3" });
    expect(result).toMatchObject({
      status: "ACCEPT",
      requiredEvidencePassed: true,
      calibrationPassed: true,
      routeQualityPassed: true,
      rewardRisk: 2,
    });
    expect(result.reasons).toEqual([]);
  });

  it("fails closed when calibration is unavailable", () => {
    const result = evaluateSelectiveTradePolicy(
      { ...baseInput, calibration: undefined },
      { mode: "SELECTIVE_V3" },
    );
    expect(result.status).toBe("ABSTAIN");
    expect(result.calibrationPassed).toBe(false);
    expect(result.reasons).toContain("Calibrated probability lower bound is unavailable or below threshold");
  });

  it("fails closed when derivatives confirmation is unavailable", () => {
    const result = evaluateSelectiveTradePolicy(
      { ...baseInput, derivatives: undefined },
      { mode: "SELECTIVE_V3" },
    );
    expect(result.status).toBe("ABSTAIN");
    expect(result.requiredEvidencePassed).toBe(false);
  });

  it("requires reaction confirmation by default", () => {
    const result = evaluateSelectiveTradePolicy(
      { ...baseInput, scenarioState: "CONFIRMED" },
      { mode: "SELECTIVE_V3" },
    );
    expect(result.status).toBe("ABSTAIN");
    expect(result.reasons).toContain("Reaction is not confirmed");
  });

  it("rejects weak checkpoint independence and counter-trend routes", () => {
    const result = evaluateSelectiveTradePolicy(
      {
        ...baseInput,
        checkpoint: cluster("entry", 100, 1),
        mtfContext: { ...baseInput.mtfContext, counterTrend: true },
      },
      { mode: "SELECTIVE_V3" },
    );
    expect(result.status).toBe("ABSTAIN");
    expect(result.reasons).toContain("Checkpoint lacks independent confirmation");
    expect(result.reasons).toContain("Route is counter-trend");
  });

  it("does not apply the strict gate in legacy mode", () => {
    const result = evaluateSelectiveTradePolicy(
      {
        ...baseInput,
        routeActionable: false,
        derivatives: undefined,
        calibration: undefined,
      },
      { mode: "LEGACY_ANALYSIS" },
    );
    expect(result.status).toBe("ACCEPT");
  });
});
