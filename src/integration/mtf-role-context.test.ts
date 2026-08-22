import { describe, expect, it } from "vitest";
import { buildMtfRoleContext, buildMtfStructureRoleContext, deriveDirection } from "@/integration/mtf-role-context";
import { VisualHysteresis } from "@/presentation/visual-hysteresis";
const bars = (start: number, end: number) => Array.from({ length: 20 }, (_, index) => ({ openTime: index, closeTime: index + 1, open: start, high: Math.max(start, end), low: Math.min(start, end), close: start + (end - start) * (index / 19), volume: 1, closed: true }));
const structure = (direction: "BULLISH" | "BEARISH") => ({ direction, pivots: [], events: [] });
describe("MTF roles and hysteresis", () => { it("marks primary versus HTF disagreement as counter trend", () => { const result = buildMtfRoleContext("BULLISH", bars(1, 2), bars(2, 1)); expect(result.lowerTiming).toBe("BULLISH"); expect(result.higherRegime).toBe("BEARISH"); expect(result.counterTrend).toBe(true); }); it("derives roles directly from protected structure snapshots", () => { const result = buildMtfStructureRoleContext("BULLISH", structure("BULLISH"), structure("BEARISH")); expect(result).toEqual({ lowerTiming: "BULLISH", higherRegime: "BEARISH", counterTrend: true }); }); it("keeps missing structure neutral", () => expect(buildMtfStructureRoleContext("BULLISH", null, undefined).higherRegime).toBe("NEUTRAL")); it("retains an annotation during hold bars", () => { const hysteresis = new VisualHysteresis(2, 10); expect(hysteresis.retain("x", 10, 50)).toBe(true); expect(hysteresis.retain("x", 11, 0)).toBe(true); }); });

it("excludes a forming MTF candle from role direction", () => {
  const closed = bars(1, 2);
  const forming = { ...closed.at(-1)!, openTime: 100, closeTime: 101, close: 0, low: 0, closed: false };
  expect(deriveDirection([...closed, forming])).toBe("BULLISH");
});
