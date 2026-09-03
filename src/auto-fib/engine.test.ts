import { describe, expect, it } from "vitest";
import { nextOppositeStructuralPoint, priceDeviation } from "./completion/policies";
import { autoFibEngine } from "./engine";
import type { Candle, CompletionPolicy, EvaluateAutoFibRequest } from "./types";

const ranges = [
  [9, 10], [5, 9], [8, 10], [9, 15], [7, 11], [4, 9],
  [6, 10], [8, 16], [7, 10], [3, 8], [6, 9], [8, 15], [7, 10],
] as const;
const candles: Candle[] = ranges.map(([low, high], time) => ({
  time,
  open: (low + high) / 2,
  high,
  low,
  close: (low + high) / 2,
  isClosed: true,
}));

const request: EvaluateAutoFibRequest = {
  instrument: { symbol: "BTCUSDT", tickSize: 0.1, displayDecimals: 1 },
  timeframe: "1H",
  candles,
  profile: { analysisType: "enhanced", profileVersion: "test-v1" },
  structuralProfile: { method: "distance-separated-extremes", candleDistance: 1, equalExtremePolicy: "keep-latest" },
  input: "wick",
  inputDetectionMode: "source-native",
  orientation: "movement-direction",
  completionPolicy: nextOppositeStructuralPoint,
  currentBarPolicy: "closed-bars-only",
  ratios: [0, 0.5, 1],
};

