import { describe, expect, it } from "vitest";
import { calculateDailyPivot } from "./calculator";
import { selectHybridDailyPivot, type PivotHybridTrainingSession, type PivotReactionCandle } from "./hybrid-selector";
import type { DailyBar } from "./types";

const DAY = 1_000;
const TICK_SIZE = 0.01;

function dailyBar(day: number): DailyBar {
  return {
    symbol: "BTCUSDT",
    venue: "BINANCE_USDM",
    assetClass: "crypto",
    resolution: "D",
    periodId: `d${day}`,
    startTimeMs: day * DAY,
    endTimeMs: (day + 1) * DAY,
    open: 104,
    high: 110,
    low: 100,
    close: 106,
    isComplete: true,
    sessionMode: "native",
    timezone: "UTC",
  };
}

function supportRejection(price: number, timeMs: number, isClosed = true): PivotReactionCandle {
  return {
    timeMs,
    open: price + 0.04,
    high: price + 0.08,
    low: price - 0.03,
    close: price + 0.05,
    isClosed,
  };
}

function neutralCandle(price: number, timeMs: number): PivotReactionCandle {
  return {
    timeMs,
    open: price,
    high: price + 0.03,
    low: price - 0.03,
    close: price + 0.01,
    isClosed: true,
  };
}

function trainingSession(
  effectiveDay: number,
  candles: readonly PivotReactionCandle[],
): PivotHybridTrainingSession {
  return {
    reference: dailyBar(effectiveDay - 1),
    effectivePeriodId: `d${effectiveDay}`,
    effectiveStartMs: effectiveDay * DAY,
    effectiveEndMs: (effectiveDay + 1) * DAY,
    candles,
  };
}

function supportPrices() {
  const reference = dailyBar(0);
  return {
    classic: calculateDailyPivot("classic", reference.open, reference.high, reference.low, reference.close),
    fibonacci: calculateDailyPivot("fibonacci", reference.open, reference.high, reference.low, reference.close),
    camarilla: calculateDailyPivot("camarilla", reference.open, reference.high, reference.low, reference.close),
    woodie: calculateDailyPivot("woodie", reference.open, reference.high, reference.low, reference.close),
  };
}

function sourceIds(result: ReturnType<typeof selectHybridDailyPivot>, level: "s1" | "s2" | "s3" | "s4") {
  return (result.provenanceByLevel[level] ?? []).map((source) => `${source.method}:${source.sourceLevel}`);
}

