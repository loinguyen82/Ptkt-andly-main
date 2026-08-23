import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAdaptiveMarketPoller,
  fallbackPollDelayMs,
  LIVE_MARKET_UPDATE_INTERVAL_MS,
  MARKET_FALLBACK_POLL_INTERVAL_MS,
  MARKET_FALLBACK_MAX_POLL_INTERVAL_MS,
  MARKET_HIDDEN_POLL_INTERVAL_MS,
  reconnectDelayMs,
  shouldRefreshPeriodicHistory,
} from "./market-scheduling";

afterEach(() => {
  vi.useRealTimers();
});

describe("market refresh scheduling", () => {
  it("keeps the stream fast while treating REST as a degraded transport", () => {
    expect(LIVE_MARKET_UPDATE_INTERVAL_MS).toBe(500);
    expect(MARKET_FALLBACK_POLL_INTERVAL_MS).toBe(2_000);
    expect(MARKET_FALLBACK_MAX_POLL_INTERVAL_MS).toBe(30_000);
    expect(MARKET_HIDDEN_POLL_INTERVAL_MS).toBe(30_000);
  });

  it("backs off reconnects and caps the delay", () => {
    expect([0, 1, 2, 3].map((attempt) => reconnectDelayMs(attempt))).toEqual([600, 1_200, 2_400, 4_800]);
    expect(reconnectDelayMs(20)).toBe(30_000);
    expect(reconnectDelayMs(-4)).toBe(600);
  });

  it("backs off REST failures with bounded jitter", () => {
    expect(fallbackPollDelayMs(0, "visible", 0)).toBe(1_600);
    expect(fallbackPollDelayMs(0, "visible", 0.5)).toBe(2_000);
    expect(fallbackPollDelayMs(0, "visible", 1)).toBe(2_400);
    expect(fallbackPollDelayMs(1, "visible", 0.5)).toBe(4_000);
    expect(fallbackPollDelayMs(2, "visible", 0.5)).toBe(8_000);
    expect(fallbackPollDelayMs(20, "visible", 1)).toBe(30_000);
  });

  it("throttles hidden documents to the maximum polling interval", () => {
    expect(fallbackPollDelayMs(0, "hidden", 0)).toBe(30_000);
    expect(fallbackPollDelayMs(10, "hidden", 1)).toBe(30_000);
  });

  it("skips periodic history refreshes while hidden", () => {
    expect(shouldRefreshPeriodicHistory("visible")).toBe(true);
    expect(shouldRefreshPeriodicHistory("hidden")).toBe(false);
  });

  it("schedules one request at a time, backs off failures, and resets after success", async () => {
    vi.useFakeTimers();
    const poll = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);
    const poller = createAdaptiveMarketPoller(poll, { random: () => 0.5 });

    poller.start(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3_999);
    expect(poll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1_999);
    expect(poll).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(3);

    poller.stop();
    await vi.advanceTimersByTimeAsync(MARKET_FALLBACK_MAX_POLL_INTERVAL_MS);
    expect(poll).toHaveBeenCalledTimes(3);
  });

  it("reschedules an active poller when document visibility changes", async () => {
    vi.useFakeTimers();
    let hidden = false;
    const poll = vi.fn().mockResolvedValue(true);
    const poller = createAdaptiveMarketPoller(poll, {
      isHidden: () => hidden,
      random: () => 0.5,
    });

    poller.start();
    hidden = true;
    poller.reschedule();
    await vi.advanceTimersByTimeAsync(MARKET_HIDDEN_POLL_INTERVAL_MS - 1);
    expect(poll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(poll).toHaveBeenCalledTimes(1);

    poller.stop();
  });
});
