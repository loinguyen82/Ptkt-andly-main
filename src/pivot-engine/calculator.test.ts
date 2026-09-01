import { describe, expect, it } from "vitest";
import {
  calculateCamarillaDailyPivot,
  calculateClassicDailyPivot,
  calculateDailyPivot,
  calculateDeMarkDailyPivot,
  calculateFibonacciDailyPivot,
  calculateWoodieDailyPivot,
} from "./calculator";

describe("pivot calculators", () => {
  it("keeps the existing Classic/Floor fixture unchanged", () => {
    const result = calculateClassicDailyPivot(110, 100, 106);
    expect(result.p).toBeCloseTo(105.33333333333333, 10);
    expect(result.r1).toBeCloseTo(110.66666666666666, 10);
    expect(result.r2).toBeCloseTo(115.33333333333333, 10);
    expect(result.r3).toBeCloseTo(120.66666666666666, 10);
    expect(result.s1).toBeCloseTo(100.66666666666666, 10);
    expect(result.s2).toBeCloseTo(95.33333333333333, 10);
    expect(result.s3).toBeCloseTo(90.66666666666666, 10);
  });

  it("calculates Fibonacci rails from 0.382/0.618/1.0 of the prior range", () => {
    const result = calculateFibonacciDailyPivot(110, 100, 106);
    const p = (110 + 100 + 106) / 3;
    const range = 110 - 100;
    expect(result.p).toBeCloseTo(p, 10);
    expect(result.r1).toBeCloseTo(p + range * 0.382, 10);
    expect(result.r2).toBeCloseTo(p + range * 0.618, 10);
    expect(result.r3).toBeCloseTo(p + range, 10);
    expect(result.s1).toBeCloseTo(p - range * 0.382, 10);
    expect(result.s2).toBeCloseTo(p - range * 0.618, 10);
    expect(result.s3).toBeCloseTo(p - range, 10);
  });

  it("calculates the close-weighted Woodie method from the completed reference bar", () => {
    const result = calculateWoodieDailyPivot(110, 100, 106);
    expect(result).toEqual({ p: 105.5, r1: 111, r2: 115.5, r3: 121, s1: 101, s2: 95.5, s3: 91 });
  });

  it("matches TrendSpider's documented High/Low anchored Camarilla rails", () => {
    const result = calculateCamarillaDailyPivot(110, 100, 106);
    expect(result.p).toBeCloseTo(105.33333333333333, 10);
    expect(result.r1).toBeCloseTo(110 + 10 / 12, 10);
    expect(result.r2).toBeCloseTo(110 + 10 / 6, 10);
    expect(result.r3).toBeCloseTo(112.5, 10);
    expect(result.r4).toBeCloseTo(115, 10);
    expect(result.s1).toBeCloseTo(100 - 10 / 12, 10);
    expect(result.s2).toBeCloseTo(100 - 10 / 6, 10);
    expect(result.s3).toBeCloseTo(97.5, 10);
    expect(result.s4).toBeCloseTo(95, 10);
  });

  it("calculates all three DeMark close-vs-open branches and no invented outer rails", () => {
    const up = calculateDeMarkDailyPivot(104, 110, 100, 106);
    expect(up).toEqual({ p: 106.5, r1: 113, s1: 103 });
    expect(up.r2).toBeUndefined();
    expect(up.s2).toBeUndefined();

    const down = calculateDeMarkDailyPivot(108, 110, 100, 106);
    expect(down).toEqual({ p: 104, r1: 108, s1: 98 });

    const flat = calculateDeMarkDailyPivot(106, 110, 100, 106);
    expect(flat).toEqual({ p: 105.5, r1: 111, s1: 101 });
  });

  it("dispatches each public method without changing its formula", () => {
    expect(calculateDailyPivot("classic", 104, 110, 100, 106)).toEqual(calculateClassicDailyPivot(110, 100, 106));
    expect(calculateDailyPivot("fibonacci", 104, 110, 100, 106)).toEqual(calculateFibonacciDailyPivot(110, 100, 106));
    expect(calculateDailyPivot("woodie", 104, 110, 100, 106)).toEqual(calculateWoodieDailyPivot(110, 100, 106));
    expect(calculateDailyPivot("camarilla", 104, 110, 100, 106)).toEqual(calculateCamarillaDailyPivot(110, 100, 106));
    expect(calculateDailyPivot("demark", 104, 110, 100, 106)).toEqual(calculateDeMarkDailyPivot(104, 110, 100, 106));
  });

  it("satisfies the existing Classic invariants for arbitrary valid input", () => {
    const { p, r1, r2, r3, s1, s2, s3 } = calculateClassicDailyPivot(4_120.5, 4_050.2, 4_088.9);
    const range = 4_120.5 - 4_050.2;
    expect(r1 - s1).toBeCloseTo(r2! - p, 10);
    expect(r2! - p).toBeCloseTo(p - s2!, 10);
    expect(p - s2!).toBeCloseTo(r3! - r1, 10);
    expect(r3! - r1).toBeCloseTo(s1 - s3!, 10);
    expect(r2! - s2!).toBeCloseTo(2 * range, 10);
    expect(r3! - s3!).toBeCloseTo(3 * range, 10);
  });

  it("handles zero range, negative prices and rejects invalid H/L/C", () => {
    const zero = calculateClassicDailyPivot(100, 100, 100);
    expect(zero).toMatchObject({ p: 100, r1: 100, r2: 100, r3: 100, s1: 100, s2: 100, s3: 100 });
    expect(calculateClassicDailyPivot(-10, -30, -20).p).toBeCloseTo(-20, 10);
    expect(() => calculateClassicDailyPivot(NaN, 100, 105)).toThrow("Pivot input contains a non-finite value");
    expect(() => calculateClassicDailyPivot(90, 100, 95)).toThrow("Pivot input high must be greater than or equal to low");
    expect(() => calculateDeMarkDailyPivot(NaN, 110, 100, 106)).toThrow("Pivot input contains a non-finite value");
  });

  it("does not round intermediate or output values", () => {
    const result = calculateClassicDailyPivot(1 / 3, 0, 1 / 7);
    expect(Number.isInteger(result.p * 1e15)).toBe(false);
  });
});
