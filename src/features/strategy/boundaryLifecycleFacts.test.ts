import { describe, expect, it } from "vitest";
import { boundaryLifecycleFacts } from "./boundaryLifecycleFacts";

describe("boundaryLifecycleFacts", () => {
  it("adds no keys when lifecycle is unavailable", () => {
    expect(boundaryLifecycleFacts("boundary.checkpoint", undefined)).toEqual({});
  });

  it("maps lifecycle state into stable scalar facts", () => {
    expect(boundaryLifecycleFacts("boundary.checkpoint", {
      state: "REJECTED",
      reason: "REJECTION_CONFIRMED",
      transition: true,
      distanceToZoneBps: 4,
      touchedThisCandle: true,
      touchCount: 2,
      breakStreak: 0,
      lastTouchedAt: 120_000,
    })).toMatchObject({
      "boundary.checkpoint.state": "REJECTED",
      "boundary.checkpoint.touchCount": 2,
      "boundary.checkpoint.lastTouchedAt": 120_000,
    });
  });
});
