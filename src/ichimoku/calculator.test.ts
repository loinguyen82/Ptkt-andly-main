import { describe, expect, it } from "vitest";
import { calculateIchimoku, currentCloud, futureCloud } from "./calculator";
const candles = Array.from({ length: 110 }, (_, index) => ({ time: index, open: index, high: index + 10, low: index, close: index + 5, isClosed: true }));
describe("Ichimoku core", () => {
  it("calculates standard rolling lines", () => { const result = calculateIchimoku(candles); expect(result.tenkan[8]).toBe(9); expect(result.kijun[25]).toBe(17.5); expect(result.senkouB[51]).toBe(30.5); });
  it("separates current and future Kumo coordinates", () => { const result = calculateIchimoku(candles); expect(currentCloud(result, 77)?.a).toBe(result.senkouA[51]); expect(futureCloud(result, 77)?.a).toBe(result.senkouA[77]); });
  it("rejects invalid periods instead of producing corrupt series", () => {
    expect(() => calculateIchimoku(candles, { tenkanLength: 0, kijunLength: 26, displacement: 26, senkouBLength: 52 })).toThrow(/tenkanLength/);
    expect(() => calculateIchimoku(candles, { tenkanLength: 9, kijunLength: 26, displacement: -1, senkouBLength: 52 })).toThrow(/displacement/);
  });
});
