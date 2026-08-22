import { describe, it, expect } from "vitest";
import { calculateClassicDailyPivot } from "@/pivot-engine";
import { FourTabAnalysisOrchestrator } from "@/integration/orchestrator-v2";
import type { Candle } from "@/core/types";

describe("Engine Integration", () => {
  const mockCandles: Candle[] = Array.from({ length: 100 }, (_, i) => ({
    openTime: 1000000 + i * 60000,
    open: 100 + Math.sin(i / 10) * 5,
    high: 105 + Math.sin(i / 10) * 5,
    low: 95 + Math.sin(i / 10) * 5,
    close: 100 + Math.sin(i / 10) * 5,
    volume: 1000,
    closeTime: 1000000 + i * 60000 + 59999,
    closed: true,
  }));

  it("Pivot Engine: calculateClassicDailyPivot works standalone", () => {
    const result = calculateClassicDailyPivot(110, 90, 100);
    expect(result.p).toBeCloseTo(100);
    expect(result.r1).toBeGreaterThan(result.p);
    expect(result.s1).toBeLessThan(result.p);
    expect(Number.isFinite(result.r1)).toBe(true);
    expect(Number.isFinite(result.s1)).toBe(true);
  });

  it("Orchestrator V2: FourTabAnalysisOrchestrator integrates all engines", () => {
    const orchestrator = new FourTabAnalysisOrchestrator(256);
    const context = {
      symbol: "BTCUSDT",
      timeframe: "1h",
      timeframeRole: "PRIMARY_THESIS" as const,
      candles: mockCandles,
      asOfCloseTime: mockCandles[mockCandles.length - 1]!.closeTime,
      tickSize: 0.01,
    };
    const snapshot = orchestrator.analyze(context);

    // Verify snapshot structure
    expect(snapshot.snapshotId).toBeDefined();
    expect(snapshot.symbol).toBe("BTCUSDT");
    expect(snapshot.primaryTimeframe).toBe("1h");

    // Verify engine snapshot IDs are present (proves engines were called)
    expect(snapshot.engineSnapshotIds).toBeDefined();
    expect(Object.keys(snapshot.engineSnapshotIds).length).toBeGreaterThan(0);

    // Check critical engines are included
    const engineIds = Object.keys(snapshot.engineSnapshotIds);
    expect(engineIds).toContain("STRUCTURE_HIERARCHY");
    expect(engineIds).toContain("HORIZONTAL_ZONES");
    expect(engineIds).toContain("VOLATILITY_REGIME");
    expect(engineIds).toContain("LIQUIDITY_POOLS");

    // Verify all major sections exist
    expect(snapshot.directionStructure).toBeDefined();
    expect(snapshot.priceMap).toBeDefined();
    expect(snapshot.participationLiquidity).toBeDefined();
    expect(snapshot.decisionScenario).toBeDefined();

    // Verify direction is one of valid values
    expect(["BULLISH", "BEARISH", "NEUTRAL"]).toContain(snapshot.directionStructure.direction);

    // Verify decision scenario has branches
    expect(Array.isArray(snapshot.decisionScenario.branches)).toBe(true);
    expect(snapshot.decisionScenario.branches.length).toBeGreaterThan(0);
  });

  it("All timeframes work: 1M, 5M, 15m, 1h, 4h, 1d, 1W", () => {
    const timeframes = ["1M", "5M", "15m", "1h", "4h", "1d", "1W"];
    const orchestrator = new FourTabAnalysisOrchestrator(256);

    timeframes.forEach(timeframe => {
      const context = {
        symbol: "BTCUSDT",
        timeframe,
        timeframeRole: "PRIMARY_THESIS" as const,
        candles: mockCandles,
        asOfCloseTime: mockCandles[mockCandles.length - 1]!.closeTime,
        tickSize: 0.01,
      };
      const snapshot = orchestrator.analyze(context);
      expect(snapshot.primaryTimeframe).toBe(timeframe);
      expect(snapshot.snapshotId).toBeDefined();
    });
  });

  it("Protected engines (Fib, Pivot, Trendline, Ichimoku) are optional but integrated when provided", () => {
    const orchestrator = new FourTabAnalysisOrchestrator(256);
    const context = {
      symbol: "BTCUSDT",
      timeframe: "1h",
      timeframeRole: "PRIMARY_THESIS" as const,
      candles: mockCandles,
      asOfCloseTime: mockCandles[mockCandles.length - 1]!.closeTime,
      tickSize: 0.01,
    };

    // Without protected engines
    const snapshotWithout = orchestrator.analyze(context);
    expect(snapshotWithout.engineSnapshotIds.AUTO_FIB).toBeUndefined();
    expect(snapshotWithout.engineSnapshotIds.PIVOT).toBeUndefined();
    expect(snapshotWithout.engineSnapshotIds.AUTO_TRENDLINE).toBeUndefined();
    expect(snapshotWithout.engineSnapshotIds.ICHIMOKU).toBeUndefined();

    // With protected engines (null means disabled by source settings)
    const snapshotWith = orchestrator.analyze(context, {
      fib: null,
      pivot: null,
      trendline: null,
      ichimoku: null,
    });
    // Should still work even with null protected sources
    expect(snapshotWith.snapshotId).toBeDefined();
  });
});

