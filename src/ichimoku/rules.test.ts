import { describe, expect, it } from "vitest";
import { calculateIchimoku } from "./calculator";
import { displacedSeries, crossedUp } from "./coordinates";
import { evaluateRules } from "./rules";
const candles = Array.from({ length: 110 }, (_, index) => ({ time: index, open: index, high: index + 10, low: index, close: index + 5, isClosed: true }));
describe("Ichimoku rules", () => { it("returns warmup UNDEFINED cross state", () => { const result = calculateIchimoku(candles); const rules = evaluateRules(candles.slice(0, 10), calculateIchimoku(candles.slice(0, 10))); expect(rules[0].state).toBe("UNDEFINED"); }); it("uses coordinate offsets", () => { const result = calculateIchimoku(candles); expect(crossedUp(displacedSeries(result).tenkan, displacedSeries(result).kijun, 2)).toBe("UNDEFINED"); }); });
