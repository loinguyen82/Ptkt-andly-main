// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { timeframes, type Timeframe } from "@/data/tradingData";
import type { TimeframeReactionLevel, TimeframeReactionLevels } from "@/features/analysis/timeframeReactionEngine";
import TimeframeSelector from "./TimeframeSelector";

function level(price: number, id: string): TimeframeReactionLevel {
  return {
    price,
    score: 80,
    touches: 3,
    confirmedReactions: 2,
    distancePercent: 1,
    sourceKind: "TRENDLINE",
    sourceObjectId: id,
    asOfCloseTime: 1_000,
  };
}

const metrics: Partial<Record<Timeframe, TimeframeReactionLevels>> = {
  "30M": {
    short: level(4_612.41, "short-30m"),
    long: level(4_391.52, "long-30m"),
  },
  "1D": {
    short: level(4_779.1, "short-1d"),
    long: level(4_020.27, "long-1d"),
  },
};

function dataTimeframes(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>("[data-timeframe]"))
    .map((element) => element.dataset.timeframe ?? "");
}

describe("TimeframeSelector data failures", () => {
  it("distinguishes a failed timeframe from a valid empty metric", () => {
    render(<TimeframeSelector selected="4H" onSelect={vi.fn()} failedTimeframes={["4H"]} />);
    expect(screen.getAllByRole("button", { name: "Khung thời gian 4H. Không tải được các mốc phản ứng." }).length).toBeGreaterThan(0);
    expect(screen.getByRole("status").textContent).toContain("4H");
    expect(screen.getAllByRole("button", { name: /Khung thời gian 1H\. Kháng cự phản ứng/ }).length).toBeGreaterThan(0);
  });
});

describe("TimeframeSelector responsive ordering", () => {
  it("keeps every mobile timeframe in canonical ascending order", () => {
    render(<TimeframeSelector selected="30M" onSelect={() => undefined} metrics={metrics} pricePrecision={2} />);

    expect(dataTimeframes(screen.getByTestId("timeframe-mobile-strip"))).toEqual([...timeframes]);
  });

  it("inserts a selected non-featured timeframe at its natural desktop position", () => {
    render(<TimeframeSelector selected="30M" onSelect={() => undefined} metrics={metrics} pricePrecision={2} />);

    expect(dataTimeframes(screen.getByTestId("timeframe-desktop-strip"))).toEqual([
      "15M",
      "30M",
      "1H",
      "4H",
      "1D",
    ]);
  });

  it("shows only the selected timeframe reaction prices in the mobile summary", () => {
    render(<TimeframeSelector selected="30M" onSelect={() => undefined} metrics={metrics} pricePrecision={2} />);

    const summary = within(screen.getByTestId("timeframe-mobile-metrics"));
    expect(summary.getByText("Kháng cự")).toBeTruthy();
    expect(summary.getByText("Hỗ trợ")).toBeTruthy();
    expect(summary.getByText("4,612.41")).toBeTruthy();
    expect(summary.getByText("4,391.52")).toBeTruthy();
    expect(summary.queryByText("4,779.1")).toBeNull();
  });

  it("describes reaction levels as resistance and support rather than entry signals", () => {
    render(<TimeframeSelector selected="30M" onSelect={() => undefined} metrics={metrics} pricePrecision={2} />);

    expect(screen.getAllByRole("button", {
      name: "Khung thời gian 30M. Kháng cự phản ứng 4,612.41. Hỗ trợ phản ứng 4,391.52.",
    }).length).toBeGreaterThan(0);
  });

  it("keeps mobile timeframe buttons interactive", () => {
    const onSelect = vi.fn();
    render(<TimeframeSelector selected="30M" onSelect={onSelect} metrics={metrics} />);

    const mobileStrip = screen.getByTestId("timeframe-mobile-strip");
    const fourHour = mobileStrip.querySelector<HTMLButtonElement>('[data-timeframe="4H"]');
    expect(fourHour).toBeTruthy();
    fireEvent.click(fourHour!);
    expect(onSelect).toHaveBeenCalledWith("4H");
  });
});
