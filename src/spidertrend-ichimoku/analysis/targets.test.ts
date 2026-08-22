import { describe, expect, it } from "vitest";
import type { ConfluenceLevel } from "../types";
import { buildTargetZones } from "./targets";

function level(id: string, min: number, max = min): ConfluenceLevel {
  return {
    id,
    source: "PIVOT",
    family: "STRUCTURE",
    priceMin: min,
    priceMax: max,
    strength: 10,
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

  it("validates price, volatility, and tick metadata", () => {
    expect(() => buildTargetZones({ currentPrice: 0, direction: "BULLISH", levels: [], atr: 1 })).toThrow(/currentPrice/);
    expect(() => buildTargetZones({ currentPrice: 100, direction: "BULLISH", levels: [], atr: -1 })).toThrow(/ATR/);
  });
});
