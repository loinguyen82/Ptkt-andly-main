import { describe, expect, it } from "vitest";
import { buildTargetRoute } from "@/integration/target-graph-v2";
const cluster = (id: string, price: number) => ({ id, zone: { low: price, high: price }, members: [], independentSourceCount: 1, strengthScore: 0.5 });
describe("target route graph", () => { it("orders bullish checkpoint, targets, invalidation", () => { const route = buildTargetRoute([cluster("i", 90), cluster("c", 101), cluster("x", 105), cluster("y", 110), cluster("z", 115)], 100, "BULLISH", 2); expect(route.checkpoint?.id).toBe("c"); expect(route.targetX?.id).toBe("x"); expect(route.targetY?.id).toBe("y"); expect(route.targetZ?.id).toBe("z"); expect(route.invalidation?.id).toBe("i"); }); it("does not promote too-close level as target", () => { const route = buildTargetRoute([cluster("near", 100.5), cluster("x", 105), cluster("i", 95)], 100, "BULLISH", 2); expect(route.checkpoint?.id).toBe("near"); expect(route.targetX?.id).toBe("x"); }); });

it("skips wide zones whose boundaries overlap the checkpoint", () => {
  const wide = (id: string, low: number, high: number) => ({ id, zone: { low, high }, members: [], independentSourceCount: 1, strengthScore: 0.5 });
  const bullish = buildTargetRoute([
    wide("invalid-overlap", 98, 101.5),
    wide("invalid", 95, 99),
    wide("checkpoint", 100, 102),
    wide("target-overlap", 101.5, 104),
    wide("target", 105, 106),
    wide("target-two-overlap", 105.5, 108),
    wide("target-two", 109, 110),
  ], 100, "BULLISH", 1);
  expect(bullish.targetX?.id).toBe("target");
  expect(bullish.targetY?.id).toBe("target-two");
  expect(bullish.invalidation?.id).toBe("invalid");

  const bearish = buildTargetRoute([
    wide("target", 94, 95),
    wide("target-overlap", 96, 100.5),
    wide("checkpoint", 99, 101),
    wide("invalid", 102, 104),
  ], 101, "BEARISH", 1);
  expect(bearish.targetX?.id).toBe("target");
  expect(bearish.invalidation?.id).toBe("invalid");
});

it("rejects duplicate or non-finite route nodes", () => {
  expect(() => buildTargetRoute([cluster("same", 90), cluster("same", 110)], 100, "BULLISH", 1)).toThrow("cluster");
  expect(() => buildTargetRoute([cluster("x", Number.NaN)], 100, "BULLISH", 1)).toThrow("cluster");
});
