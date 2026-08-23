import { describe, expect, it } from "vitest";
import type { ConfluenceLevel, TargetZone } from "../types";
import { buildFuturePath } from "./path";

function level(id: string, source: ConfluenceLevel["source"], price: number, strength = 70): ConfluenceLevel {
  return {
    id,
    source,
    family: source === "ICHIMOKU" ? "ICHIMOKU" : "STRUCTURE",
    priceMin: price,
    priceMax: price,
    strength,
    timeframe: "1H",
    label: id,
  };
}

function target(confluences: ConfluenceLevel[] = []): TargetZone {
  return {
    id: "target-x",
    rank: "X",
    direction: "BULLISH",
    priceMin: 110,
    priceMax: 110,
    representativePrice: 110,
    distancePercentMin: 10,
    distancePercentMid: 10,
    distancePercentMax: 10,
    distanceAtr: 1,
    confluences,
    attractionScore: 50,
    resistanceScore: 50,
    reachabilityScore: 50,
    breakScore: 50,
  };
}

describe("future path obstacle density", () => {
  it("does not inflate density with duplicate levels from the same source", () => {
    const single = buildFuturePath(100, [target()], [level("kijun", "ICHIMOKU", 105)], 10, "BULLISH");
    const duplicated = buildFuturePath(100, [target()], [
      level("kijun", "ICHIMOKU", 105),
      level("tenkan", "ICHIMOKU", 105.2),
    ], 10, "BULLISH");

    expect(single).toHaveLength(1);
    expect(duplicated[0].obstacleDensity).toBe(single[0].obstacleDensity);
    expect(duplicated[0].obstacles).toHaveLength(2);
  });

  it("does not count the destination target members again as transit obstacles", () => {
    const endpoint = level("pivot-r1", "PIVOT", 110);
    const transit = level("kijun", "ICHIMOKU", 105);
    const path = buildFuturePath(100, [target([endpoint])], [endpoint, transit], 10, "BULLISH");

    expect(path).toHaveLength(1);
    expect(path[0].obstacles.map(item => item.id)).toEqual(["kijun"]);
    expect(path[0].obstacleDensity).toBe(10);
    expect(path[0].expectedSpeed).toBe("FAST");
  });
});
