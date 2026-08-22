import { describe, expect, it } from "vitest";
import { buildMarketIdentity, buildPricePathProjection, deterministicDecision, projectionZoneIds } from "./price-path";
import type { EntryProjectionCandidate } from "./types";

const zone = (low: number, high = low) => ({ low, high, mid: (low + high) / 2 });

const candidate = (overrides: Partial<EntryProjectionCandidate> = {}): EntryProjectionCandidate => ({
  id: "long-route",
  snapshotId: "snapshot",
  stateVersion: 1,
  side: "LONG",
  state: "APPROACHING",
  scenarioType: "PRIMARY",
  chartTimeframe: "15M",
  sourceTimeframe: "4H",
  primarySource: { engineId: "PIVOT", objectId: "pivot", label: "Pivot" },
  executableEntry: { displayPrice: 100, entryZoneId: "entry", entryZone: zone(99, 101), orderIntent: "WAIT_BREAK_RETEST" },
  expectedDestination: { zoneId: "target-x", zone: zone(109, 111), description: "Mục tiêu gần" },
  targets: [
    { label: "X", zoneId: "target-x", zone: zone(109, 111), rewardRisk: 2 },
    { label: "Y", zoneId: "target-y", zone: zone(119, 121), rewardRisk: 4 },
  ],
  invalidation: { zoneId: "invalid", zone: zone(89, 91), condition: "Nến đóng dưới vùng" },
  confirmationCondition: "Chờ nến đóng xác nhận",
  setupQuality: { score: 80, label: "TỐT", isProbability: false },
  reachability: { score: 80, label: "CÓ_THỂ_TIẾP_CẬN", distancePercent: 1 },
  supportingEvidenceIds: ["evidence"],
  contradictingEvidenceIds: [],
  chartObjectIds: [],
  createdAtCloseTime: 1,
  ...overrides,
});

