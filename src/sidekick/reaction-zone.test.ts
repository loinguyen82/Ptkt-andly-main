import { describe, expect, it } from "vitest";
import {
  detectReactionZoneIntent,
  formatReactionZoneFacts,
  selectReactionZone,
  type ReactionZoneIntent,
} from "./reaction-zone";
import type { SidekickReactionLevel } from "./types";

function level(overrides: Partial<SidekickReactionLevel> = {}): SidekickReactionLevel {
  return {
    id: "reaction-long-4h",
    timeframe: "4H",
    side: "LONG",
    price: 63_850.5,
    strengthScore: 76,
    touches: 5,
    confirmedReactions: 3,
    distancePercent: 0.42,
    sourceKind: "TRENDLINE",
    sourceObjectId: "trendline:4H:long",
    asOfCloseTime: 1_723_456_789_000,
    isProbability: false,
    ...overrides,
  };
}

describe("Sidekick reaction-zone intent", () => {
  it("prioritizes an explicit wick-reaction request even when the question also says entry", () => {
    expect(detectReactionZoneIntent("entry cho rút râu ở đâu")).toEqual({
      kind: "REACTION_ZONE",
      preference: "STRONGEST",
    });
  });

  it.each([
    "chọn cho tôi vùng chạm sẽ rút râu cao",
    "VÙNG NÀO có phản ứng mạnh nhất?",
    "Tìm đường giá chạm rồi bật lại",
    "wick rejection ở đâu",
  ])("recognizes a reaction-level request: %s", (question) => {
    expect(detectReactionZoneIntent(question)).toMatchObject({
      kind: "REACTION_ZONE",
      preference: "STRONGEST",
    });
  });

  it("detects explicit direction, timeframe and nearest preference", () => {
    expect(detectReactionZoneIntent("Mốc râu trên sát giá nhất khung 1H")).toEqual({
      kind: "REACTION_ZONE",
      preference: "NEAREST",
      requestedSide: "SHORT",
      requestedTimeframe: "1H",
    });
    expect(detectReactionZoneIntent("mốc hỗ trợ chạm rồi bật lên khung 4 giờ")).toMatchObject({
      requestedSide: "LONG",
      requestedTimeframe: "4H",
    });
  });

  it.each([
    "Entry tối ưu đang ở đâu?",
    "Tôi cần chờ điều gì tiếp theo?",
    "Mục tiêu gần nhất là gì?",
  ])("keeps non-reaction questions on their existing route: %s", (question) => {
    expect(detectReactionZoneIntent(question)).toBeNull();
  });
});

describe("Sidekick reaction-zone selection", () => {
  const strongestIntent: ReactionZoneIntent = { kind: "REACTION_ZONE", preference: "STRONGEST" };

  it("keeps the active scenario side but selects the strongest level across timeframes", () => {
    const levels = [
      level({ id: "long-4h", timeframe: "4H", strengthScore: 68, distancePercent: 0.1 }),
      level({ id: "long-1h", timeframe: "1H", strengthScore: 87, distancePercent: 0.8 }),
      level({ id: "short-4h", side: "SHORT", strengthScore: 99, price: 64_900 }),
    ];

    const selected = selectReactionZone(levels, strongestIntent, {
      preferredSide: "LONG",
      preferredTimeframe: "4H",
    });

    expect(selected?.level.id).toBe("long-1h");
    expect(selected?.sideBasis).toBe("ACTIVE_SCENARIO");
    expect(selected?.timeframeBasis).toBe("ACTIVE_TIMEFRAME_TIE_BREAK");
  });

  it("uses the active timeframe only as a deterministic tie-break", () => {
    const levels = [
      level({ id: "long-1h", timeframe: "1H", strengthScore: 80, distancePercent: 0.4 }),
      level({ id: "long-4h", timeframe: "4H", strengthScore: 80, distancePercent: 0.4 }),
    ];

    expect(selectReactionZone(levels, strongestIntent, { preferredSide: "LONG", preferredTimeframe: "4H" })?.level.id)
      .toBe("long-4h");
  });

  it("prefers distance when the user asks for the nearest reaction level", () => {
    const nearestIntent: ReactionZoneIntent = { kind: "REACTION_ZONE", preference: "NEAREST" };
    const levels = [
      level({ id: "strong-far", strengthScore: 94, distancePercent: 1.2 }),
      level({ id: "near", strengthScore: 70, distancePercent: 0.12 }),
    ];

    expect(selectReactionZone(levels, nearestIntent, { preferredSide: "LONG" })?.level.id).toBe("near");
  });

  it("honors explicit side and timeframe instead of the active route", () => {
    const intent: ReactionZoneIntent = {
      kind: "REACTION_ZONE",
      preference: "STRONGEST",
      requestedSide: "SHORT",
      requestedTimeframe: "1H",
    };
    const levels = [
      level({ id: "active-long", side: "LONG", timeframe: "4H", strengthScore: 99 }),
      level({ id: "requested-short", side: "SHORT", timeframe: "1H", price: 65_100, strengthScore: 65 }),
    ];

    const selected = selectReactionZone(levels, intent, { preferredSide: "LONG", preferredTimeframe: "4H" });
    expect(selected?.level.id).toBe("requested-short");
    expect(selected?.sideBasis).toBe("EXPLICIT_QUESTION");
    expect(selected?.timeframeBasis).toBe("EXPLICIT_QUESTION");
  });

  it("returns no selection when the requested reaction side is unavailable", () => {
    const intent: ReactionZoneIntent = {
      kind: "REACTION_ZONE",
      preference: "STRONGEST",
      requestedSide: "SHORT",
    };
    expect(selectReactionZone([level()], intent, { preferredSide: "LONG" })).toBeNull();
  });

  it("formats strength as quality rather than probability", () => {
    const facts = formatReactionZoneFacts(level(), 1);
    expect(facts).toContain("mốc 63,850.5");
    expect(facts).toContain("sức mạnh engine 76/100");
    expect(facts).toContain("không phải xác suất");
    expect(facts).toContain("5 lần chạm");
    expect(facts).toContain("3 phản ứng đã xác nhận");
  });
});
