// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PersistedTradePlanEvent } from "@/backend/tradePlanHistoryRepository";
import { TRADE_PLAN_HISTORY_LIMIT, mergeTradePlanHistoryEvents, useTradePlanHistory } from "./useTradePlanHistory";

const api = vi.hoisted(() => ({
  ensureSupabaseSession: vi.fn(),
  listTradePlanHistory: vi.fn(),
  recordTradePlanHistory: vi.fn(),
}));

vi.mock("@/backend/supabaseClient", () => ({
  ensureSupabaseSession: api.ensureSupabaseSession,
}));

vi.mock("@/backend/tradePlanHistoryRepository", () => ({
  listTradePlanHistory: api.listTradePlanHistory,
  recordTradePlanHistory: api.recordTradePlanHistory,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => { resolve = onResolve; });
  return { promise, resolve };
}

function event(index: number): PersistedTradePlanEvent {
  return {
    eventKey: `plan-event:${index.toString(16).padStart(8, "0")}`,
    planKey: `plan:${index}`,
    snapshotId: `snapshot:${index}`,
    symbol: "BTCUSDT",
    timeframe: "4H",
    asOfCloseTime: index,
    state: "WATCH",
    direction: "BULLISH",
    confidence: "Khá",
    targets: [],
  };
}

describe("trade-plan history merge", () => {
  beforeEach(() => {
    localStorage.clear();
    api.ensureSupabaseSession.mockReset();
    api.listTradePlanHistory.mockReset();
    api.recordTradePlanHistory.mockReset();
  });

  it("deduplicates by event key and retains the 30 newest events across the account", () => {
    let events: readonly PersistedTradePlanEvent[] = [];
    for (let index = 1; index <= 35; index += 1) events = mergeTradePlanHistoryEvents(events, event(index));

    expect(events).toHaveLength(TRADE_PLAN_HISTORY_LIMIT);
    expect(events[0]?.eventKey).toBe(event(35).eventKey);
    expect(events.at(-1)?.eventKey).toBe(event(6).eventKey);

    events = mergeTradePlanHistoryEvents(events, { ...event(12), state: "CONFIRMED", asOfCloseTime: 99 });
    expect(events).toHaveLength(TRADE_PLAN_HISTORY_LIMIT);
    expect(events.filter((item) => item.eventKey === event(12).eventKey)).toHaveLength(1);
    expect(events[0]?.state).toBe("CONFIRMED");
  });

  it("uploads every event emitted while cloud history is still loading", async () => {
    const authentication = deferred<Record<string, never>>();
    const first = event(101);
    const second = event(102);
    api.ensureSupabaseSession.mockReturnValue(authentication.promise);
    api.listTradePlanHistory.mockResolvedValue([]);
    api.recordTradePlanHistory.mockImplementation(async (next: PersistedTradePlanEvent) => next);

    const { result, rerender, unmount } = renderHook(
      ({ next }: { next: PersistedTradePlanEvent | undefined }) => useTradePlanHistory(next),
      { initialProps: { next: undefined as PersistedTradePlanEvent | undefined } },
    );

    rerender({ next: first });
    await waitFor(() => expect(result.current.events.some((item) => item.eventKey === first.eventKey)).toBe(true));
    rerender({ next: second });
    await waitFor(() => expect(result.current.events.some((item) => item.eventKey === second.eventKey)).toBe(true));

    await act(async () => { authentication.resolve({}); });
    await waitFor(() => {
      expect(api.recordTradePlanHistory).toHaveBeenCalledTimes(2);
      expect(result.current.storage).toBe("CLOUD");
    });
    expect(api.recordTradePlanHistory.mock.calls.map(([item]) => (item as PersistedTradePlanEvent).eventKey))
      .toEqual([first.eventKey, second.eventKey]);
    unmount();
  });
});
