import { describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { buildSmartChecklist } from "./smartChecklist";

function cluster(id: string, low: number, high: number, independentSourceCount = 2): LevelCluster {
  return {
    id,
    zone: { low, high },
    members: [],
    independentSourceCount,
    strengthScore: 0.8,
  };
}

function snapshot(overrides: Partial<FourTabAnalysisSnapshot> = {}): FourTabAnalysisSnapshot {
  return {
    snapshotId: "snapshot",
    symbol: "BTC/USDT",
    primaryTimeframe: "4H",
    asOfCloseTime: 1_000,
    engineSnapshotIds: { STRUCTURE: "s1" },
    dataCoverage: {
      availableTimeframes: ["1H", "4H", "1D"],
      missingTimeframes: [],
      sourceCutoffs: { "1H": 900, "4H": 1_000, "1D": 800 },
      mtfContext: { lowerTiming: "AVAILABLE", higherRegime: "AVAILABLE", counterTrend: false },
      label: "ĐẦY ĐỦ",
    },
    directionStructure: {
      label: "Bullish",
      direction: "BULLISH",
      reason: "BOS confirmed",
      protectedLevel: { low: 98, high: 99 },
      latestEvent: "BOS_CONFIRMED",
      invalidation: { low: 95, high: 96 },
    },
    priceMap: {
      checkpoint: cluster("entry", 100, 101),
      targetX: cluster("target", 110, 111),
      invalidation: cluster("stop", 95, 96),
      obstacleCount: 0,
    },
    participationLiquidity: {
      label: "STRONG",
      reason: "volume confirms",
      partial: false,
      breakoutQuality: "HIGH",
    },
    decisionScenario: {
      state: "CONFIRMED",
      direction: "BULLISH",
      confidence: "Khá",
      targetX: cluster("target", 110, 111),
      invalidation: cluster("stop", 95, 96),
    },
    ...overrides,
  };
}

describe("buildSmartChecklist", () => {
  it("marks a fully resolved confirmed route ready without changing engine semantics", () => {
    const result = buildSmartChecklist(snapshot());
    expect(result.overall).toBe("READY");
    expect(result.passed).toBe(7);
    expect(result.items.find((item) => item.id === "route")?.status).toBe("PASS");
  });

  it("blocks when multi-timeframe coverage is incomplete", () => {
    const base = snapshot();
    const result = buildSmartChecklist(snapshot({
      dataCoverage: {
        ...base.dataCoverage!,
        availableTimeframes: ["4H", "1D"],
        missingTimeframes: ["1H"],
        mtfContext: { lowerTiming: "MISSING", higherRegime: "AVAILABLE", counterTrend: false },
        label: "KHÁ ĐẦY ĐỦ",
      },
    }));
    expect(result.overall).toBe("BLOCKED");
    expect(result.items.find((item) => item.id === "mtf")?.status).toBe("BLOCK");
  });

  it("keeps a forming lifecycle on watch rather than treating it as confirmed", () => {
    const base = snapshot();
    const result = buildSmartChecklist(snapshot({
      decisionScenario: { ...base.decisionScenario, state: "FORMING" },
    }));
    expect(result.overall).toBe("WATCH");
    expect(result.items.find((item) => item.id === "lifecycle")?.status).toBe("WAIT");
  });

  it("treats single-source checkpoint confluence as supporting wait, not a new trade gate", () => {
    const base = snapshot();
    const result = buildSmartChecklist(snapshot({
      priceMap: { ...base.priceMap, checkpoint: cluster("entry", 100, 101, 1) },
    }));
    expect(result.overall).toBe("READY");
    expect(result.items.find((item) => item.id === "confluence")?.status).toBe("WAIT");
  });

  it("flags higher-timeframe conflict as supporting block without rewriting the required lifecycle", () => {
    const base = snapshot();
    const result = buildSmartChecklist(snapshot({
      dataCoverage: {
        ...base.dataCoverage!,
        mtfContext: { lowerTiming: "AVAILABLE", higherRegime: "AVAILABLE", counterTrend: true },
      },
    }));
    expect(result.overall).toBe("READY");
    expect(result.items.find((item) => item.id === "counter-trend")?.status).toBe("BLOCK");
  });
});
