import { describe, expect, it } from "vitest";
import type { StrategyScript } from "@/features/strategy/strategyScript";
import {
  SCANNER_MAX_CANDLES_AGO,
  evaluateMultiTimeframeScannerStrategy,
  evaluateScannerStrategy,
  scannerStrategyFacts,
  scannerStrategyFactsForCandidates,
  scannerStrategyTimeframes,
  strategyAcceptsScannerSide,
  validateScannerStrategyScript,
  type ScannerStrategyCandidate,
} from "./scannerStrategy";

const script: StrategyScript = {
  version: 1,
  id: "scanner-quality",
  name: "Scanner quality",
  mode: "ALL",
  entrySide: "LONG",
  timeframePolicy: "PRIMARY",
  conditions: [
    {
      id: "score",
      label: "Score >= 70",
      fact: "scanner.score",
      operator: "GTE",
      value: 70,
      required: true,
    },
    {
      id: "reactions",
      label: "Confirmed reactions >= 2",
      fact: "scanner.confirmedReactions",
      operator: "GTE",
      value: 2,
      required: true,
    },
  ],
};

const candidate: ScannerStrategyCandidate = {
  symbol: "BTC/USDT",
  timeframe: "1H",
  score: 82,
  type: "LONG",
  price: 65_000,
  distancePercent: 0.2,
  touches: 4,
  confirmedReactions: 2,
  rsi: 62.5,
  macd: 120,
  volumeRatio: 1.4,
  provenance: {
    candleCutoff: 1_800_000,
    snapshotIds: ["trendline:second", "trendline:first"],
  },
};

const mtfScript: StrategyScript = {
  version: 1,
  id: "scanner-mtf",
  name: "Scanner MTF",
  mode: "ALL",
  entrySide: "LONG",
  timeframePolicy: "MULTI_TIMEFRAME",
  conditions: [
    {
      id: "score-1h",
      label: "1H score >= 70",
      fact: "scanner.score",
      timeframe: "1H",
      operator: "GTE",
      value: 70,
      required: true,
    },
    {
      id: "score-4h",
      label: "4H score >= 65",
      fact: "scanner.score",
      timeframe: "4H",
      operator: "GTE",
      value: 65,
      required: true,
    },
  ],
};

const fourHourCandidate: ScannerStrategyCandidate = {
  ...candidate,
  timeframe: "4H",
  score: 74,
  price: 64_700,
  distancePercent: 0.6,
  rsi: 58,
  macd: 80,
  volumeRatio: 1.1,
  provenance: {
    candleCutoff: 1_790_000,
    snapshotIds: ["trendline:4h"],
  },
};

