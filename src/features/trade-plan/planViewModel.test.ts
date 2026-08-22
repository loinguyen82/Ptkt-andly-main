import { describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { buildTradePlanView, isTradePlanHistoryEvent } from "./planViewModel";

function level(id: string, low: number, high: number): LevelCluster {
  return {
    id,
    zone: { low, high },
    members: [{ id: `${id}:member`, engineId: "TEST", snapshotId: "engine", zone: { low, high }, strength: 0.8, independenceKey: id, label: id }],
    independentSourceCount: 1,
    strengthScore: 0.8,
  };
}

function snapshot(direction: "BULLISH" | "BEARISH" = "BULLISH"): FourTabAnalysisSnapshot {
  const checkpoint = level("entry", 100, 102);
  const invalidation = direction === "BULLISH" ? level("stop", 95, 96) : level("stop", 106, 107);
  const targetX = direction === "BULLISH" ? level("tp1", 110, 111) : level("tp1", 91, 92);
  const targetY = direction === "BULLISH" ? level("tp2", 120, 121) : level("tp2", 81, 82);
  const targetZ = direction === "BULLISH" ? level("tp3", 130, 131) : level("tp3", 71, 72);
  return {
    snapshotId: "four-tab:fixture",
    symbol: "BTC/USDT",
    primaryTimeframe: "4H",
    asOfCloseTime: 1_700_000_000_000,
    engineSnapshotIds: { TEST: "engine" },
    directionStructure: { label: "Trend", direction, reason: "Engine structure" },
    priceMap: { checkpoint, invalidation, targetX, targetY, targetZ, obstacleCount: 1 },
    participationLiquidity: { label: "STRONG", reason: "Volume available", partial: false },
    decisionScenario: {
      state: "CONFIRMED",
      direction,
      confidence: "Khá",
      targetX,
      invalidation,
      branches: [{ type: "PRIMARY", direction, reason: "route", checkpoint, invalidation, targetX }],
    },
  };
}

describe("buildTradePlanView", () => {
  it("maps an engine-confirmed long route to entry, stop and three targets", () => {
    const plan = buildTradePlanView(snapshot(), 103);

    expect(plan.actionable).toBe(true);
    expect(plan.side).toBe("LONG");
    expect(plan.entry?.price).toBe(101);
    expect(plan.stop?.price).toBe(95);
    expect(plan.targets.map((target) => target.price)).toEqual([110, 120, 130]);
    expect(plan.targets[0]?.rewardRisk).toBeCloseTo(1.5);
    expect(plan.distanceToEntryPercent).toBeCloseTo(2 / 103 * 100, 4);
    expect(plan.event.symbol).toBe("BTCUSDT");
    expect(isTradePlanHistoryEvent(plan.event)).toBe(true);
  });

  it("reverses stop and target edge selection for a short route", () => {
    const plan = buildTradePlanView(snapshot("BEARISH"), 99);

    expect(plan.actionable).toBe(true);
    expect(plan.side).toBe("SHORT");
    expect(plan.entry?.price).toBe(101);
    expect(plan.stop?.price).toBe(107);
    expect(plan.targets.map((target) => target.price)).toEqual([92, 82, 72]);
    expect(plan.targets[0]?.rewardRisk).toBeCloseTo(1.5);
  });

  it("does not invent a trade plan for NO_TRADE or missing MTF coverage", () => {
    const noTrade = snapshot();
    noTrade.decisionScenario = { ...noTrade.decisionScenario, state: "NO_TRADE", direction: "NEUTRAL", branches: [{ type: "NO_TRADE", direction: "NEUTRAL", reason: "wait" }] };
    const incomplete = snapshot();
    incomplete.dataCoverage = { availableTimeframes: ["4H"], missingTimeframes: ["1D"], label: "THIẾU DỮ LIỆU" };

    for (const input of [noTrade, incomplete]) {
      const plan = buildTradePlanView(input, 101);
      expect(plan.actionable).toBe(false);
      expect(plan.entry).toBeUndefined();
      expect(plan.stop).toBeUndefined();
      expect(plan.targets).toEqual([]);
    }
  });

  it("suppresses a plan when the displayed price map diverges from the validated primary route", () => {
    const inconsistent = snapshot();
    inconsistent.priceMap = { ...inconsistent.priceMap, targetX: level("unrelated-target", 80, 81) };

    const plan = buildTradePlanView(inconsistent, 101);

    expect(plan.actionable).toBe(false);
    expect(plan.entry).toBeUndefined();
    expect(plan.stop).toBeUndefined();
    expect(plan.targets).toEqual([]);
  });

  it("suppresses a plan when the Scenario overlay levels diverge from the validated route", () => {
    const inconsistent = snapshot();
    inconsistent.decisionScenario = { ...inconsistent.decisionScenario, targetX: level("scenario-only-target", 110, 111) };

    const plan = buildTradePlanView(inconsistent, 101);

    expect(plan.actionable).toBe(false);
    expect(plan.targets).toEqual([]);
  });

  it("never exposes entry, stop or targets while the scenario state is NO_TRADE", () => {
    const noTradeWithStaleRoute = snapshot();
    noTradeWithStaleRoute.decisionScenario = { ...noTradeWithStaleRoute.decisionScenario, state: "NO_TRADE" };

    const plan = buildTradePlanView(noTradeWithStaleRoute, 101);

    expect(plan.actionable).toBe(false);
    expect(plan.entry).toBeUndefined();
    expect(plan.stop).toBeUndefined();
    expect(plan.targets).toEqual([]);
  });

  it("stops the target ladder at the first optional target that is not farther than its predecessor", () => {
    const nonMonotonic = snapshot();
    nonMonotonic.priceMap = { ...nonMonotonic.priceMap, targetY: level("bad-tp2", 108, 109) };

    const plan = buildTradePlanView(nonMonotonic, 101);

    expect(plan.actionable).toBe(true);
    expect(plan.targets.map((target) => target.label)).toEqual(["TP1"]);
  });

  it("rejects a forged history event that claims route levels while the scenario is NO_TRADE", () => {
    const actionableEvent = buildTradePlanView(snapshot(), 101).event;

    expect(isTradePlanHistoryEvent({ ...actionableEvent, state: "NO_TRADE" })).toBe(false);
  });

  it("changes the idempotency key only when the route or lifecycle changes", () => {
    const first = snapshot();
    const sameRouteNewSnapshot = { ...snapshot(), snapshotId: "four-tab:new", asOfCloseTime: 1_700_000_060_000 };
    const reachedTarget = snapshot();
    reachedTarget.decisionScenario = { ...reachedTarget.decisionScenario, reachedTargetIds: ["tp1"] };

    expect(buildTradePlanView(first).event.eventKey).toBe(buildTradePlanView(sameRouteNewSnapshot).event.eventKey);
    expect(buildTradePlanView(first).event.eventKey).not.toBe(buildTradePlanView(reachedTarget).event.eventKey);
  });
});
