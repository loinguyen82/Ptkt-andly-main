import { describe, expect, it } from "vitest";
import { SIDEKICK_MAX_REACTION_LEVELS, normalizeSidekickReactionLevels } from "./reaction-levels";

const level = (overrides: Record<string, unknown> = {}) => ({
  id: "reaction:4H:long",
  timeframe: "4H",
  side: "LONG",
  price: 90,
  strengthScore: 78,
  touches: 4,
  confirmedReactions: 3,
  distancePercent: 999,
  sourceKind: "TRENDLINE",
  sourceObjectId: "line:lower",
  asOfCloseTime: 1_000,
  isProbability: false,
  ...overrides,
});

describe("Sidekick reaction-level contract", () => {
  it("normalizes known fields and recomputes distance from the server-observed price", () => {
    expect(normalizeSidekickReactionLevels([{ ...level(), id: "  reaction:4H:long  ", ignored: "client-only" }], 100)).toEqual([{
      id: "reaction:4H:long",
      timeframe: "4H",
      side: "LONG",
      price: 90,
      strengthScore: 78,
      touches: 4,
      confirmedReactions: 3,
      distancePercent: 10,
      sourceKind: "TRENDLINE",
      sourceObjectId: "line:lower",
      asOfCloseTime: 1_000,
      isProbability: false,
    }]);
  });

  it("accepts an omitted collection as an empty backward-compatible bundle field", () => {
    expect(normalizeSidekickReactionLevels(undefined)).toEqual([]);
  });

  it.each([
    ["duplicate identity", [level(), level({ price: 80 })]],
    ["invalid score", [level({ strengthScore: 101 })]],
    ["non-finite price", [level({ price: Number.NaN })]],
    ["reaction count above touches", [level({ confirmedReactions: 5 })]],
    ["probability claim", [level({ isProbability: true })]],
    ["empty nested source ID", [level({ sourceObjectId: "  " })]],
    ["unknown timeframe", [level({ timeframe: "5H" })]],
    ["ASCII control in ID", [level({ id: "reaction:\n4H" })]],
    ["Unicode control in source ID", [level({ sourceObjectId: "line:\u202Ehidden" })]],
    ["line separator in ID", [level({ id: "reaction:\u20284H" })]],
    ["timestamp outside the JavaScript Date range", [level({ asOfCloseTime: 8_640_000_000_000_001 })]],
  ])("rejects %s", (_label, value) => {
    expect(normalizeSidekickReactionLevels(value)).toBeNull();
  });

  it("bounds the collection before normalizing entries", () => {
    const levels = Array.from({ length: SIDEKICK_MAX_REACTION_LEVELS + 1 }, (_, index) => level({ id: `reaction:${index}` }));
    expect(normalizeSidekickReactionLevels(levels)).toBeNull();
  });

  it("enforces the authoritative side of live price before recomputing distance", () => {
    expect(normalizeSidekickReactionLevels([level({ price: 101 })], 100)).toBeNull();
    expect(normalizeSidekickReactionLevels([level({ side: "SHORT", price: 99 })], 100)).toBeNull();
    expect(normalizeSidekickReactionLevels([level({ side: "SHORT", price: 101 })], 100)?.[0].distancePercent).toBe(1);
  });
});
