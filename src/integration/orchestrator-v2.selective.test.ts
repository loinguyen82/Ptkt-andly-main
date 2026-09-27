import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS } from "@/contracts/analysis-source-settings";
import { FourTabAnalysisOrchestrator } from "./orchestrator-v2";

const closes = [
  100, 102, 104, 106, 104, 102, 100, 98, 102, 104, 106, 110, 108, 106,
  104, 102, 106, 108, 110, 114, 112, 110, 108, 106, 110, 112, 114, 118,
  116, 114, 112, 110, 114, 116, 118, 120, 119, 118, 119, 120,
];

const candles: Candle[] = closes.map((close, index) => ({
  openTime: index * 100,
  closeTime: index * 100 + 99,
  open: close - 0.1,
  high: close + 0.4,
  low: close - 0.4,
  close,
  volume: 20,
  closed: true,
}));

const pivot = {
  p: 121,
  r1: 123,
  r2: 125,
  r3: 127,
  s1: 119,
  s2: 117,
  s3: 115,
  symbol: "BTCUSDT",
  referencePeriodId: "d1",
  effectivePeriodId: "d2",
  referenceStartTimeMs: 1,
  effectiveFromMs: 2,
  referenceHigh: 123,
  referenceLow: 115,
  referenceClose: 120,
  referenceMode: "provider-daily" as const,
  nonCanonical: false,
  sessionMode: "native" as const,
};

const context = {
  symbol: "BTCUSDT",
  timeframe: "1H",
  timeframeRole: "PRIMARY_THESIS" as const,
  candles,
  asOfCloseTime: candles.at(-1)!.closeTime,
  tickSize: 0.1,
};

const coverage = {
  availableTimeframes: ["15m", "1H", "4H"],
  missingTimeframes: [],
  sourceCutoffs: {
    "15m": context.asOfCloseTime,
    "1H": context.asOfCloseTime,
    "4H": context.asOfCloseTime,
  },
  mtfContext: {
    lowerTiming: "AVAILABLE" as const,
    higherRegime: "AVAILABLE" as const,
    counterTrend: false,
  },
  label: "ĐẦY ĐỦ" as const,
};

const settings = {
  ...DEFAULT_ANALYSIS_SOURCE_SETTINGS,
  fib: false,
  trendline: false,
  ichimoku: false,
  volume: false,
  pivot: true,
};

describe("FourTab Selective V3 integration", () => {
  it("preserves legacy behavior and omits selective diagnostics by default", () => {
    const snapshot = new FourTabAnalysisOrchestrator().analyze(context, { pivot }, settings, coverage);
    expect(snapshot.decisionScenario.selectiveDecision).toBeUndefined();
    expect(snapshot.decisionScenario.branches?.some((branch) => branch.type === "PRIMARY")).toBe(true);
  });

  it("fails closed when Selective V3 has no derivatives/calibration evidence", () => {
    const snapshot = new FourTabAnalysisOrchestrator().analyze(
      context,
      { pivot },
      settings,
      coverage,
      {
        config: {
          mode: "SELECTIVE_V3",
          requireReactionConfirmed: false,
          minimumIndependentSources: 1,
          minimumRewardRisk: 0.1,
        },
      },
    );

    expect(snapshot.decisionScenario.state).toBe("NO_TRADE");
    expect(snapshot.decisionScenario.branches).toEqual([
      expect.objectContaining({ type: "NO_TRADE", direction: "NEUTRAL" }),
    ]);
    expect(snapshot.decisionScenario.selectiveDecision).toMatchObject({
      status: "ABSTAIN",
      requiredEvidencePassed: false,
      calibrationPassed: false,
      policyVersion: "SELECTIVE_V3",
    });
  });

  it("uses the derivatives engine as Selective V3 confirmation when raw Binance history is supplied", () => {
    const snapshot = new FourTabAnalysisOrchestrator().analyze(
      context,
      {
        pivot,
        derivatives: {
          openInterest: [
            { apiSymbol: "BTCUSDT", sumOpenInterest: 100, sumOpenInterestValue: 10_000, timestamp: candles.at(-2)!.closeTime },
            { apiSymbol: "BTCUSDT", sumOpenInterest: 110, sumOpenInterestValue: 11_000, timestamp: candles.at(-1)!.closeTime },
          ],
          taker: [
            { apiSymbol: "BTCUSDT", buySellRatio: 1.5, buyVolume: 150, sellVolume: 100, timestamp: candles.at(-1)!.closeTime },
          ],
          funding: [
            { apiSymbol: "BTCUSDT", fundingRate: 0.0001, fundingTime: candles.at(-1)!.closeTime },
          ],
          globalLongShort: [
            { apiSymbol: "BTCUSDT", longAccount: 0.55, shortAccount: 0.45, longShortRatio: 1.22, timestamp: candles.at(-1)!.closeTime },
          ],
          topTraderPosition: [
            { apiSymbol: "BTCUSDT", longAccount: 0.6, shortAccount: 0.4, longShortRatio: 1.5, timestamp: candles.at(-1)!.closeTime },
          ],
          premium: {
            apiSymbol: "BTCUSDT",
            markPrice: 120,
            indexPrice: 119.9,
            lastFundingRate: 0.0001,
            nextFundingTime: context.asOfCloseTime + 10_000,
            timestamp: context.asOfCloseTime,
          },
        },
      },
      settings,
      coverage,
      {
        config: {
          mode: "SELECTIVE_V3",
          requireReactionConfirmed: false,
          minimumIndependentSources: 1,
          minimumRewardRisk: 0.1,
          minimumProbabilityLowerBound: 0.7,
        },
        input: {
          calibration: { allowed: true, pWinLowerBound: 0.8 },
        },
      },
    );

    expect(snapshot.engineSnapshotIds.DERIVATIVES_CONTEXT).toBeTruthy();
    expect(snapshot.decisionScenario.selectiveDecision?.status).toBe("ACCEPT");
  });

  it("can accept when all explicit Selective V3 requirements are supplied", () => {
    const orchestrator = new FourTabAnalysisOrchestrator();
    const legacy = orchestrator.analyze(context, { pivot }, settings, coverage);
    expect(legacy.priceMap.checkpoint).toBeDefined();
    expect(legacy.priceMap.targetX).toBeDefined();
    expect(legacy.priceMap.invalidation).toBeDefined();

    const snapshot = orchestrator.analyze(
      context,
      { pivot },
      settings,
      coverage,
      {
        config: {
          mode: "SELECTIVE_V3",
          requireReactionConfirmed: false,
          minimumIndependentSources: 1,
          minimumRewardRisk: 0.1,
          minimumProbabilityLowerBound: 0.7,
        },
        input: {
          derivatives: { coveragePassed: true, alignment: "ALIGNED" },
          calibration: { allowed: true, pWinLowerBound: 0.8 },
        },
      },
    );

    expect(snapshot.decisionScenario.selectiveDecision?.status).toBe("ACCEPT");
    expect(snapshot.decisionScenario.state).not.toBe("NO_TRADE");
  });
});
