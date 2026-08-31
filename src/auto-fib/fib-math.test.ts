import { describe, expect, it } from "vitest";
import { calculateFibLevels, reconstructAnchors, roundToTick } from "./fib-math";

describe("Auto Fib math", () => {
  it.each([
    [4489.89034, 4463.59068, 4476.74, 4484.26],
    [4499.72743, 4441.98074, 4470.85, 4487.37],
    [4543.08416, 4451.51248, 4497.30, 4523.49],
  ])("matches endpoint-zero retracement fixture", (start, end, half, retracement) => {
    const levels = calculateFibLevels({ startPrice: start, endPrice: end, orientation: "endpoint-zero", ratios: [0.5, 0.786], tickSize: 0.01 });
    expect(levels[0].displayPrice).toBeCloseTo(half, 2);
    expect(levels[1].displayPrice).toBeCloseTo(retracement, 2);
  });
  it("preserves full precision before display rounding", () => {
    expect(roundToTick(1.2349, 0.01)).toBe(1.23);
    expect(calculateFibLevels({ startPrice: 4400, endPrice: 4500, orientation: "movement-direction", ratios: [0.618], tickSize: 0.01 })[0].rawPrice).toBe(4461.8);
  });
  it("labels endpoint-zero anchors by their actual endpoint", () => {
    const levels = calculateFibLevels({ startPrice: 100, endPrice: 200, orientation: "endpoint-zero", ratios: [0, 0.618, 1], tickSize: 0.1 });
    expect(levels).toEqual([
      { ratio: 0, rawPrice: 200, displayPrice: 200, role: "end-anchor" },
      { ratio: 0.618, rawPrice: 138.2, displayPrice: 138.20000000000002, role: "retracement" },
      { ratio: 1, rawPrice: 100, displayPrice: 100, role: "start-anchor" },
    ]);
  });
  it("reconstructs anchors", () => expect(reconstructAnchors(0.5, 4470.854085, 1, 4441.98074).startPrice).toBeCloseTo(4499.72743, 5));
});
