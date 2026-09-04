// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TimeframeReactionLevel } from "@/features/analysis/timeframeReactionEngine";
import TimeframeSelector from "./TimeframeSelector";

function reactionLevel(price: number, sourceObjectId: string): TimeframeReactionLevel {
  return {
    price,
    score: 70,
    touches: 3,
    confirmedReactions: 2,
    distancePercent: 1.25,
    sourceKind: "TRENDLINE",
    sourceObjectId,
    asOfCloseTime: 1,
  };
}

describe("TimeframeSelector reaction summaries", () => {
  it("distinguishes a failed timeframe from a valid empty metric", () => {
    render(<TimeframeSelector selected="4H" onSelect={vi.fn()} failedTimeframes={["4H"]} />);
    expect(screen.getByRole("button", { name: "Khung thời gian 4H. Không tải được các mốc phản ứng." })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("4H");
    expect(screen.getByRole("button", { name: /Khung thời gian 1H\. Mốc Short/ })).toBeTruthy();
  });

  it("keeps selected timeframe Short and Long prices in the timeframe control", () => {
    render(
      <TimeframeSelector
        selected="4H"
        onSelect={vi.fn()}
        metrics={{
          "4H": {
            short: reactionLevel(82_048.9, "short-4h"),
            long: reactionLevel(76_693.4, "long-4h"),
          },
        }}
      />,
    );

    expect(screen.getByRole("button", {
      name: "Khung thời gian 4H. Mốc Short 82,048.9. Mốc Long 76,693.4.",
    })).toBeTruthy();
  });
});
