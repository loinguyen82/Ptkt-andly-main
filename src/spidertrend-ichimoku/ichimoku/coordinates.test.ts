import { describe, expect, it } from "vitest";
import type { DisplacedSeries } from "../types";
import {
  compareAtLatestCommonCoordinate,
  crossedDown,
  crossedUp,
  latestCommonCoordinate,
  valueAtCoordinate,
} from "./coordinates";

function price(raw: number[]): DisplacedSeries {
  return { id: "PRICE", raw, plotOffset: 0, firstValidRawIndex: 0 };
}

function chikou(raw: number[], displacement = 2): DisplacedSeries {
  return { id: "CHIKOU", raw, plotOffset: -displacement, firstValidRawIndex: 0 };
}

describe("displaced Ichimoku coordinates", () => {
  it("compares current Chikou source against price at the lagged chart coordinate", () => {
    const closes = [100, 105, 104, 103, 110];
    const marketIndex = closes.length - 1;
    const lagging = chikou(closes, 2);
    const currentPrice = price(closes);
    const coordinate = latestCommonCoordinate(marketIndex, [lagging, currentPrice]);

    expect(coordinate).toBe(2);
    expect(valueAtCoordinate(lagging, coordinate, marketIndex)).toBe(closes[4]);
    expect(valueAtCoordinate(currentPrice, coordinate, marketIndex)).toBe(closes[2]);
    expect(compareAtLatestCommonCoordinate(lagging, currentPrice, marketIndex)).toBe(1);
    expect(crossedUp(lagging, currentPrice, marketIndex)).toBe(true);
  });

  it("detects a bearish Chikou price cross using the same historical coordinate", () => {
    const closes = [100, 95, 96, 97, 90];
    const marketIndex = closes.length - 1;
    const lagging = chikou(closes, 2);
    const currentPrice = price(closes);

    expect(crossedDown(lagging, currentPrice, marketIndex)).toBe(true);
    expect(crossedUp(lagging, currentPrice, marketIndex)).toBe(false);
  });

  it("never reads a raw value beyond the latest known market index", () => {
    const series: DisplacedSeries = {
      id: "LEADING",
      raw: [1, 2, 3, 4],
      plotOffset: 2,
      firstValidRawIndex: 0,
    };
    expect(valueAtCoordinate(series, 5, 2)).toBeUndefined();
  });
});