describe("deterministic Sidekick price path", () => {
  it("builds a conditional break, retest, confirmation, then ordered target route", () => {
    const projection = buildPricePathProjection(candidate(), 95);

    expect(projection.relation).toBe("BEFORE_ENTRY");
    expect(projection.entryMode).toBe("BREAK_RETEST");
    expect(projection.status).toBe("WAITING");
    expect(projection.steps.map((step) => step.role)).toEqual([
      "ENTRY_TRIGGER",
      "ENTRY_RETEST",
      "ENTRY_CONFIRMATION",
      "TARGET",
      "TARGET",
    ]);
    expect(projection.steps.map((step) => step.zoneId)).toEqual(["entry", "entry", "entry", "target-x", "target-y"]);
    expect(projection.steps[0].progress).toBe("CURRENT");
    expect(projection.progress).toMatchObject({ completed: 0, total: 5, percent: 0, currentStepId: "long-route:entry-trigger" });
    expect(projection.progress.distanceToCurrentPercent).toBeCloseTo(4 / 95 * 100);
    expect(deterministicDecision(candidate(), projection)).toBe("WAIT");
  });

  it("never treats touching the entry zone as a confirmed bounce", () => {
    const projection = buildPricePathProjection(candidate({ state: "TOUCHED" }), 100);

    expect(projection.entryMode).toBe("AT_ZONE");
    expect(projection.status).toBe("WAITING");
    expect(projection.steps.find((step) => step.progress === "CURRENT")?.role).toBe("ENTRY_TRIGGER");
    expect(projection.lifecycle).toMatchObject({ triggerConfirmed: false, retestObserved: false, reactionConfirmed: false });
    expect(projection.steps.map((step) => step.instruction).join(" ")).not.toContain("đã bật");
    expect(deterministicDecision(candidate({ state: "TOUCHED" }), projection)).toBe("WAIT");
  });

  it("switches to a retest plan only after price has moved beyond the entry zone", () => {
    const before = buildPricePathProjection(candidate(), 95);
    const after = buildPricePathProjection(candidate({ state: "BREAK_CONFIRMED" }), 105);

    expect(after.relation).toBe("AFTER_ENTRY");
    expect(after.entryMode).toBe("RETEST");
    expect(after.steps.find((step) => step.progress === "CURRENT")?.role).toBe("ENTRY_RETEST");
    expect(after.lifecycle.triggerConfirmed).toBe(true);
    expect(after.projectionId).not.toBe(before.projectionId);
  });

  it("uses normalized direction rules symmetrically for a short route", () => {
    const short = candidate({
      id: "short-route",
      side: "SHORT",
      executableEntry: { displayPrice: 100, entryZoneId: "short-entry", entryZone: zone(99, 101), orderIntent: "WAIT_BREAK_RETEST" },
      expectedDestination: { zoneId: "short-x", zone: zone(89, 91), description: "Mục tiêu gần" },
      targets: [{ label: "X", zoneId: "short-x", zone: zone(89, 91), rewardRisk: 2 }],
      invalidation: { zoneId: "short-invalid", zone: zone(109, 111), condition: "Nến đóng trên vùng" },
    });

    const projection = buildPricePathProjection(short, 105);
    expect(projection.relation).toBe("BEFORE_ENTRY");
    expect(projection.entryMode).toBe("BREAK_RETEST");
    expect(projection.failure.instruction).toContain("đóng trên");
  });

  it("keeps alternatives conditional and waits for a closed-candle invalidation", () => {
    const alternative = candidate({ scenarioType: "ALTERNATIVE", state: "REACTION_CONFIRMED" });
    const conditional = buildPricePathProjection(alternative, 105);
    const liveCross = buildPricePathProjection(candidate(), 85);
    const recovered = buildPricePathProjection(candidate(), 95, liveCross.lifecycle);
    const failed = buildPricePathProjection(candidate({ state: "FAILED" }), 85);

    expect(conditional.status).toBe("CONDITIONAL");
    expect(deterministicDecision(alternative, conditional)).toBe("WAIT");
    expect(liveCross.status).toBe("CONDITIONAL");
    expect(liveCross.lifecycle.failed).toBe(false);
    expect(recovered.status).toBe("WAITING");
    expect(failed.status).toBe("FAILED");
    expect(failed.relation).toBe("PAST_INVALIDATION");
  });

  it("warns when the nearest destination does not compensate for the invalidation distance", () => {
    const weakReward = candidate({
      targets: [{ label: "X", zoneId: "target-x", zone: zone(104, 105), rewardRisk: 0.7 }],
      expectedDestination: { zoneId: "target-x", zone: zone(104, 105), description: "Mục tiêu gần" },
    });

    expect(buildPricePathProjection(weakReward, 95).warnings).toContain(
      "Đích gần chưa bù được khoảng tới mốc dừng; không coi đây là tỷ lệ hấp dẫn.",
    );
  });

  it("only exposes an entry direction after the closed-candle reaction is confirmed", () => {
    const breakout = candidate({ state: "BREAK_CONFIRMED" });
    const reacted = candidate({ state: "REACTION_CONFIRMED" });
    const breakoutPath = buildPricePathProjection(breakout, 105);
    const reactedPath = buildPricePathProjection(reacted, 105);

    expect(deterministicDecision(breakout, breakoutPath)).toBe("WAIT");
    expect(reactedPath.status).toBe("ENTRY_CONFIRMED");
    expect(deterministicDecision(reacted, reactedPath)).toBe("LONG");
    expect(reactedPath.steps.find((step) => step.progress === "CURRENT")?.role).toBe("TARGET");

    const weakQuality = candidate({ state: "REACTION_CONFIRMED", setupQuality: { score: 25, label: "YẾU", isProbability: false } });
    const poorReward = candidate({
      state: "REACTION_CONFIRMED",
      targets: [{ label: "X", zoneId: "target-x", zone: zone(104, 105), rewardRisk: 0.7 }],
      expectedDestination: { zoneId: "target-x", zone: zone(104, 105), description: "Mục tiêu gần" },
    });
    expect(deterministicDecision(weakQuality, buildPricePathProjection(weakQuality, 105))).toBe("WAIT");
    expect(deterministicDecision(poorReward, buildPricePathProjection(poorReward, 102))).toBe("WAIT");
  });

  it("advances targets in order and never regresses after a completed step", () => {
    const unconfirmedAtTarget = buildPricePathProjection(candidate({ state: "APPROACHING" }), 110);
    expect(unconfirmedAtTarget.status).toBe("WAITING");
    expect(unconfirmedAtTarget.steps.find((step) => step.progress === "CURRENT")?.role).toBe("ENTRY_TRIGGER");

    const confirmed = buildPricePathProjection(candidate({ state: "REACTION_CONFIRMED" }), 105);
    expect(confirmed.progress).toMatchObject({ completed: 3, total: 5, percent: 60 });
    expect(confirmed.steps.find((step) => step.progress === "CURRENT")?.zoneId).toBe("target-x");

    const liveWickAtFirstTarget = buildPricePathProjection(candidate({ state: "APPROACHING" }), 110, confirmed.lifecycle);
    expect(liveWickAtFirstTarget.status).toBe("ENTRY_CONFIRMED");
    expect(liveWickAtFirstTarget.progress).toMatchObject({ completed: 3, total: 5, percent: 60 });

    const atFirstTarget = buildPricePathProjection(candidate({
      state: "TARGET_X_REACHED",
      reachedTargetZoneIds: ["target-x"],
    }), 110, confirmed.lifecycle);
    expect(atFirstTarget.status).toBe("MANAGING");
    expect(atFirstTarget.progress).toMatchObject({ completed: 4, total: 5, percent: 80 });
    expect(atFirstTarget.steps.find((step) => step.progress === "CURRENT")?.zoneId).toBe("target-y");

    const pulledBack = buildPricePathProjection(candidate({ state: "APPROACHING" }), 100, atFirstTarget.lifecycle);
    expect(pulledBack.progress).toMatchObject({ completed: 4, total: 5, percent: 80 });
    expect(pulledBack.steps.find((step) => step.progress === "CURRENT")?.zoneId).toBe("target-y");

    const changedRoute = candidate({
      state: "APPROACHING",
      executableEntry: { displayPrice: 102, entryZoneId: "new-entry", entryZone: zone(101, 103), orderIntent: "WAIT_BREAK_RETEST" },
    });
    const reset = buildPricePathProjection(changedRoute, 99, pulledBack.lifecycle);
    expect(reset.routeId).not.toBe(pulledBack.routeId);
    expect(reset.progress.completed).toBe(0);
    expect(reset.lifecycle.reactionConfirmed).toBe(false);
  });

  it("does not complete a retest from a live touch before the engine confirms it", () => {
    const breakout = buildPricePathProjection(candidate({ state: "BREAK_CONFIRMED" }), 105);
    const liveRetest = buildPricePathProjection(candidate({ state: "BREAK_CONFIRMED" }), 100, breakout.lifecycle);
    const engineRetest = buildPricePathProjection(candidate({ state: "REACTION_FORMING" }), 100, liveRetest.lifecycle);

    expect(liveRetest.lifecycle.retestObserved).toBe(false);
    expect(liveRetest.steps.find((step) => step.progress === "CURRENT")?.role).toBe("ENTRY_RETEST");
    expect(engineRetest.lifecycle.retestObserved).toBe(true);
    expect(engineRetest.steps.find((step) => step.progress === "CURRENT")?.role).toBe("ENTRY_CONFIRMATION");
  });

  it("resets sticky lifecycle state when a scenario is re-armed on the same zones", () => {
    const failed = buildPricePathProjection(candidate({ state: "FAILED", createdAtCloseTime: 1 }), 85);
    const rearmed = buildPricePathProjection(candidate({ state: "APPROACHING", createdAtCloseTime: 2 }), 95, failed.lifecycle);

    expect(failed.lifecycle.failed).toBe(true);
    expect(rearmed.routeId).not.toBe(failed.routeId);
    expect(rearmed.lifecycle.failed).toBe(false);
    expect(rearmed.progress.completed).toBe(0);
  });

  it("returns unavailable instead of pretending a missing current price touched the entry", () => {
    const projection = buildPricePathProjection(candidate());
    expect(projection.relation).toBe("UNAVAILABLE");
    expect(projection.status).toBe("UNAVAILABLE");
    expect(projection.observedPrice).toBeUndefined();
  });

  it("fingerprints route relations rather than every live tick and only references engine zones", () => {
    const first = buildPricePathProjection(candidate(), 94);
    const second = buildPricePathProjection(candidate(), 95);
    const crossed = buildPricePathProjection(candidate(), 100);

    expect(first.projectionId).toBe(second.projectionId);
    expect(crossed.projectionId).not.toBe(first.projectionId);
    expect(projectionZoneIds(first)).toEqual(["entry", "target-x", "target-y", "invalid"]);
  });

  it("includes symbol, timeframe, cutoff and snapshot in the market identity", () => {
    const base = { snapshotId: "same", symbol: "BTCUSDT", primaryTimeframe: "4H", asOfCloseTime: 1 };
    expect(buildMarketIdentity(base).fingerprint).not.toBe(buildMarketIdentity({ ...base, symbol: "ETHUSDT" }).fingerprint);
    expect(buildMarketIdentity(base).fingerprint).not.toBe(buildMarketIdentity({ ...base, primaryTimeframe: "1H" }).fingerprint);
  });
});
