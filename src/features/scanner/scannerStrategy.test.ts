import { describe, expect, it } from "vitest";
import type { StrategyScript } from "@/features/strategy/strategyScript";
import {
  evaluateScannerStrategy,
  scannerStrategyFacts,
  strategyAcceptsScannerSide,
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
  provenance: {
    candleCutoff: 1_800_000,
    snapshotIds: ["trendline:second", "trendline:first"],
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
      "scanner.timeframe": "1H",
      "market.symbol": "BTC/USDT",
      "boundary.candidate.state": undefined,
      "boundary.candidate.reason": undefined,
      "boundary.candidate.transition": undefined,
      "boundary.candidate.distanceBps": undefined,
      "boundary.candidate.touchedThisCandle": undefined,
      "boundary.candidate.touchCount": undefined,
      "boundary.candidate.breakStreak": undefined,
      "boundary.candidate.lastTouchedAt": undefined,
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

  it("adds lifecycle facts only when an immutable boundary source supplies exact-cutoff state", () => {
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
    const lifecycleScript: StrategyScript = {
      ...script,
      id: "scanner-boundary-rejection",
      conditions: [{
        id: "reaction",
        label: "Boundary rejected",
        fact: "boundary.candidate.state",
        operator: "EQ",
        value: "REJECTED",
        required: true,
      }],
    };

    expect(evaluateScannerStrategy(withBoundary, lifecycleScript)?.ready).toBe(true);
    expect(scannerStrategyFacts(withBoundary)["boundary.candidate.touchCount"]).toBe(2);
  });

  it("fails closed when boundary state and scanner provenance are from different cutoffs", () => {
    const staleBoundary: ScannerStrategyCandidate = {
      ...candidate,
      boundaryLifecycle: {
        boundaryId: "boundary-1",
        state: "TOUCHED",
        reason: "PRICE_TOUCHED",
        candleCloseTime: candidate.provenance!.candleCutoff - 60_000,
        transition: true,
        distanceToZoneBps: 0,
        touchedThisCandle: true,
        touchCount: 1,
        breakStreak: 0,
        lastTouchedAt: candidate.provenance!.candleCutoff - 60_000,
      },
    };

    expect(evaluateScannerStrategy(staleBoundary, script)).toBeNull();
  });

  it("fails closed when provenance is missing or entry side is incompatible", () => {
    expect(evaluateScannerStrategy({ ...candidate, provenance: undefined }, script)).toBeNull();
    expect(strategyAcceptsScannerSide(script, "SHORT")).toBe(false);
    expect(evaluateScannerStrategy({ ...candidate, type: "SHORT" }, script)).toBeNull();
  });
});