describe("hybrid Pivot physical-price selection", () => {
  it("mixes distinct rails while deduplicating formula-equivalent Classic S2 and Fibonacci S3", () => {
    const prices = supportPrices();
    expect(prices.classic.s2).toBeCloseTo(prices.fibonacci.s3!, 12);

    const sessions = [2, 3, 4].map((day) => trainingSession(day, [
      supportRejection(prices.classic.s1, day * DAY + 100),
      neutralCandle(108, day * DAY + 200),
      supportRejection(prices.camarilla.s2!, day * DAY + 300),
      neutralCandle(108, day * DAY + 400),
      supportRejection(prices.classic.s2!, day * DAY + 500),
    ]));
    const currentReference = dailyBar(5);

    const result = selectHybridDailyPivot(currentReference, sessions, TICK_SIZE, currentReference.endTimeMs!, {
      minimumTrainingSessions: 3,
      minimumTouchEpisodes: 2,
      touchToleranceTicks: 1,
      dedupeToleranceTicks: 1,
    });

    expect(result.sourceByLevel.s1).toBe("classic");
    expect(result.sourceLevelByLevel.s1).toBe("s1");
    expect(result.sourceByLevel.s2).toBe("camarilla");
    expect(result.sourceLevelByLevel.s2).toBe("s2");
    expect(result.levels.s1).toBeGreaterThan(result.levels.s2!);
    expect(result.levels.s2!).toBeGreaterThan(result.levels.s3!);

    expect(sourceIds(result, "s3")).toContain("classic:s2");
    expect(sourceIds(result, "s3")).toContain("fibonacci:s3");
    expect(result.provenanceByLevel.s3).toHaveLength(2);
    expect(result.statsByLevel.s3?.touchEpisodes).toBe(3);
    expect(result.sourceByLevel.p).toBe("classic");
  });

  it("clusters near-identical physical rails instead of displaying both", () => {
    const prices = supportPrices();
    expect(Math.abs(prices.camarilla.s1 - prices.fibonacci.s2!)).toBeLessThan(TICK_SIZE * 2);

    const sessions = [2, 3, 4].map((day) => trainingSession(day, [
      supportRejection(prices.camarilla.s1, day * DAY + 100),
      neutralCandle(108, day * DAY + 200),
      supportRejection(prices.fibonacci.s2!, day * DAY + 300),
    ]));
    const currentReference = dailyBar(5);
    const result = selectHybridDailyPivot(currentReference, sessions, TICK_SIZE, currentReference.endTimeMs!, {
      minimumTrainingSessions: 3,
      minimumTouchEpisodes: 2,
      touchToleranceTicks: 1,
      dedupeToleranceTicks: 2,
      minimumRailGapTicks: 2,
    });

    expect(sourceIds(result, "s1")).toContain("camarilla:s1");
    expect(sourceIds(result, "s1")).toContain("fibonacci:s2");
    expect(result.levels.s2).toBeUndefined();
  });

  it("ignores a future session even when it would otherwise dominate the score", () => {
    const prices = supportPrices();
    const past = [2, 3, 4].map((day) => trainingSession(day, [
      supportRejection(prices.classic.s1, day * DAY + 100),
    ]));
    const futureDay = 6;
    const futureCandles: PivotReactionCandle[] = [];
    for (let index = 0; index < 6; index += 1) {
      futureCandles.push(supportRejection(prices.woodie.s1, futureDay * DAY + 50 + index * 100));
      futureCandles.push(neutralCandle(108, futureDay * DAY + 100 + index * 100));
    }
    const currentReference = dailyBar(5);
    const result = selectHybridDailyPivot(
      currentReference,
      [...past, trainingSession(futureDay, futureCandles)],
      TICK_SIZE,
      currentReference.endTimeMs!,
      { minimumTrainingSessions: 3, minimumTouchEpisodes: 2, touchToleranceTicks: 1 },
    );

    expect(result.eligibleTrainingSessions).toBe(3);
    expect(result.sourceByLevel.s1).toBe("classic");
    expect(sourceIds(result, "s1")).not.toContain("woodie:s1");
  });

  it("falls back to the Classic bundle when there is not enough completed training history", () => {
    const currentReference = dailyBar(5);
    const classic = calculateDailyPivot("classic", currentReference.open, currentReference.high, currentReference.low, currentReference.close);
    const result = selectHybridDailyPivot(currentReference, [], TICK_SIZE, currentReference.endTimeMs!);

    expect(result.eligibleTrainingSessions).toBe(0);
    expect(result.levels).toMatchObject({
      p: classic.p,
      r1: classic.r1,
      r2: classic.r2,
      r3: classic.r3,
      s1: classic.s1,
      s2: classic.s2,
      s3: classic.s3,
    });
    expect(result.levels.r4).toBeUndefined();
    expect(result.levels.s4).toBeUndefined();
    expect(result.sourceByLevel.s1).toBe("classic");
    expect(result.sourceLevelByLevel.s1).toBe("s1");
    expect(result.provenanceByLevel.s1?.[0]).toMatchObject({ method: "classic", sourceLevel: "s1" });
    expect(result.statsByLevel.s1).toBeUndefined();
  });

  it("does not count open intraday candles as evidence", () => {
    const prices = supportPrices();
    const sessions = [2, 3, 4].map((day) => trainingSession(day, [
      supportRejection(prices.woodie.s1, day * DAY + 100, false),
      supportRejection(prices.classic.s1, day * DAY + 300, true),
    ]));
    const currentReference = dailyBar(5);
    const result = selectHybridDailyPivot(currentReference, sessions, TICK_SIZE, currentReference.endTimeMs!, {
      minimumTrainingSessions: 3,
      minimumTouchEpisodes: 2,
      touchToleranceTicks: 1,
    });

    expect(result.sourceByLevel.s1).toBe("classic");
    expect(result.statsByLevel.s1?.touchEpisodes).toBe(3);
    expect(sourceIds(result, "s1")).not.toContain("woodie:s1");
  });
});
