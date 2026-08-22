import { describe, expect, it } from "vitest";
import { buildSnapshot } from "@/core/fingerprint";
import type { Candle } from "@/core/types";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS } from "@/contracts/analysis-source-settings";
import { readOnlyAdapter } from "./adapters";
import { buildEvidenceGroups } from "./evidence-graph";
import { adaptPivot, ichimokuSnapshotIdentity } from "./existing-engine-adapters";
import type { IchimokuAnalysisSnapshot } from "@/spidertrend-ichimoku";
import { validateFourTabSnapshot, snapshotIdFromEngines, type FourTabAnalysisSnapshot } from "./four-tab-snapshot-v2";
import { FourTabAnalysisOrchestrator } from "./orchestrator-v2";

const level = (id: string, price: number) => ({ id, zone: { low: price, high: price }, members: [{ id: `member:${id}`, engineId: "TEST", snapshotId: "test-snapshot", zone: { low: price, high: price }, strength: 0.5, independenceKey: `source:${id}`, label: id }], independentSourceCount: 1, strengthScore: 0.5 });
const baseSnapshot = (): FourTabAnalysisSnapshot => ({ snapshotId: "s", symbol: "BTC", primaryTimeframe: "1H", asOfCloseTime: 10, engineSnapshotIds: { TEST: "test-snapshot" }, directionStructure: { label: "x", direction: "BEARISH", reason: "x" }, priceMap: { checkpoint: level("checkpoint", 100), invalidation: level("invalid", 110) }, participationLiquidity: { label: "x", reason: "x", partial: false }, decisionScenario: { state: "WATCH", direction: "BEARISH", confidence: "Trung bình", invalidation: level("invalid", 110) } });

