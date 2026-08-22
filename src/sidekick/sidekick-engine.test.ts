import { describe, expect, it, vi } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { SidekickCache } from "./cache";
import { buildSidekickContext } from "./context-builder";
import { fallbackNarrative, fallbackOutput } from "./fallback";
import { adaptFourTabSnapshot } from "./integration-adapter";
import { buildChartOperations } from "./chart-presentation";
import { renderTemplate } from "./rendering";
import { SidekickService } from "./service";
import { SidekickProviderError } from "./provider";
import { InMemorySnapshotRepository, KvSnapshotRepository } from "./snapshot-repository";
import { validateModelOutput } from "./validator";
import { buildMarketIdentity, buildPricePathProjection } from "./price-path";
import { validateQuickAnswer } from "./quick-answer";
import { trustedSidekickBundle } from "./trusted-bundle";
import type { EntryProjectionCandidate, SidekickProvider, SidekickSnapshotBundle } from "./types";

const zone = (low: number, high = low) => ({ low, high, mid: (low + high) / 2 });
const candidate = (overrides: Partial<EntryProjectionCandidate> = {}): EntryProjectionCandidate => ({
  id: "near",
  snapshotId: "snap",
  stateVersion: 1,
  side: "SHORT",
  state: "ACTIVE",
  scenarioType: "PRIMARY",
  chartTimeframe: "15M",
  sourceTimeframe: "4H",
  primarySource: { engineId: "PIVOT", objectId: "pivot", label: "R3 Pivot" },
  executableEntry: { displayPrice: 100, entryZoneId: "entry", entryZone: zone(99, 101), orderIntent: "LIMIT_WAIT" },
  expectedDestination: { zoneId: "x", zone: zone(90, 92), description: "Mục tiêu" },
  targets: [{ label: "X", zoneId: "x", zone: zone(90, 92), rewardRisk: 2 }],
  invalidation: { zoneId: "invalid", zone: zone(104, 105), condition: "Nến đóng trên vùng" },
  confirmationCondition: "Có phản ứng nến đóng",
  setupQuality: { score: 86, label: "RẤT_TỐT", isProbability: false },
  reachability: { score: 80, label: "CÓ_THỂ_TIẾP_CẬN", distancePercent: 1 },
  supportingEvidenceIds: ["e1"],
  contradictingEvidenceIds: [],
  chartObjectIds: ["pivot"],
  createdAtCloseTime: 1,
  ...overrides,
});

const cluster = (id: string, low: number, high = low): LevelCluster => ({
  id,
  zone: { low, high },
  members: [{ id: `${id}:member`, engineId: "PIVOT", snapshotId: "engine", zone: { low, high }, strength: 0.8, independenceKey: id, label: id }],
  independentSourceCount: 1,
  strengthScore: 0.8,
});

const snapshot = (): FourTabAnalysisSnapshot => {
  const checkpoint = cluster("entry", 100);
  const targetX = cluster("target-x", 110);
  const targetY = cluster("target-y", 120);
  const invalidation = cluster("invalid", 95);
  return {
    snapshotId: "snap",
    symbol: "BTC/USDT",
    primaryTimeframe: "4H",
    asOfCloseTime: 1,
    engineSnapshotIds: { PIVOT: "engine" },
    chartObjects: [{ objectId: "pivot", sourceEngine: "PIVOT", sourceSnapshotId: "engine", rendererKind: "LEVEL" }],
    directionStructure: { label: "Tăng", direction: "BULLISH", reason: "Cấu trúc tăng" },
    priceMap: { checkpoint, targetX, targetY, invalidation, obstacleCount: 1 },
    participationLiquidity: { label: "MODERATE", reason: "Vừa", partial: false },
    decisionScenario: {
      state: "WATCH",
      direction: "BULLISH",
      confidence: "Cao",
      targetX,
      invalidation,
      branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "Chờ phản ứng", checkpoint, targetX, invalidation }],
    },
  };
};