describe("scanner Strategy Script adapter", () => {
  it("maps scanner output into stable Strategy Facts", () => {
    expect(scannerStrategyFacts(candidate)).toEqual({
      "scanner.score": 82,
      "scanner.type": "LONG",
      "scanner.price": 65_000,
      "scanner.distancePercent": 0.2,
      "scanner.touches": 4,
      "scanner.confirmedReactions": 2,
      "scanner.rsi": 62.5,
      "scanner.macd": 120,
      "scanner.volumeRatio": 1.4,
      "scanner.timeframe": "1H",
      "market.symbol": "BTC/USDT",
    });
  });

  it("stamps deterministic cutoff and snapshot provenance into the shared evaluator", () => {
    const first = evaluateScannerStrategy(candidate, script);
    const second = evaluateScannerStrategy({
      ...candidate,
      provenance: {
        candleCutoff: candidate.provenance!.candleCutoff,
        snapshotIds: [...candidate.provenance!.snapshotIds].reverse(),
      },
    }, script);

    expect(first?.ready).toBe(true);
    expect(first?.context).toEqual({
      symbol: "BTC/USDT",
      timeframe: "1H",
      candleCutoff: 1_800_000,
      snapshotIds: ["trendline:first", "trendline:second"],
    });
    expect(first?.scriptHash).toBeTruthy();
    expect(first?.factsHash).toBeTruthy();
    expect(first?.evaluationId).toBe(second?.evaluationId);
  });

  it("fails closed when provenance is missing or entry side is incompatible", () => {
    expect(evaluateScannerStrategy({ ...candidate, provenance: undefined }, script)).toBeNull();
    expect(strategyAcceptsScannerSide(script, "SHORT")).toBe(false);
    expect(evaluateScannerStrategy({ ...candidate, type: "SHORT" }, script)).toBeNull();
  });

  it("builds isolated facts per timeframe and evaluates one symbol across 1H + 4H", () => {
    const facts = scannerStrategyFactsForCandidates([candidate, fourHourCandidate]);
    expect(facts["1H:scanner.score"]).toBe(82);
    expect(facts["4H:scanner.score"]).toBe(74);
    expect(facts["1H:scanner.rsi"]).toBe(62.5);
    expect(facts["4H:scanner.volumeRatio"]).toBe(1.1);
    expect(scannerStrategyTimeframes(mtfScript)).toEqual(["1H", "4H"]);
    expect(validateScannerStrategyScript(mtfScript)).toEqual([]);

    const result = evaluateMultiTimeframeScannerStrategy([candidate, fourHourCandidate], mtfScript);
    expect(result?.evaluation.ready).toBe(true);
    expect(result?.evaluation.context.timeframe).toBe("1H+4H");
    expect(result?.evaluation.context.candleCutoff).toBe(1_800_000);
    expect(result?.evaluation.context.snapshotIds).toEqual(["trendline:4h", "trendline:first", "trendline:second"]);
    expect(result?.representative.timeframe).toBe("1H");
  });

  it("accepts RSI, MACD and volume ratio in Scanner scripts", () => {
    const indicatorScript: StrategyScript = {
      version: 1,
      id: "indicator-confirmation",
      name: "Indicator confirmation",
      mode: "ALL",
      entrySide: "BOTH",
      timeframePolicy: "PRIMARY",
      conditions: [
        { id: "rsi", label: "RSI >= 55", fact: "scanner.rsi", operator: "GTE", value: 55 },
        { id: "macd", label: "MACD > 0", fact: "scanner.macd", operator: "GT", value: 0 },
        { id: "volume", label: "Volume >= baseline", fact: "scanner.volumeRatio", operator: "GTE", value: 1 },
      ],
    };
    expect(validateScannerStrategyScript(indicatorScript)).toEqual([]);
    expect(evaluateScannerStrategy(candidate, indicatorScript)?.ready).toBe(true);
  });

  it("evaluates supported indicator conditions at exact prior candle offsets", () => {
    const temporal: StrategyScript = {
      version: 1,
      id: "scanner-rsi-sequence",
      name: "Scanner RSI sequence",
      mode: "ALL",
      entrySide: "BOTH",
      timeframePolicy: "PRIMARY",
      conditions: [
        { id: "past-rsi", label: "RSI < 50 two candles ago", fact: "scanner.rsi", operator: "LT", value: 50, candlesAgo: 2, required: true },
        { id: "now-rsi", label: "RSI >= 55 now", fact: "scanner.rsi", operator: "GTE", value: 55, required: true },
      ],
    };
    const withHistory: ScannerStrategyCandidate = {
      ...candidate,
      factHistory: [
        { timeframe: "1H", candleCutoff: 1_600_000, facts: { "scanner.rsi": 45 }, snapshotIds: ["indicator-old"] },
        { timeframe: "1H", candleCutoff: 1_700_000, facts: { "scanner.rsi": 51 } },
      ],
    };

    expect(validateScannerStrategyScript(temporal)).toEqual([]);
    const evaluation = evaluateScannerStrategy(withHistory, temporal);
    expect(evaluation?.ready).toBe(true);
    expect(evaluation?.items.map((item) => item.actual)).toEqual([45, 62.5]);
    expect(evaluation?.context.snapshotIds).toContain("indicator-old");
  });

  it("keeps missing scanner offset history UNKNOWN instead of substituting the current indicator", () => {
    const temporal: StrategyScript = {
      version: 1,
      id: "scanner-missing-history",
      name: "Scanner missing history",
      mode: "ALL",
      entrySide: "BOTH",
      timeframePolicy: "PRIMARY",
      conditions: [{
        id: "past-rsi",
        label: "RSI < 50 two candles ago",
        fact: "scanner.rsi",
        operator: "LT",
        value: 50,
        candlesAgo: 2,
        required: true,
      }],
    };
    const evaluation = evaluateScannerStrategy({
      ...candidate,
      factHistory: [{ timeframe: "1H", candleCutoff: 1_700_000, facts: { "scanner.rsi": 45 } }],
    }, temporal);

    expect(evaluation?.items[0].state).toBe("UNKNOWN");
    expect(evaluation?.ready).toBe(false);
  });

  it("limits offsets to cheap indicator facts and a bounded Scanner history depth", () => {
    const unsupported: StrategyScript = {
      ...script,
      conditions: [{ ...script.conditions[0], candlesAgo: 1 }],
    };
    const tooDeep: StrategyScript = {
      version: 1,
      id: "too-deep",
      name: "Too deep",
      mode: "ALL",
      entrySide: "BOTH",
      timeframePolicy: "PRIMARY",
      conditions: [{
        id: "rsi",
        label: "Old RSI",
        fact: "scanner.rsi",
        operator: "LT",
        value: 50,
        candlesAgo: SCANNER_MAX_CANDLES_AGO + 1,
      }],
    };

    expect(validateScannerStrategyScript(unsupported)).toContain("SCANNER_OFFSET_UNSUPPORTED_FACT:score");
    expect(validateScannerStrategyScript(tooDeep)).toContain("SCANNER_OFFSET_TOO_DEEP:rsi");
  });

  it("accepts exact-cutoff immutable lifecycle facts and scopes them per timeframe", () => {
    const withBoundary: ScannerStrategyCandidate = {
      ...candidate,
      boundaryLifecycle: {
        boundaryId: "four-tab:BTCUSDT:1H:checkpoint:cluster-1",
        state: "REJECTED",
        previousState: "TOUCHED",
        reason: "REJECTION_CONFIRMED",
        candleCloseTime: candidate.provenance!.candleCutoff,
        transition: true,
        distanceToZoneBps: 7,
        touchedThisCandle: true,
        touchCount: 2,
        breakStreak: 0,
        lastTouchedAt: candidate.provenance!.candleCutoff,
      },
    };
    const boundaryScript: StrategyScript = {
      version: 1,
      id: "boundary-reaction",
      name: "Boundary reaction",
      mode: "ALL",
      entrySide: "LONG",
      timeframePolicy: "PRIMARY",
      conditions: [{
        id: "reaction",
        label: "Boundary rejected",
        fact: "boundary.candidate.state",
        operator: "EQ",
        value: "REJECTED",
        required: true,
      }],
    };

    expect(validateScannerStrategyScript(boundaryScript)).toEqual([]);
    expect(evaluateScannerStrategy(withBoundary, boundaryScript)?.ready).toBe(true);
    expect(scannerStrategyFactsForCandidates([withBoundary])["1H:boundary.candidate.touchCount"]).toBe(2);
    expect(evaluateScannerStrategy({
      ...withBoundary,
      boundaryLifecycle: { ...withBoundary.boundaryLifecycle!, candleCloseTime: 1_700_000 },
    }, boundaryScript)).toBeNull();
  });

  it("requires timeframe scope for boundary lifecycle facts in MTF scripts", () => {
    const invalid: StrategyScript = {
      ...mtfScript,
      conditions: [
        ...mtfScript.conditions,
        {
          id: "boundary",
          label: "Boundary rejected",
          fact: "boundary.candidate.state",
          operator: "EQ",
          value: "REJECTED",
        },
      ],
    };
    expect(validateScannerStrategyScript(invalid)).toContain("SCANNER_TIMEFRAME_REQUIRED:boundary");
  });

  it("rejects MTF scripts that omit scopes, exceed three frames, or disagree on side", () => {
    const missingScope: StrategyScript = {
      ...mtfScript,
      conditions: [{ ...mtfScript.conditions[0], timeframe: undefined }],
    };
    expect(validateScannerStrategyScript(missingScope)).toContain("SCANNER_TIMEFRAME_REQUIRED:score-1h");
    expect(validateScannerStrategyScript(missingScope)).toContain("SCANNER_MULTI_TIMEFRAME_REQUIRES_TWO_FRAMES");

    const fourFrames: StrategyScript = {
      ...mtfScript,
      conditions: [
        ...mtfScript.conditions,
        { ...mtfScript.conditions[0], id: "score-15m", timeframe: "15M" },
        { ...mtfScript.conditions[0], id: "score-1d", timeframe: "1D" },
      ],
    };
    expect(validateScannerStrategyScript(fourFrames)).toContain("SCANNER_MULTI_TIMEFRAME_MAX_THREE_FRAMES");

    expect(evaluateMultiTimeframeScannerStrategy([
      candidate,
      { ...fourHourCandidate, type: "SHORT" },
    ], mtfScript)).toBeNull();
  });
});