describe("four-tab orchestration completion", () => {
  it("validates bearish geometry and coverage-state coherence", () => {
    expect(() => validateFourTabSnapshot(baseSnapshot())).not.toThrow();
    expect(() => validateFourTabSnapshot({ ...baseSnapshot(), priceMap: { ...baseSnapshot().priceMap, invalidation: level("invalid", 90) }, decisionScenario: { ...baseSnapshot().decisionScenario, invalidation: level("invalid", 90) } })).toThrow("Bearish invalidation");
    expect(() => validateFourTabSnapshot({ ...baseSnapshot(), dataCoverage: { availableTimeframes: [], missingTimeframes: ["1D"], label: "THIẾU DỮ LIỆU" } })).toThrow("no-trade");
    expect(() => validateFourTabSnapshot({ ...baseSnapshot(), dataCoverage: { availableTimeframes: [], missingTimeframes: [], label: "THIẾU DỮ LIỆU" } })).toThrow("Invalid MTF data coverage");
  });

  it("binds deterministic integration IDs to engine identity, not just snapshot IDs", () => {
    const first = buildSnapshot({ engineId: "A", engineVersion: "1", candles: [], asOfCloseTime: 1, config: {}, payload: null });
    const second = buildSnapshot({ engineId: "B", engineVersion: "1", candles: [], asOfCloseTime: 1, config: {}, payload: null });
    expect(snapshotIdFromEngines([first, second])).toBe(snapshotIdFromEngines([second, first]));
    expect(snapshotIdFromEngines([first], { source: true })).not.toBe(snapshotIdFromEngines([{ ...first, engineId: "B" }], { source: true }));
    expect(snapshotIdFromEngines([first], { source: true })).not.toBe(snapshotIdFromEngines([first], { source: false }));
    expect(snapshotIdFromEngines([first], { a: 1, b: 2 })).toBe(snapshotIdFromEngines([first], { b: 2, a: 1 }));
  });

  it("carries source snapshot provenance into chart object references", () => {
    const result = adaptPivot({ p: 100, r1: 101, r2: 102, r3: 103, s1: 99, s2: 98, s3: 97, symbol: "BTC", referencePeriodId: "d1", effectivePeriodId: "d2", referenceStartTimeMs: 1, effectiveFromMs: 2, referenceHigh: 101, referenceLow: 99, referenceClose: 100, referenceMode: "provider-daily", nonCanonical: false, sessionMode: "native" }, "pivot-snapshot");
    expect(result.objects).toHaveLength(7);
    expect(result.objects.every((object) => object.sourceSnapshotId === "pivot-snapshot")).toBe(true);
  });

  it("binds Ichimoku provenance to effective output while ignoring generation wall-clock time", () => {
    const base = {
      version: "1",
      symbol: "BTCUSDT",
      timeframe: "1H",
      candleOpenTime: 1,
      candleCloseTime: 2,
      generatedAt: 10,
      provisional: false,
      params: { tenkanLength: 9, kijunLength: 26, displacement: 26, senkouBLength: 52 },
      bias: "BULLISH",
      ichimoku: { tenkanRaw: [100], kijunRaw: [99] },
    } as unknown as IchimokuAnalysisSnapshot;
    expect(ichimokuSnapshotIdentity({ ...base, generatedAt: 20 })).toBe(ichimokuSnapshotIdentity(base));
    expect(ichimokuSnapshotIdentity({ ...base, bias: "BEARISH" })).not.toBe(ichimokuSnapshotIdentity(base));
    expect(ichimokuSnapshotIdentity({ ...base, ichimoku: { ...base.ichimoku, kijunRaw: [98] } })).not.toBe(ichimokuSnapshotIdentity(base));
  });

  it("prevents a read-only adapter from consuming another engine's snapshot", () => {
    const adapter = readOnlyAdapter<null>("EXPECTED", () => ({ evidence: [], levels: [] }));
    const wrong = buildSnapshot({ engineId: "WRONG", engineVersion: "1", candles: [], asOfCloseTime: 1, config: {}, payload: null });
    expect(() => adapter.adapt(wrong)).toThrow("cannot read");
  });

  it("does not boost confidence when duplicate evidence contradicts itself", () => {
    const common = { engineId: "E", engineSnapshotId: "s", family: "MARKET_STRUCTURE" as const, independenceKey: "same", plainReason: "x" };
    const [group] = buildEvidenceGroups([{ ...common, id: "bull", direction: "BULLISH", strength: 0.8 }, { ...common, id: "bear", direction: "BEARISH", strength: 0.7 }]);
    expect(group.direction).toBe("BULLISH");
    expect(group.effectiveStrength).toBeLessThan(0.8);
  });

  it("wires the volume source toggle and preserves unique engine provenance", () => {
    const candles: Candle[] = Array.from({ length: 40 }, (_, index) => { const close = 100 + index * 0.2; return { openTime: index * 100, closeTime: index * 100 + 99, open: close - 0.1, high: close + 0.5, low: close - 0.5, close, volume: 10 + index, closed: true }; });
    const context = { symbol: "BTCUSDT", timeframe: "1H", timeframeRole: "PRIMARY_THESIS" as const, candles, asOfCloseTime: candles.at(-1)!.closeTime, tickSize: 0.1 };
    const enabled = new FourTabAnalysisOrchestrator().analyze(context);
    const disabled = new FourTabAnalysisOrchestrator().analyze(context, {}, { ...DEFAULT_ANALYSIS_SOURCE_SETTINGS, volume: false });
    const otherSymbol = new FourTabAnalysisOrchestrator().analyze({ ...context, symbol: "ETHUSDT" });
    const otherTimeframe = new FourTabAnalysisOrchestrator().analyze({ ...context, timeframe: "4H" });
    expect(disabled.participationLiquidity).toMatchObject({ label: "DISABLED", reason: "Nguồn volume đã tắt", partial: false });
    expect(disabled.participationLiquidity.poc).toBeUndefined();
    expect(disabled.snapshotId).not.toBe(enabled.snapshotId);
    expect(otherSymbol.snapshotId).not.toBe(enabled.snapshotId);
    expect(otherTimeframe.snapshotId).not.toBe(enabled.snapshotId);
    expect(Object.keys(disabled.engineSnapshotIds)).toEqual(expect.arrayContaining(["PREVIOUS_DAY", "PREVIOUS_WEEK", "PREVIOUS_MONTH"]));
  });

  it("emits NO_TRADE instead of PRIMARY when the route has no target", () => {
    const closes = [100, 102, 104, 106, 104, 102, 100, 98, 102, 104, 106, 110, 108, 106, 104, 102, 106, 108, 110, 114, 112, 110, 108, 106, 110, 112, 114, 118, 116, 114, 112, 110, 114, 116, 118, 120, 119, 118, 119, 120, 130];
    const candles: Candle[] = closes.map((close, index) => ({ openTime: index * 100, closeTime: index * 100 + 99, open: close - 0.1, high: close, low: close - 0.4, close, volume: 20, closed: true }));
    const pivot = {
      p: 131, r1: 131, r2: 131, r3: 131, s1: 119, s2: 119, s3: 119,
      symbol: "BTCUSDT", referencePeriodId: "d1", effectivePeriodId: "d2",
      referenceStartTimeMs: 1, effectiveFromMs: 2, referenceHigh: 131,
      referenceLow: 119, referenceClose: 120, referenceMode: "provider-daily" as const,
      nonCanonical: false, sessionMode: "native" as const,
    };
    const result = new FourTabAnalysisOrchestrator().analyze({
      symbol: "BTCUSDT",
      timeframe: "1H",
      timeframeRole: "PRIMARY_THESIS",
      candles,
      asOfCloseTime: candles.at(-1)!.closeTime,
      tickSize: 0.1,
    }, { pivot }, { ...DEFAULT_ANALYSIS_SOURCE_SETTINGS, volume: false });

    expect(result.directionStructure.direction).toBe("BULLISH");
    expect(result.priceMap.checkpoint).toBeDefined();
    expect(result.priceMap.targetX).toBeUndefined();
    expect(result.decisionScenario.state).toBe("NO_TRADE");
    expect(result.decisionScenario.branches).toEqual([{ type: "NO_TRADE", direction: "NEUTRAL", reason: expect.any(String) }]);
  });

  it("keeps one entry route long enough to confirm breakout, retest, and reaction", () => {
    const closes = [100, 102, 104, 106, 104, 102, 100, 98, 102, 104, 106, 110, 108, 106, 104, 102, 106, 108, 110, 114, 112, 110, 108, 106, 110, 112, 114, 118, 116, 114, 112, 110, 114, 116, 118, 120, 119, 118, 119, 120];
    const candles: Candle[] = closes.map((close, index) => ({ openTime: index * 100, closeTime: index * 100 + 99, open: close - 0.1, high: close + 0.4, low: close - 0.4, close, volume: 20, closed: true }));
    const pivot = {
      p: 121, r1: 123, r2: 125, r3: 127, s1: 119, s2: 117, s3: 115,
      symbol: "BTCUSDT", referencePeriodId: "d1", effectivePeriodId: "d2",
      referenceStartTimeMs: 1, effectiveFromMs: 2, referenceHigh: 123,
      referenceLow: 115, referenceClose: 120, referenceMode: "provider-daily" as const,
      nonCanonical: false, sessionMode: "native" as const,
    };
    const orchestrator = new FourTabAnalysisOrchestrator();
    const analyze = (series: readonly Candle[]) => orchestrator.analyze({
      symbol: "BTCUSDT",
      timeframe: "1H",
      timeframeRole: "PRIMARY_THESIS",
      candles: series,
      asOfCloseTime: series.at(-1)!.closeTime,
      tickSize: 0.1,
    }, { pivot });
    const first = analyze(candles);
    expect(first.directionStructure.direction).toBe("BULLISH");
    const entry = first.priceMap.checkpoint;
    expect(entry).toBeDefined();
    expect(first.priceMap.targetX).toBeDefined();
    expect(first.priceMap.invalidation).toBeDefined();

    const add = (series: readonly Candle[], open: number, high: number, low: number, close: number): Candle[] => {
      const previous = series.at(-1)!;
      return [...series, { openTime: previous.openTime + 100, closeTime: previous.closeTime + 100, open, high, low, close, volume: 20, closed: true }];
    };
    const triggerHigh = entry!.zone.high;
    const formingCandles = add(candles, triggerHigh - 0.1, triggerHigh + 0.6, triggerHigh - 0.2, triggerHigh + 0.4);
    const forming = analyze(formingCandles);
    expect(forming.priceMap.checkpoint?.id).toBe(entry!.id);
    expect(forming.decisionScenario.state).toBe("FORMING");
    expect(Object.keys(forming.retainedEngineSnapshotIds ?? {})).not.toHaveLength(0);

    const coldAtSameCutoff = new FourTabAnalysisOrchestrator().analyze({
      symbol: "BTCUSDT",
      timeframe: "1H",
      timeframeRole: "PRIMARY_THESIS",
      candles: formingCandles,
      asOfCloseTime: formingCandles.at(-1)!.closeTime,
      tickSize: 0.1,
    }, { pivot });
    expect(coldAtSameCutoff.snapshotId).not.toBe(forming.snapshotId);

    const confirmedCandles = add(formingCandles, triggerHigh + 0.2, triggerHigh + 0.7, triggerHigh + 0.1, triggerHigh + 0.5);
    const confirmed = analyze(confirmedCandles);
    expect(confirmed.priceMap.checkpoint?.id).toBe(entry!.id);
    expect(confirmed.decisionScenario.state).toBe("CONFIRMED");

    const reactedCandles = add(confirmedCandles, triggerHigh + 0.1, triggerHigh + 0.6, entry!.zone.low, triggerHigh + 0.4);
    const reacted = analyze(reactedCandles);
    expect(reacted.priceMap.checkpoint?.id).toBe(entry!.id);
    expect(reacted.decisionScenario).toMatchObject({ state: "REACTION_CONFIRMED", retestTouchedAt: reactedCandles.at(-1)!.closeTime, reactionConfirmedAt: reactedCandles.at(-1)!.closeTime });
  });
});
