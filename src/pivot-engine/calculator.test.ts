import { describe, expect, it } from "vitest";
import { calculateClassicDailyPivot } from "./calculator";

describe("calculateClassicDailyPivot", () => {
  it("matches the spec fixture", () => {
    const result = calculateClassicDailyPivot(110, 100, 106);

    expect(result.p).toBeCloseTo(105.33333333333333, 10);
    expect(result.r1).toBeCloseTo(110.66666666666666, 10);
    expect(result.r2).toBeCloseTo(115.33333333333333, 10);
    expect(result.r3).toBeCloseTo(120.66666666666666, 10);
    expect(result.s1).toBeCloseTo(100.66666666666666, 10);
    expect(result.s2).toBeCloseTo(95.33333333333333, 10);
    expect(result.s3).toBeCloseTo(90.66666666666666, 10);
  });

  it("satisfies the invariants for arbitrary valid input", () => {
    const { p, r1, r2, r3, s1, s2, s3 } = calculateClassicDailyPivot(4_120.5, 4_050.2, 4_088.9);
    const range = 4_120.5 - 4_050.2;

    expect(r1 - s1).toBeCloseTo(r2 - p, 10);
    expect(r2 - p).toBeCloseTo(p - s2, 10);
    expect(p - s2).toBeCloseTo(r3 - r1, 10);
    expect(r3 - r1).toBeCloseTo(s1 - s3, 10);

    expect(r2 - s2).toBeCloseTo(2 * range, 10);
    expect(r3 - s3).toBeCloseTo(3 * range, 10);

    // Original H/L/C must be recoverable from the output.
    expect(2 * p - s1).toBeCloseTo(4_120.5, 10);
    expect(2 * p - r1).toBeCloseTo(4_050.2, 10);
    expect(r1 + s1 - p).toBeCloseTo(4_088.9, 10);
  });

  it("handles a zero range", () => {
    const result = calculateClassicDailyPivot(100, 100, 100);

    expect(result.p).toBe(100);
    expect(result.r1).toBe(100);
    expect(result.r2).toBe(100);
    expect(result.r3).toBe(100);
    expect(result.s1).toBe(100);
    expect(result.s2).toBe(100);
    expect(result.s3).toBe(100);
  });

  it("supports negative prices when the provider supports them", () => {
    const result = calculateClassicDailyPivot(-10, -30, -20);

    expect(result.p).toBeCloseTo(-20, 10);
    expect(result.r1).toBeCloseTo(-10, 10);
    expect(result.s1).toBeCloseTo(-30, 10);
  });

  it("rejects non-finite input", () => {
    expect(() => calculateClassicDailyPivot(NaN, 100, 105)).toThrow(
      "Pivot input contains a non-finite value",
    );
    expect(() => calculateClassicDailyPivot(110, 100, Infinity)).toThrow(
      "Pivot input contains a non-finite value",
    );
  });

  it("rejects high < low", () => {
    expect(() => calculateClassicDailyPivot(90, 100, 95)).toThrow(
      "Pivot input high must be greater than or equal to low",
    );
  });

  it("does not round intermediate or output values", () => {
    const result = calculateClassicDailyPivot(1 / 3, 0, 1 / 7);
    expect(Number.isInteger(result.p * 1e15)).toBe(false);
  });
});
