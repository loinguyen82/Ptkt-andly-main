import { describe, expect, it } from "vitest";
import type { ConfluenceLevel } from "../types";
import { buildTargetZones } from "./targets";

function level(
  id: string,
  min: number,
  max = min,
  source: ConfluenceLevel["source"] = "PIVOT",
  family: ConfluenceLevel["family"] = "STRUCTURE",
  strength = 10,
): ConfluenceLevel {
  return {
    id,
    source,
    family,
    priceMin: min,
    priceMax: max,
    strength,
    timeframe: "1H",
    label: id,
  };
}

describe("target zones", () => {
  it("never promotes a zone overlapping the current price as a directional target", () => {
    const targets = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 2,
      levels: [level("overlap", 95, 101), level("ahead", 105)],
    });
    expect(targets.every(target => target.priceMin > 100)).toBe(true);
    expect(targets.flatMap(target => target.confluences).map(item => item.id)).not.toContain("overlap");
  });

  it("does not inflate target strength with duplicate levels from the same source", () => {
    const single = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 2,
      levels: [level("pivot-a", 105)],
    });
    const duplicated = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 2,
      levels: [level("pivot-a", 105), level("pivot-b", 105)],
    });

    expect(single).toHaveLength(1);
    expect(duplicated).toHaveLength(1);
    expect(duplicated[0].attractionScore).toBe(single[0].attractionScore);
    expect(duplicated[0].resistanceScore).toBe(single[0].resistanceScore);
  });

  it("does not inflate target strength with different sources from one evidence family", () => {
    const strongestGeometryOnly = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 2,
      levels: [level("pivot", 105, 105, "PIVOT", "GEOMETRY", 10)],
    });
    const correlatedGeometry = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 2,
      levels: [
        level("pivot", 105, 105, "PIVOT", "GEOMETRY", 10),
        level("trendline", 105, 105, "TRENDLINE", "GEOMETRY", 9),
        level("fib", 105, 105, "FIBONACCI", "GEOMETRY", 8),
      ],
    });

    expect(correlatedGeometry).toHaveLength(1);
    expect(correlatedGeometry[0].attractionScore).toBe(strongestGeometryOnly[0].attractionScore);
    expect(correlatedGeometry[0].resistanceScore).toBe(strongestGeometryOnly[0].resistanceScore);
    expect(correlatedGeometry[0].confluences).toHaveLength(3);
  });

  it("does not create a checkpoint from two correlated levels of one source", () => {
    const correlated = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 10,
      levels: [level("pivot-a", 100.04), level("pivot-b", 100.04)],
    });
    const independent = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 10,
      levels: [
        level("pivot", 100.04),
        level("kijun", 100.04, 100.04, "ICHIMOKU", "ICHIMOKU"),
      ],
    });

    expect(correlated).toEqual([]);
    expect(independent).toHaveLength(1);
    expect(independent[0].rank).toBe("CHECKPOINT");
  });

  it("requires family diversity for a proximity-only checkpoint", () => {
    const sameFamily = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 10,
      levels: [
        level("pivot", 100.04, 100.04, "PIVOT", "GEOMETRY"),
        level("trendline", 100.04, 100.04, "TRENDLINE", "GEOMETRY"),
      ],
    });
    const differentFamilies = buildTargetZones({
      currentPrice: 100,
      direction: "BULLISH",
      atr: 10,
      levels: [
        level("pivot", 100.04, 100.04, "PIVOT", "GEOMETRY"),
        level("kijun", 100.04, 100.04, "ICHIMOKU", "ICHIMOKU"),
      ],
    });

    expect(sameFamily).toEqual([]);
    expect(differentFamilies).toHaveLength(1);
    expect(differentFamilies[0].rank).toBe("CHECKPOINT");
  });

  it("validates price, volatility, and tick metadata", () => {
    expect(() => buildTargetZones({ currentPrice: 0, direction: "BULLISH", levels: [], atr: 1 })).toThrow(/currentPrice/);
    expect(() => buildTargetZones({ currentPrice: 100, direction: "BULLISH", levels: [], atr: -1 })).toThrow(/ATR/);
  });
});
