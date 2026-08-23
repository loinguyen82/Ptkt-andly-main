import { describe, expect, it } from "vitest";
import { evaluateDecisionGate } from "./decision-gate";
import type { FourTabAnalysisSnapshot, LevelCluster } from "./four-tab-snapshot-v2";

function cluster(id: string, price: number): LevelCluster {
  return {
    id,
    zone: { low: price, high: price },
    members: [{ id: `${id}:member`, engineId: "TEST", snapshotId: "engine", zone: { low: price, high: price }, strength: 1, independenceKey: id, label: id }],
    independentSourceCount: 1,
    strengthScore: 1,
  };
}

const checkpoint = cluster("entry", 100);
const targetX = cluster("target", 110);
const invalidation = cluster("stop", 90);

function snapshot(state: FourTabAnalysisSnapshot["decisionScenario"]["state"] = "CONFIRMED"): FourTabAnalysisSnapshot {
  return {
    snapshotId: "snapshot",
    symbol: "BTCUSDT",
    primaryTimeframe: "4H",
    asOfCloseTime: 1000,
    engineSnapshotIds: { TEST: "engine" },
    dataCoverage: {
      availableTimeframes: ["15M", "4H", "1D"],
      missingTimeframes: [],
      sourceCutoffs: { "15M": 1000, "4H": 1000, "1D": 1000 },
      mtfContext: { lowerTiming: "AVAILABLE", higherRegime: "AVAILABLE", counterTrend: false },
      label: "ĐẦY ĐỦ",
    },
    directionStructure: { label: "trend", direction: "BULLISH", reason: "test" },
    priceMap: { checkpoint, targetX, invalidation },
    participationLiquidity: { label: "ok", reason: "test", partial: false },
    decisionScenario: {
      state,
      direction: "BULLISH",
      confidence: "Khá",
      confirmedAt: state === "CONFIRMED" ? 1000 : undefined,
      branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "test", checkpoint, targetX, invalidation }],
      targetX,
      invalidation,
      trigger: "close confirmed",
    },
  };
}

describe("evaluateDecisionGate", () => {
  it("allows a confirmed route only when MTF coverage is complete", () => {
    expect(evaluateDecisionGate(snapshot())).toMatchObject({ code: "ACTIONABLE", actionable: true });
  });

  it("keeps a valid but unconfirmed route in watch state", () => {
    expect(evaluateDecisionGate(snapshot("FORMING"))).toMatchObject({ code: "WATCH", actionable: false });
  });

  it("blocks partial MTF coverage", () => {
    const event = snapshot();
    expect(evaluateDecisionGate({
      ...event,
      dataCoverage: {
        ...event.dataCoverage!,
        availableTimeframes: ["4H", "1D"],
        missingTimeframes: ["15M"],
        sourceCutoffs: { "4H": 1000, "1D": 1000 },
        mtfContext: { lowerTiming: "MISSING", higherRegime: "AVAILABLE", counterTrend: false },
        label: "KHÁ ĐẦY ĐỦ",
      },
    })).toMatchObject({ code: "NO_TRADE_MTF", actionable: false });
  });

  it("blocks a route that does not match the atomic price map", () => {
    const event = snapshot();
    expect(evaluateDecisionGate({
      ...event,
      priceMap: { ...event.priceMap, targetX: cluster("other-target", 112) },
    })).toMatchObject({ code: "NO_TRADE_ROUTE", actionable: false });
  });

  it("blocks a scenario that conflicts with structure direction", () => {
    const event = snapshot();
    expect(evaluateDecisionGate({
      ...event,
      directionStructure: { ...event.directionStructure, direction: "BEARISH" },
    })).toMatchObject({ code: "NO_TRADE_CONFLICT", actionable: false });
  });
});
