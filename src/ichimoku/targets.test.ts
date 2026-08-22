import { describe, expect, it } from "vitest";
import type { TargetZone } from "./types";
import { buildPath } from "./targets";

function target(id: string, price: number): TargetZone {
  return {
    id,
    priceMin: price,
    priceMax: price,
    representativePrice: price,
    distancePercent: 0,
    confluences: [],
  };
}

describe("legacy target path", () => {
  it("builds contiguous segments and exposes their obstacle labels", () => {
    const path = buildPath(100, [target("Y", 120), target("X", 110)], [{
      id: "pivot",
      source: "Pivot",
      family: "STRUCTURE",
      priceMin: 104,
      priceMax: 104,
      strength: 1,
      timeframe: "1H",
    }]);

    expect(path.map(segment => [segment.fromPrice, segment.toPrice])).toEqual([[100, 110], [110, 120]]);
    expect(path[0]?.obstacles).toEqual(["Pivot 1H"]);
  });
});