const bundleAt = (snapshotId: string, asOfCloseTime: number, symbol = "BTC/USDT"): SidekickSnapshotBundle => {
  const marketSnapshot = snapshot();
  marketSnapshot.snapshotId = snapshotId;
  marketSnapshot.asOfCloseTime = asOfCloseTime;
  marketSnapshot.symbol = symbol;
  return {
    snapshot: marketSnapshot,
    candidates: [candidate({ id: `candidate:${snapshotId}`, snapshotId, stateVersion: asOfCloseTime, createdAtCloseTime: asOfCloseTime })],
    calibrationFingerprint: `calibration:${snapshotId}`,
    visibleChartObjectIds: new Set(["pivot"]),
  };
};

describe("completed Sidekick engine paths", () => {
  it("uses bounded expiring LRU cache entries", () => {
    let now = 0;
    const cache = new SidekickCache<number>(2, 10, () => now);
    cache.set("a", 1);
    cache.set("b", 2);
    expect(cache.get("a")).toBe(1);
    cache.set("c", 3);
    expect(cache.get("b")).toBeUndefined();
    now = 11;
    expect(cache.get("a")).toBeUndefined();
  });

  it("renders every supported price and calibrated-stat placeholder", () => {
    expect(renderTemplate("{{entryZone}} → {{targetX}} / {{destinationZone}} / {{stat.winRate}}", candidate(), { winRate: 0.625 }))
      .toBe("99–101 → 90–92 / 90–92 / 0.625");
  });

  it("rejects invented placeholders, numeric literals, and unreferenced evidence", () => {
    const item = candidate();
    const bundle = { snapshot: snapshot(), candidates: [item], calibrationFingerprint: "none" };
    const projection = buildPricePathProjection(item, 100);
    const marketFingerprint = buildMarketIdentity(bundle.snapshot).fingerprint;
    const context = buildSidekickContext(bundle, item, projection);
    const fallback = fallbackOutput(item, projection, marketFingerprint);
    expect(validateModelOutput(fallback, context).selectedCandidateId).toBe(item.id);
    expect(() => validateModelOutput({ ...fallback, entryTemplate: "Giá 123" }, context)).toThrow("numeric literal");
    expect(() => validateModelOutput({ ...fallback, entryTemplate: "Giá १२३" }, context)).toThrow("numeric literal");
    expect(() => validateModelOutput({ ...fallback, entryTemplate: "{{madeUp}}" }, context)).toThrow("placeholder");
    expect(() => validateModelOutput({ ...fallback, reasonItems: [{ evidenceId: "e1", textTemplate: "Có hỗ trợ" }] }, context)).toThrow("not referenced");
    expect(() => validateModelOutput({ ...fallback, projectionId: "path:other" }, context)).toThrow("projection mismatch");
    expect(() => validateModelOutput({ ...fallback, pathStepItems: [...fallback.pathStepItems].reverse() }, context)).toThrow("reordered");
    expect(() => validateModelOutput({ ...fallback, expectedPathTemplate: "Giá sẽ chạm vùng" }, context)).toThrow("Unsafe claim");

    const semanticCandidate = candidate({ supportingEvidenceIds: ["e1"], contradictingEvidenceIds: ["e2"] });
    const semanticProjection = buildPricePathProjection(semanticCandidate, 100);
    const semanticContext = buildSidekickContext({ ...bundle, candidates: [semanticCandidate] }, semanticCandidate, semanticProjection);
    const semanticFallback = fallbackOutput(semanticCandidate, semanticProjection, marketFingerprint);
    expect(() => validateModelOutput({
      ...semanticFallback,
      reasonItems: [{ evidenceId: "e2", textTemplate: "Có tín hiệu đối nghịch" }],
      referencedEvidenceIds: ["e2"],
    }, semanticContext)).toThrow("not referenced or allowed");

    const nonFiniteStatsContext = buildSidekickContext(
      { ...bundle, calibratedStats: { broken: Number.NaN } },
      item,
      projection,
    );
    expect(() => validateModelOutput({ ...fallback, historicalStatsTemplate: "{{stat.broken}}" }, nonFiniteStatsContext)).toThrow("placeholder");
  });

  it("enforces the quick-answer sentence budget instead of trusting the prompt", () => {
    const item = candidate();
    const bundle = { snapshot: snapshot(), candidates: [item], calibrationFingerprint: "none" };
    const context = buildSidekickContext(bundle, item, buildPricePathProjection(item, 100), "Kịch bản thế nào?");
    expect(() => validateQuickAnswer({
      headlineTemplate: "Tóm tắt kế hoạch",
      answerTemplate: "Theo dõi {{entryZone}}. Chờ phản ứng rõ. Chưa hành động.",
    }, context)).toThrow("two-sentence limit");
  });

  it("adapts quality to a 0-100 scale and preserves branch target X", () => {
    const adapted = adaptFourTabSnapshot(snapshot(), 100)[0];
    expect(adapted.setupQuality.score).toBe(90);
    expect(adapted.reachability.score).toBe(88);
    expect(adapted.targets.map((target) => [target.label, target.zoneId])).toEqual([["X", "target-x"], ["Y", "target-y"]]);
  });

  it("keeps Sidekick narrative and chart labels free of route codes", () => {
    const item = candidate({
      expectedDestination: { zoneId: "x", zone: zone(90, 92), description: "Target X" },
      targets: [
        { label: "X", zoneId: "x", zone: zone(90, 92), rewardRisk: 2 },
        { label: "Y", zoneId: "y", zone: zone(84, 86), rewardRisk: 3 },
      ],
    });
    const narrative = fallbackNarrative(item);
    const labels = buildChartOperations(item).flatMap((operation) => "label" in operation ? [operation.label] : []);

    expect(narrative.targets).toEqual(["Mục tiêu gần 90–92 đang được đánh dấu trên biểu đồ.", "Mục tiêu tiếp theo 84–86 đang được đánh dấu trên biểu đồ."]);
    expect(labels).toEqual(expect.arrayContaining(["mục tiêu gần", "Mục tiêu tiếp theo"]));
    expect(JSON.stringify({ narrative, labels })).not.toMatch(/Target X|Mục tiêu [XYZ]|\b[XYZ]\b/);
  });

  it("does not mark a conditional alternative as confirmed with the primary scenario", () => {
    const base = snapshot();
    const adapted = adaptFourTabSnapshot({
      ...base,
      decisionScenario: {
        ...base.decisionScenario,
        state: "CONFIRMED",
        branches: [
          ...base.decisionScenario.branches!,
          {
            type: "ALTERNATIVE",
            direction: "BEARISH",
            reason: "Chỉ kích hoạt khi xu hướng chính hỏng",
            checkpoint: cluster("short-entry", 95),
            targetX: cluster("short-target", 85),
            invalidation: cluster("short-invalid", 101),
          },
        ],
      },
    }, 100);

    expect(adapted.find((item) => item.side === "LONG")?.state).toBe("BREAK_CONFIRMED");
    const alternative = adapted.find((item) => item.side === "SHORT");
    expect(alternative?.state).toBe("PROJECTED");
    expect(alternative?.confirmationCondition).toContain("kịch bản chính không còn đúng");
    expect(alternative?.targets.map((target) => target.zoneId)).toEqual(["short-target"]);
  });

  it("only attaches chart objects whose engine provenance belongs to that branch route", () => {
    const base = snapshot();
    const alternative = {
      type: "ALTERNATIVE" as const,
      direction: "BEARISH" as const,
      reason: "Dự phòng",
      checkpoint: cluster("short-entry", 95),
      targetX: cluster("short-target", 85),
      invalidation: cluster("short-invalid", 101),
    };
    const routeObject = (objectId: string) => ({ objectId, sourceEngine: "PIVOT", sourceSnapshotId: "engine", rendererKind: "LEVEL" as const });
    const adapted = adaptFourTabSnapshot({
      ...base,
      chartObjects: [
        routeObject("entry:member"),
        routeObject("target-x:member"),
        routeObject("short-entry:member"),
        routeObject("short-target:member"),
        routeObject("unrelated-object"),
      ],
      decisionScenario: { ...base.decisionScenario, branches: [...base.decisionScenario.branches!, alternative] },
    }, 100);

    expect(adapted.find((item) => item.side === "LONG")?.chartObjectIds).toEqual(["entry:member", "target-x:member"]);
    expect(adapted.find((item) => item.side === "SHORT")?.chartObjectIds).toEqual(["short-entry:member", "short-target:member"]);
  });

  it("distinguishes breakout, retest reaction, and reached-target lifecycle states", () => {
    const base = snapshot();
    const withState = (state: FourTabAnalysisSnapshot["decisionScenario"]["state"], reachedTargetIds?: readonly string[]) => adaptFourTabSnapshot({
      ...base,
      decisionScenario: { ...base.decisionScenario, state, reachedTargetIds },
    }, 101)[0];

    expect(withState("FORMING").state).toBe("ACTIVE");
    expect(withState("CONFIRMED").state).toBe("BREAK_CONFIRMED");
    expect(withState("RETESTING").state).toBe("REACTION_FORMING");
    expect(withState("REACTION_CONFIRMED").state).toBe("REACTION_CONFIRMED");
    expect(withState("REACTION_CONFIRMED", ["target-x"]).state).toBe("TARGET_X_REACHED");
  });

  it("preserves authoritative X/Y progress while keeping a remaining Z target manageable", () => {
    const base = snapshot();
    const targetZ = cluster("target-z", 130);
    const adapted = adaptFourTabSnapshot({
      ...base,
      priceMap: { ...base.priceMap, targetZ },
      decisionScenario: {
        ...base.decisionScenario,
        state: "REACTION_CONFIRMED",
        reachedTargetIds: ["target-x", "target-y"],
      },
    }, 125)[0];
    const projection = buildPricePathProjection(adapted, 125);

    expect(adapted.state).toBe("TARGET_Y_REACHED");
    expect(adapted.reachedTargetZoneIds).toEqual(["target-x", "target-y"]);
    expect(projection.status).toBe("MANAGING");
    expect(projection.steps.find((step) => step.progress === "CURRENT")?.zoneId).toBe("target-z");
  });

  it("selects nearest entries and invalidates the cache when price crosses a route boundary", async () => {
    const near = candidate();
    const far = candidate({
      id: "far",
      executableEntry: { ...candidate().executableEntry, displayPrice: 200, entryZoneId: "entry-far", entryZone: zone(199, 201) },
      expectedDestination: { zoneId: "far-target", zone: zone(189, 191), description: "Mục tiêu" },
      targets: [{ label: "X", zoneId: "far-target", zone: zone(189, 191), rewardRisk: 2 }],
      invalidation: { zoneId: "far-invalid", zone: zone(209, 211), condition: "Nến đóng trên vùng" },
    });
    const bundle: SidekickSnapshotBundle = { snapshot: snapshot(), candidates: [near, far], calibrationFingerprint: "none" };
    const repository = new InMemorySnapshotRepository();
    repository.publish(bundle);
    const beforeEntry = buildPricePathProjection(far, 195);
    const inEntry = buildPricePathProjection(far, 200);
    const marketFingerprint = buildMarketIdentity(bundle.snapshot).fingerprint;
    const complete = vi.fn(async (_system: string, prompt: string) => {
      const projectionId = (JSON.parse(prompt) as { projectedPath: { projectionId: string } }).projectedPath.projectionId;
      return fallbackOutput(far, projectionId === beforeEntry.projectionId ? beforeEntry : inEntry, marketFingerprint);
    });
    const provider: SidekickProvider = { model: "kimi-k2.6", complete };
    const service = new SidekickService(repository, provider);
    const request = { snapshotId: "snap", task: "NEAREST_ENTRY" as const, currentPrice: 195, locale: "vi-VN" as const };

    const first = await service.analyze(request);
    const second = await service.analyze(request);
    const crossed = await service.analyze({ ...request, currentPrice: 200 });
    expect(first.facts.candidateId).toBe("far");
    expect(second.facts.candidateId).toBe("far");
    expect(crossed.projectionId).toBe(inEntry.projectionId);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(second.requestId).not.toBe(first.requestId);
  });

  it("does not repair-retry or cache transient provider failures", async () => {
    const repository = new InMemorySnapshotRepository();
    repository.publish({ snapshot: snapshot(), candidates: [candidate()], calibrationFingerprint: "none" });
    const complete = vi.fn(async () => {
      throw new SidekickProviderError("VietAPI request failed (429)", 429, "PROVIDER_RATE_LIMITED");
    });
    const service = new SidekickService(repository, { model: "kimi-k2.6", complete });
    const request = { snapshotId: "snap", task: "PROJECT_PATH" as const, currentPrice: 100, locale: "vi-VN" as const };

    expect((await service.analyze(request)).status).toBe("FALLBACK");
    expect((await service.analyze(request)).status).toBe("FALLBACK");
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("propagates caller cancellation instead of converting it into a fallback answer", async () => {
    const repository = new InMemorySnapshotRepository();
    repository.publish({ snapshot: snapshot(), candidates: [candidate()], calibrationFingerprint: "none" });
    const controller = new AbortController();
    const complete = vi.fn(async () => {
      controller.abort();
      throw new SidekickProviderError("aborted", 499, "PROVIDER_UNAVAILABLE");
    });
    const service = new SidekickService(repository, { model: "kimi-k2.6", complete });

    await expect(service.analyze({ snapshotId: "snap", task: "PROJECT_PATH", currentPrice: 100, locale: "vi-VN" }, controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("uses a compact single-pass prompt for a direct user question", async () => {
    const repository = new InMemorySnapshotRepository();
    repository.publish({ snapshot: snapshot(), candidates: [candidate()], calibrationFingerprint: "none" });
    const complete = vi.fn(async (_system: string, prompt: string) => {
      const parsed = JSON.parse(prompt) as { mode: string; rules: { requiredPlaceholders: string[] } };
      expect(parsed.mode).toBe("FAST_GROUNDED_ANSWER");
      expect(parsed.rules.requiredPlaceholders).toEqual(["entryZone", "confirmation", "invalidationZone"]);
      expect(prompt.length).toBeLessThan(3_000);
      return {
        headlineTemplate: "Vùng entry tham chiếu là {{entryZone}}",
        answerTemplate: "Chỉ cân nhắc sau khi {{confirmation}}; nên dừng nếu giá đi qua {{invalidationZone}} theo hướng bất lợi.",
      };
    });
    const service = new SidekickService(repository, { model: "deepseek-v4-flash", complete });

    const response = await service.analyze({
      snapshotId: "snap",
      task: "CUSTOM_QUESTION",
      userQuestion: "Entry tối ưu đang ở đâu?",
      currentPrice: 100,
      locale: "vi-VN",
    });

    expect(response.status).toBe("SUCCESS");
    expect(response.renderedNarrative?.headline).toContain("99–101");
    expect(response.renderedNarrative?.opening).toContain("104–105");
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("falls back after one invalid quick answer instead of starting a long repair loop", async () => {
    const repository = new InMemorySnapshotRepository();
    repository.publish({ snapshot: snapshot(), candidates: [candidate()], calibrationFingerprint: "none" });
    const complete = vi.fn(async () => ({ headlineTemplate: "Giá 123", answerTemplate: "Chắc chắn thắng" }));
    const service = new SidekickService(repository, { model: "deepseek-v4-flash", complete });

    const response = await service.analyze({
      snapshotId: "snap",
      task: "CUSTOM_QUESTION",
      userQuestion: "Entry tối ưu đang ở đâu?",
      currentPrice: 100,
      locale: "vi-VN",
    });

    expect(response.status).toBe("FALLBACK");
    expect(response.renderedNarrative?.headline).toContain("99–101");
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("keeps a live invalidation cross non-actionable until a closed candle confirms it", async () => {
    const repository = new InMemorySnapshotRepository();
    repository.publish({ snapshot: snapshot(), candidates: [candidate()], calibrationFingerprint: "none" });
    const complete = vi.fn(async () => ({ headlineTemplate: "Giá 123", answerTemplate: "Chắc chắn thắng" }));
    const service = new SidekickService(repository, { model: "deepseek-v4-flash", complete });

    const response = await service.analyze({
      snapshotId: "snap",
      task: "CUSTOM_QUESTION",
      userQuestion: "Entry tối ưu đang ở đâu?",
      currentPrice: 106,
      locale: "vi-VN",
    });

    expect(response.pricePath?.status).toBe("CONDITIONAL");
    expect(response.pricePath?.lifecycle.failed).toBe(false);
    expect(response.machineOutput?.decision).toBe("WAIT");
    expect(response.pricePath?.summary).toContain("chờ nến đóng xác nhận");
  });

  it("uses the snapshot checkpoint when a caller omits the live price", async () => {
    const repository = new InMemorySnapshotRepository();
    const marketSnapshot = snapshot();
    marketSnapshot.priceMap.checkpoint = cluster("entry", 100);
    repository.publish({ snapshot: marketSnapshot, candidates: [candidate()], calibrationFingerprint: "none" });
    const complete = vi.fn(async () => {
      throw new SidekickProviderError("offline", 502, "PROVIDER_UNAVAILABLE");
    });
    const service = new SidekickService(repository, { model: "kimi-k2.6", complete });

    const response = await service.analyze({ snapshotId: "snap", task: "PROJECT_PATH", locale: "vi-VN" });
    expect(response.pricePath?.relation).toBe("IN_ENTRY");
    expect(response.pricePath?.status).not.toBe("UNAVAILABLE");
  });

  it("round-trips visible chart object IDs through KV storage", async () => {
    const values = new Map<string, string>();
    const repository = new KvSnapshotRepository({
      get: async (key) => values.get(key) ?? null,
      put: async (key, value) => { values.set(key, value); },
    });
    const marketSnapshot = snapshot();
    marketSnapshot.chartObjects = [
      ...(marketSnapshot.chartObjects ?? []),
      { objectId: "trendline", sourceEngine: "PIVOT", sourceSnapshotId: "engine", rendererKind: "LINE" },
    ];
    const bundle: SidekickSnapshotBundle = {
      snapshot: marketSnapshot,
      candidates: [candidate()],
      calibrationFingerprint: "none",
      visibleChartObjectIds: new Set(["pivot", "trendline"]),
    };

    await repository.publish(bundle);
    const restored = await repository.getBundle("snap");
    expect(restored?.visibleChartObjectIds).toBeInstanceOf(Set);
    expect([...restored!.visibleChartObjectIds!]).toEqual(["pivot", "trendline"]);
  });

  it("round-trips detached reaction levels through snapshot storage", async () => {
    const repository = new InMemorySnapshotRepository();
    const bundle = bundleAt("reaction-storage", 20);
    bundle.reactionLevels = [{
      id: "reaction:4H:long",
      timeframe: "4H",
      side: "LONG",
      price: 90,
      strengthScore: 82,
      touches: 4,
      confirmedReactions: 3,
      distancePercent: 10,
      sourceKind: "TRENDLINE",
      sourceObjectId: "pivot",
      asOfCloseTime: 20,
      isProbability: false,
    }];
    repository.publish(bundle);

    (bundle.reactionLevels[0] as { price: number }).price = 1;
    const restored = await repository.getBundle("reaction-storage");
    expect(restored?.reactionLevels).toEqual([expect.objectContaining({
      id: "reaction:4H:long",
      price: 90,
      confirmedReactions: 3,
      isProbability: false,
    })]);
  });

  it("keeps only validated reaction levels and recomputes their live distance at the trust boundary", () => {
    const bundle = bundleAt("reaction-trusted", 20);
    bundle.reactionLevels = [{
      id: "reaction:4H:long",
      timeframe: "4H",
      side: "LONG",
      price: 90,
      strengthScore: 82,
      touches: 4,
      confirmedReactions: 3,
      distancePercent: 999,
      sourceKind: "STRUCTURE",
      asOfCloseTime: 20,
      isProbability: false,
    }];

    const trusted = trustedSidekickBundle(bundle, "reaction-trusted", 100);
    expect(trusted?.reactionLevels).toEqual([expect.objectContaining({
      id: "reaction:4H:long",
      distancePercent: 10,
      sourceKind: "STRUCTURE",
    })]);
  });

  it("detaches in-memory snapshots from publisher and reader mutations", async () => {
    const repository = new InMemorySnapshotRepository();
    const bundle: SidekickSnapshotBundle = {
      snapshot: snapshot(),
      candidates: [candidate()],
      calibrationFingerprint: "none",
      visibleChartObjectIds: new Set(["pivot"]),
    };
    repository.publish(bundle);

    (bundle.snapshot as { symbol: string }).symbol = "MUTATED/USDT";
    (bundle.candidates[0] as { stateVersion: number }).stateVersion = 999;
    const firstRead = await repository.getBundle("snap");
    expect(firstRead?.snapshot.symbol).toBe("BTC/USDT");
    expect(firstRead?.candidates[0].stateVersion).toBe(1);

    (firstRead!.snapshot as { symbol: string }).symbol = "READER/USDT";
    const secondRead = await repository.getBundle("snap");
    expect(secondRead?.snapshot.symbol).toBe("BTC/USDT");
    expect(await repository.isCurrent("snap", "near", 1)).toBe(true);
  });

  it("rejects corrupted nested bundle data instead of letting it crash analysis", async () => {
    const repository = new InMemorySnapshotRepository();
    const malformed = bundleAt("malformed", 2);
    const original = malformed.candidates[0];
    malformed.candidates = [{
      ...original,
      executableEntry: { ...original.executableEntry, displayPrice: -1, entryZone: zone(-2, -1) },
    }];
    expect(() => repository.publish(malformed)).toThrow("Invalid Sidekick snapshot bundle");

    const values = new Map<string, string>();
    const kv = new KvSnapshotRepository({
      get: async (key) => values.get(key) ?? null,
      put: async (key, value) => { values.set(key, value); },
    });
    const valid = bundleAt("kv-corrupted", 3);
    await kv.publish(valid);
    const raw = JSON.parse(values.get("sidekick:snapshot:kv-corrupted")!) as { candidates: Array<{ targets: Array<{ rewardRisk: number }> }> };
    raw.candidates[0].targets[0].rewardRisk = Number.NaN;
    values.set("sidekick:snapshot:kv-corrupted", JSON.stringify(raw));
    expect(await kv.getBundle("kv-corrupted")).toBeNull();

    const badReaction = bundleAt("bad-reaction", 4);
    badReaction.reactionLevels = [{
      id: "reaction:bad",
      timeframe: "4H",
      side: "LONG",
      price: 90,
      strengthScore: 80,
      touches: 1,
      confirmedReactions: 2,
      distancePercent: 10,
      sourceKind: "TRENDLINE",
      asOfCloseTime: 4,
      isProbability: false,
    }];
    expect(() => repository.publish(badReaction)).toThrow("Invalid Sidekick snapshot bundle");
  });

  it("keeps the newest cutoff current and bounds current-market bookkeeping", async () => {
    const repository = new InMemorySnapshotRepository(1);
    repository.publish(bundleAt("new", 20));
    repository.publish(bundleAt("old", 10));
    expect(await repository.getBundle("old")).toBeNull();
    expect(await repository.isCurrent("new", "candidate:new", 20)).toBe(true);

    const bounded = new InMemorySnapshotRepository(2);
    bounded.publish(bundleAt("new", 20));
    bounded.publish(bundleAt("eth", 30, "ETH/USDT"));
    bounded.publish(bundleAt("sol", 40, "SOL/USDT"));
    const internal = bounded as unknown as { current: Map<string, unknown> };
    expect(internal.current.size).toBeLessThanOrEqual(2);
  });

  it("does not let an older KV publication replace the current cutoff and rejects invalid TTLs", async () => {
    const values = new Map<string, string>();
    const repository = new KvSnapshotRepository({
      get: async (key) => values.get(key) ?? null,
      put: async (key, value) => { values.set(key, value); },
    });
    await repository.publish(bundleAt("kv-new", 20));
    await repository.publish(bundleAt("kv-old", 10));
    expect(values.get("sidekick:current:BTC/USDT:4H")).toBe("kv-new");
    await expect(repository.publish(bundleAt("bad-ttl", 30), Number.POSITIVE_INFINITY)).rejects.toThrow("Invalid Sidekick snapshot TTL");
    await expect(repository.publish(bundleAt("bad-ttl", 30), Number.NaN)).rejects.toThrow("Invalid Sidekick snapshot TTL");
  });
});
