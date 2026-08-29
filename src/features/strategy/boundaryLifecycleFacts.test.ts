import { describe, expect, it } from "vitest";
import { evaluateCondition } from "./ruleEngine";
import { boundaryLifecycleFacts } from "./boundaryLifecycleFacts";

describe("boundaryLifecycleFacts", () => {
  it("feeds lifecycle state and metrics into the shared rule engine", () => {
    const facts = boundaryLifecycleFacts("boundary.checkpoint", {
      state: "REJECTED",
      reason: "REJECTION_CONFIRMED",
      transition: true,
      distanceToZoneBps: 8.5,
      touchedThisCandle: true,
      touchCount: 3,
      breakStreak: 0,
      lastTouchedAt: 120_000,
    });

    expect(evaluateCondition({
      id: "state",
      label: "Checkpoint rejected",
      fact: "boundary.checkpoint.state",
      operator: "EQ",
      value: "REJECTED",
    }, facts).state).toBe("PASS");

    expect(evaluateCondition({
      id: "distance",
      label: "Checkpoint nearby",
      fact: "boundary.checkpoint.distanceBps",
      operator: "LTE",
      value: 10,
    }, facts).state).toBe("PASS");

    expect(evaluateCondition({
      id: "touches",
      label: "Checkpoint has reactions",
      fact: "boundary.checkpoint.touchCount",
      operator: "GTE",
      value: 2,
    }, facts).state).toBe("PASS");
  });

  it("keeps unavailable lifecycle data UNKNOWN instead of inventing a state", () => {
    const facts = boundaryLifecycleFacts("boundary.checkpoint", undefined);
    expect(evaluateCondition({
      id: "state",
      label: "Checkpoint touched",
      fact: "boundary.checkpoint.state",
      operator: "EQ",
      value: "TOUCHED",
    }, facts).state).toBe("UNKNOWN");
  });
});