describe("Auto Fib engine state contract", () => {
  it("excludes candle rows whose closure provenance is missing", () => {
    const baseline = autoFibEngine.evaluate(request).snapshot;
    const withUnknownFinality = autoFibEngine.evaluate({
      ...request,
      candles: [...candles, {
        time: candles.length,
        open: 100,
        high: 1_000,
        low: 1,
        close: 999,
        isClosed: undefined,
      }],
    }).snapshot;

    expect(withUnknownFinality?.snapshotId).toBe(baseline?.snapshotId);
  });

  it("advances cutoff provenance when a new closed candle does not change the Fib anchors", () => {
    const first = autoFibEngine.evaluate(request).snapshot;
    expect(first).not.toBeNull();
    const appendedCandles = [...candles, {
      time: candles.length,
      open: 8,
      high: 10,
      low: 6,
      close: 8,
      isClosed: true,
    }];
    const advanced = autoFibEngine.evaluate({ ...request, candles: appendedCandles }, first).snapshot;

    expect(advanced?.snapshotId).toBe(first?.snapshotId);
    expect(advanced?.anchorVersion).toBe(first?.anchorVersion);
    expect(advanced?.start).toEqual(first?.start);
    expect(advanced?.end).toEqual(first?.end);
    expect(advanced?.sourceBarCutoffIndex).toBe(appendedCandles.length - 1);
    expect(advanced?.sourceBarCutoffIndex).toBeGreaterThan(first!.sourceBarCutoffIndex);
    expect(advanced?.calculatedAt).toBe(appendedCandles.at(-1)?.time);
  });

  it("keeps anchorVersion stable but recalculates when orientation changes", () => {
    const first = autoFibEngine.evaluate(request).snapshot;
    expect(first).not.toBeNull();
    const second = autoFibEngine.evaluate({ ...request, orientation: "endpoint-zero" }, first).snapshot;
    expect(second?.anchorVersion).toBe(first?.anchorVersion);
    expect(second?.snapshotId).not.toBe(first?.snapshotId);
    expect(second?.levels).not.toEqual(first?.levels);
  });

  it("does not return stale levels when the ratio set changes", () => {
    const first = autoFibEngine.evaluate(request).snapshot;
    const second = autoFibEngine.evaluate({ ...request, ratios: [0, 0.618, 1] }, first).snapshot;
    expect(second?.anchorVersion).toBe(first?.anchorVersion);
    expect(second?.levels.map((level) => level.ratio)).toEqual([0, 0.618, 1]);
  });

  it("reformats display levels when instrument tick size changes", () => {
    const first = autoFibEngine.evaluate(request).snapshot;
    const second = autoFibEngine.evaluate({ ...request, instrument: { ...request.instrument, tickSize: 0.7 } }, first).snapshot;
    expect(second?.snapshotId).not.toBe(first?.snapshotId);
    expect(second?.levels.map((level) => level.displayPrice)).not.toEqual(first?.levels.map((level) => level.displayPrice));
  });

  it("uses wick structure in shared interval mode while retaining body anchors", () => {
    const result = autoFibEngine.evaluate({ ...request, input: "body", inputDetectionMode: "shared-interval-source-normalization" });
    expect(result.debug.rawCandidates.length).toBeGreaterThan(0);
    expect(result.debug.rawCandidates.every((point) => point.source === "wick")).toBe(true);
    expect(result.snapshot?.input).toBe("body");
  });

  it("uses the deviation policy's terminal extension extreme as the Fib endpoint", () => {
    const extendedCandles = [
      ...candles.slice(0, 12),
      { time: 12, open: 11, high: 12, low: 10, close: 11, isClosed: true },
      { time: 13, open: 12, high: 17, low: 12, close: 16, isClosed: true },
      { time: 14, open: 14, high: 15, low: 7, close: 10, isClosed: true },
    ];

    const result = autoFibEngine.evaluate({
      ...request,
      candles: extendedCandles,
      completionPolicy: priceDeviation(0.5),
    });

    expect(result.debug.selectedMove?.interval).toMatchObject({
      structuralEndIndex: 13,
      rangeEndIndex: 13,
      completedAtIndex: 14,
    });
    expect(result.snapshot?.end).toMatchObject({ index: 13, time: 13, price: 17, confirmedAtIndex: 14 });
  });

  it("changes snapshot identity when an anchor price is revised at the same index", () => {
    const first = autoFibEngine.evaluate(request).snapshot;
    const startIndex = first?.start.index;
    const startKind = first?.start.kind;
    const revisedCandles = candles.map((entry, index) => {
      if (index !== startIndex) return entry;
      return startKind === "low"
        ? { ...entry, low: entry.low - 1 }
        : { ...entry, high: entry.high + 1 };
    });
    const revised = autoFibEngine.evaluate({ ...request, candles: revisedCandles }, first).snapshot;

    expect(revised?.start.index).toBe(first?.start.index);
    expect(revised?.end.index).toBe(first?.end.index);
    expect(revised?.start.price).not.toBe(first?.start.price);
    expect(revised?.snapshotId).not.toBe(first?.snapshotId);
  });

  it("changes snapshot identity when anchor times change at the same indexes", () => {
    const first = autoFibEngine.evaluate(request).snapshot;
    const shifted = autoFibEngine.evaluate({
      ...request,
      candles: candles.map((entry) => ({ ...entry, time: entry.time + 1_000 })),
    }, first).snapshot;

    expect(shifted?.start.index).toBe(first?.start.index);
    expect(shifted?.end.index).toBe(first?.end.index);
    expect(shifted?.start.time).not.toBe(first?.start.time);
    expect(shifted?.snapshotId).not.toBe(first?.snapshotId);
  });

  it("changes snapshot identity when completion state changes under the same policy id", () => {
    const completionCandles = [
      ...candles,
      { time: 13, open: 9.5, high: 11, low: 8, close: 9.5, isClosed: true },
      { time: 14, open: 10.5, high: 12, low: 9, close: 10.5, isClosed: true },
    ];
    const policy = (delay: number): CompletionPolicy => ({
      id: "fixed-completion-test",
      evaluate({ candidateInterval }) {
        return {
          completed: true,
          confirmedAtIndex: candidateInterval.structuralEndIndex + delay,
          terminalExtremeIndex: candidateInterval.structuralEndIndex,
          reason: "test completion",
          metrics: { delay },
        };
      },
    });
    const first = autoFibEngine.evaluate({ ...request, candles: completionCandles, completionPolicy: policy(1) }).snapshot;
    const delayed = autoFibEngine.evaluate({ ...request, candles: completionCandles, completionPolicy: policy(2) }, first).snapshot;

    expect(delayed?.start.index).toBe(first?.start.index);
    expect(delayed?.end.index).toBe(first?.end.index);
    expect(delayed?.end.confirmedAtIndex).not.toBe(first?.end.confirmedAtIndex);
    expect(delayed?.snapshotId).not.toBe(first?.snapshotId);
  });

  it("keeps a structurally valid swing that is shorter than the old 2x distance gate", () => {
    const shortSwingCandles: Candle[] = [
      { time: 0, open: 9.5, high: 10, low: 9, close: 9.5, isClosed: true },
      { time: 1, open: 8.5, high: 9, low: 8, close: 8.5, isClosed: true },
      { time: 2, open: 6, high: 8, low: 4, close: 6, isClosed: true },
      { time: 3, open: 8.5, high: 10, low: 7, close: 8.5, isClosed: true },
      { time: 4, open: 9.5, high: 11, low: 8, close: 9.5, isClosed: true },
      { time: 5, open: 12.5, high: 16, low: 9, close: 12.5, isClosed: true },
      { time: 6, open: 10, high: 12, low: 8, close: 10, isClosed: true },
      { time: 7, open: 9, high: 11, low: 7, close: 9, isClosed: true },
      { time: 8, open: 8, high: 10, low: 6, close: 8, isClosed: true },
    ];
    const result = autoFibEngine.evaluate({
      ...request,
      candles: shortSwingCandles,
      structuralProfile: { method: "distance-separated-extremes", candleDistance: 2, equalExtremePolicy: "keep-latest" },
    });

    expect(result.debug.selectedMove?.start.index).toBe(2);
    expect(result.debug.selectedMove?.end.index).toBe(5);
    expect(result.debug.selectedMove!.end.index - result.debug.selectedMove!.start.index).toBe(3);
    expect(result.snapshot).not.toBeNull();
  });

  it("rejects invalid market metadata before calculating", () => {
    expect(() => autoFibEngine.evaluate({ ...request, instrument: { ...request.instrument, tickSize: 0 } })).toThrow("tickSize");
  });
});
