// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VisibleFourTabAnalysisPanel from "./VisibleFourTabAnalysisPanel";

let intersectionCallback: IntersectionObserverCallback | undefined;
const disconnect = vi.fn();
const observe = vi.fn();

class TestIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "200px 0px";
  readonly thresholds = [0];
  constructor(callback: IntersectionObserverCallback) {
    intersectionCallback = callback;
  }
  disconnect = disconnect;
  observe = observe;
  takeRecords = () => [];
  unobserve = vi.fn();
}

vi.mock("./FourTabAnalysisPanel", () => ({
  default: () => <div data-testid="four-tab-panel">loaded</div>,
}));

function props() {
  return {
    activeTab: "trend" as const,
    onTabChange: vi.fn(),
    snapshot: null,
    timeframe: "4H",
  };
}

beforeEach(() => {
  intersectionCallback = undefined;
  disconnect.mockReset();
  observe.mockReset();
  vi.stubGlobal("IntersectionObserver", TestIntersectionObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("VisibleFourTabAnalysisPanel", () => {
  it("does not mount the analysis chunk until its host becomes visible", async () => {
    render(<VisibleFourTabAnalysisPanel {...props()} />);

    expect(screen.queryByTestId("four-tab-panel")).toBeNull();
    expect(observe).toHaveBeenCalledOnce();
    expect(intersectionCallback).toBeTypeOf("function");

    await act(async () => {
      intersectionCallback?.([
        { isIntersecting: false } as IntersectionObserverEntry,
      ], {} as IntersectionObserver);
    });
    expect(screen.queryByTestId("four-tab-panel")).toBeNull();
    expect(disconnect).not.toHaveBeenCalled();

    await act(async () => {
      intersectionCallback?.([
        { isIntersecting: true } as IntersectionObserverEntry,
      ], {} as IntersectionObserver);
    });

    expect(await screen.findByTestId("four-tab-panel")).toBeTruthy();
    expect(disconnect).toHaveBeenCalled();
  });

  it("fails open when IntersectionObserver is unavailable", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);

    render(<VisibleFourTabAnalysisPanel {...props()} />);

    expect(await screen.findByTestId("four-tab-panel")).toBeTruthy();
    expect(observe).not.toHaveBeenCalled();
  });
});
