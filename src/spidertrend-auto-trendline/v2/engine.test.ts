import { describe, expect, it } from "vitest";
import { analyzeTrendlines } from "./engine";
import { detectGaps } from "./gaps";
import { evaluateLine } from "./interactions";
import { SPIDERTREND_CANONICAL_V2 } from "./profile";
import type { Candle, TrendlineEngineProfile } from "./types";

const candles: Candle[] = [
  { time: 0, open: 10, high: 11, low: 9, close: 10 },
  { time: 1, open: 15, high: 16, low: 15, close: 15.5 },
];

describe("Spidertrend v2 validation and gaps", () => {
  it("detects a gap against the ATR available before the gap bar", () => {
    const profile = { ...SPIDERTREND_CANONICAL_V2, gap: { ...SPIDERTREND_CANONICAL_V2.gap, atrFactor: 3 } };
    expect(detectGaps(candles, [1, 100], profile)).toEqual([{ index: 1, direction: "UP", size: 4, threshold: 3 }]);
  });

  it("detects BODY islands from selected O/C bounds instead of wick-only ranges", () => {
    const bodyCandles: Candle[] = [
      { time: 0, open: 10, high: 100, low: 1, close: 11 },
      { time: 1, open: 15, high: 100, low: 1, close: 16 },
    ];
    const profile = {
      ...SPIDERTREND_CANONICAL_V2,
      drawingInput: "BODY" as const,
    };

    expect(detectGaps(bodyCandles, [1, 100], profile)).toEqual([{ index: 1, direction: "UP", size: 4, threshold: 3 }]);
  });

  it("rejects malformed OHLC before running the engine", () => {
    const malformed = [{ time: 0, open: 10, high: 9, low: 8, close: 10 }];
    expect(() => analyzeTrendlines(malformed, { startIndex: 0, endIndex: 0, mode: "LOCKED", snapshotId: "x" }, SPIDERTREND_CANONICAL_V2)).toThrow("Invalid trendline candle");
  });

  it("rejects non-integral Truth boundaries and non-finite formula output", () => {
    expect(() => analyzeTrendlines(candles, { startIndex: 0.5, endIndex: 1, mode: "LOCKED", snapshotId: "x" }, SPIDERTREND_CANONICAL_V2)).toThrow("Invalid Truth window");
    const invalidFormula: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      formulas: [{ ...SPIDERTREND_CANONICAL_V2.formulas[0], expression: "1 / 0" }],
    };
    expect(() => analyzeTrendlines(candles, { startIndex: 0, endIndex: 1, mode: "LOCKED", snapshotId: "x" }, invalidFormula)).toThrow("finite");
  });

  it("validates duplicate enabled formula identities even with no geometries", () => {
    const duplicateProfile: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      formulas: [SPIDERTREND_CANONICAL_V2.formulas[0], { ...SPIDERTREND_CANONICAL_V2.formulas[0] }],
    };
    expect(() => analyzeTrendlines(candles, { startIndex: 0, endIndex: 1, mode: "LOCKED", snapshotId: "x" }, duplicateProfile)).toThrow("unique");
  });

  it("uses Body O/C values consistently for line touches and points", () => {
    const bodyCandles: Candle[] = [
      { time: 0, open: 10, close: 11, high: 20, low: 5 },
      { time: 1, open: 12, close: 13, high: 21, low: 6 },
      { time: 2, open: 14, close: 15, high: 22, low: 7 },
    ];
    const profile: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      drawingInput: "BODY",
      reaction: { ...SPIDERTREND_CANONICAL_V2.reaction, hlLength: 1 },
      touch: { comparator: "EXACT", epsilon: 0 },
    };
    const line = {
      id: "body-resistance",
      side: "RESISTANCE" as const,
      anchorA: { index: 0, time: 0, price: 11, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      anchorB: { index: 2, time: 2, price: 15, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      slopePerBar: 2,
      intercept: 11,
      sourcePairs: [[0, 2]] as Array<[number, number]>,
    };
    const flags = { highN: [true, true, true], lowN: [false, false, false], high2N: [false, false, false], low2N: [false, false, false] };

    const result = evaluateLine(
      bodyCandles,
      line,
      flags,
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "body" },
      profile,
    );

    expect(result.context.hits).toBe(3);
    expect(result.context.points).toBe(3);
  });

  it("counts decimal projected anchor prices as exact tick touches", () => {
    const decimalCandles: Candle[] = [
      { time: 0, open: 0.09, high: 0.1, low: 0.08, close: 0.09 },
      { time: 1, open: 0.19, high: 0.2, low: 0.18, close: 0.19 },
      { time: 2, open: 0.29, high: 0.3, low: 0.28, close: 0.29 },
    ];
    const profile: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      touch: { comparator: "EXACT", epsilon: 0 },
    };
    const line = {
      id: "decimal-resistance",
      side: "RESISTANCE" as const,
      anchorA: { index: 0, time: 0, price: 0.1, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      anchorB: { index: 2, time: 2, price: 0.3, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      slopePerBar: 0.1,
      intercept: 0.1,
      sourcePairs: [[0, 2]] as Array<[number, number]>,
    };

    const result = evaluateLine(
      decimalCandles,
      line,
      { highN: [true, true, true], lowN: [false, false, false], high2N: [false, false, false], low2N: [false, false, false] },
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "decimal-touch" },
      profile,
    );

    expect(result.context.hits).toBe(3);
    expect(result.context.points).toBe(3);
  });

  it("counts support reactions as low-touch bounces upward", () => {
    const supportCandles: Candle[] = [
      { time: 0, open: 8, high: 9, low: 8, close: 8.5 },
      { time: 1, open: 12, high: 20, low: 10, close: 15 },
      { time: 2, open: 18, high: 19, low: 17, close: 18 },
    ];
    const profile: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      drawingInput: "WICK",
      bounce: { adjacency: "BOTH_NEIGHBORS_NON_TOUCH" },
      peaks: { ...SPIDERTREND_CANONICAL_V2.peaks, atrFactor: 0 },
    };
    const line = {
      id: "support-bounce",
      side: "SUPPORT" as const,
      anchorA: { index: 0, time: 0, price: 10, side: "SUPPORT" as const, isPointN: true, isPoint2N: false },
      anchorB: { index: 2, time: 2, price: 10, side: "SUPPORT" as const, isPointN: true, isPoint2N: false },
      slopePerBar: 0,
      intercept: 10,
      sourcePairs: [[0, 2]] as Array<[number, number]>,
    };
    const result = evaluateLine(
      supportCandles,
      line,
      { highN: [false, false, false], lowN: [false, true, false], high2N: [false, false, false], low2N: [false, false, false] },
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "support-bounce" },
      profile,
    );

    expect(result.context.hits).toBe(1);
    expect(result.context.bounceUp).toBe(1);
    expect(result.context.bounceDown).toBe(0);
    expect(result.context.peaksUp).toBe(1);
    expect(result.context.peaksDown).toBe(0);
  });

  it("counts resistance reactions as high-touch bounces downward", () => {
    const resistanceCandles: Candle[] = [
      { time: 0, open: 21, high: 22, low: 20, close: 21 },
      { time: 1, open: 18, high: 20, low: 10, close: 12 },
      { time: 2, open: 9, high: 11, low: 8, close: 9 },
    ];
    const profile: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      drawingInput: "WICK",
      bounce: { adjacency: "BOTH_NEIGHBORS_NON_TOUCH" },
      peaks: { ...SPIDERTREND_CANONICAL_V2.peaks, atrFactor: 0 },
    };
    const line = {
      id: "resistance-bounce",
      side: "RESISTANCE" as const,
      anchorA: { index: 0, time: 0, price: 20, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      anchorB: { index: 2, time: 2, price: 20, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      slopePerBar: 0,
      intercept: 20,
      sourcePairs: [[0, 2]] as Array<[number, number]>,
    };
    const result = evaluateLine(
      resistanceCandles,
      line,
      { highN: [false, true, false], lowN: [false, false, false], high2N: [false, false, false], low2N: [false, false, false] },
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "resistance-bounce" },
      profile,
    );

    expect(result.context.hits).toBe(1);
    expect(result.context.bounceUp).toBe(0);
    expect(result.context.bounceDown).toBe(1);
    expect(result.context.peaksUp).toBe(0);
    expect(result.context.peaksDown).toBe(1);
  });

  it("does not score a touch as a bounce when the next candle closes through the line", () => {
    const profile: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      drawingInput: "WICK",
      bounce: { adjacency: "BOTH_NEIGHBORS_NON_TOUCH" },
      peaks: { ...SPIDERTREND_CANONICAL_V2.peaks, atrFactor: 0 },
    };
    const supportLine = {
      id: "support-failed-bounce",
      side: "SUPPORT" as const,
      anchorA: { index: 0, time: 0, price: 10, side: "SUPPORT" as const, isPointN: true, isPoint2N: false },
      anchorB: { index: 2, time: 2, price: 10, side: "SUPPORT" as const, isPointN: true, isPoint2N: false },
      slopePerBar: 0,
      intercept: 10,
      sourcePairs: [[0, 2]] as Array<[number, number]>,
    };
    const failedSupport = evaluateLine(
      [
        { time: 0, open: 12, high: 13, low: 11, close: 12 },
        { time: 1, open: 11, high: 12, low: 10, close: 10.5 },
        { time: 2, open: 9, high: 10, low: 8, close: 9 },
      ],
      supportLine,
      { highN: [false, false, false], lowN: [false, true, false], high2N: [false, false, false], low2N: [false, false, false] },
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "failed-support" },
      profile,
    );

    expect(failedSupport.context.hits).toBe(1);
    expect(failedSupport.context.bounceUp).toBe(0);
    expect(failedSupport.context.peaksUp).toBe(0);

    const resistanceLine = { ...supportLine, id: "resistance-failed-bounce", side: "RESISTANCE" as const,
      anchorA: { ...supportLine.anchorA, side: "RESISTANCE" as const },
      anchorB: { ...supportLine.anchorB, side: "RESISTANCE" as const },
    };
    const failedResistance = evaluateLine(
      [
        { time: 0, open: 8, high: 9, low: 7, close: 8 },
        { time: 1, open: 9, high: 10, low: 8, close: 9.5 },
        { time: 2, open: 11, high: 12, low: 10, close: 11 },
      ],
      resistanceLine,
      { highN: [false, true, false], lowN: [false, false, false], high2N: [false, false, false], low2N: [false, false, false] },
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "failed-resistance" },
      profile,
    );

    expect(failedResistance.context.hits).toBe(1);
    expect(failedResistance.context.bounceDown).toBe(0);
    expect(failedResistance.context.peaksDown).toBe(0);
  });

  it("uses selected Body bounds for range-cross violations", () => {
    const bodyCandles: Candle[] = [
      { time: 0, open: 10, close: 11, high: 100, low: 1 },
      { time: 1, open: 10, close: 11, high: 100, low: 1 },
    ];
    const profile: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      drawingInput: "BODY",
      violations: { rule: "BAR_RANGE_CROSS", equalityIsViolation: false },
    };
    const line = {
      id: "body-range",
      side: "RESISTANCE" as const,
      anchorA: { index: 0, time: 0, price: 12, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      anchorB: { index: 1, time: 1, price: 12, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      slopePerBar: 0,
      intercept: 12,
      sourcePairs: [[0, 1]] as Array<[number, number]>,
    };
    const result = evaluateLine(
      bodyCandles,
      line,
      { highN: [false, false], lowN: [false, false], high2N: [false, false], low2N: [false, false] },
      { startIndex: 0, endIndex: 1, mode: "LOCKED", snapshotId: "body-range" },
      profile,
    );

    expect(result.context.violations).toBe(0);
  });

  it("does not treat a zero selected midpoint as zero deviation", () => {
    const zeroMidCandles: Candle[] = [
      { time: 0, open: -1, high: 10, low: -10, close: 1 },
      { time: 1, open: -1, high: 10, low: -10, close: 1 },
    ];
    const line = {
      id: "zero-midpoint",
      side: "RESISTANCE" as const,
      anchorA: { index: 0, time: 0, price: 2, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      anchorB: { index: 1, time: 1, price: 2, side: "RESISTANCE" as const, isPointN: true, isPoint2N: false },
      slopePerBar: 0,
      intercept: 2,
      sourcePairs: [[0, 1]] as Array<[number, number]>,
    };
    const result = evaluateLine(
      zeroMidCandles,
      line,
      { highN: [false, false], lowN: [false, false], high2N: [false, false], low2N: [false, false] },
      { startIndex: 0, endIndex: 1, mode: "LOCKED", snapshotId: "zero-midpoint" },
      { ...SPIDERTREND_CANONICAL_V2, drawingInput: "BODY" },
    );

    expect(result.context.priceDev50).toBeGreaterThan(1);
  });
});
