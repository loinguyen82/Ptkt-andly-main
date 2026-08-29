// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { placeDemoOrder } from "./demoFuturesEngine";
import {
  DEMO_FUTURES_LOCAL_AUTHORITY_KEY,
  hasDemoFuturesLocalAuthority,
} from "./demoFuturesAuthority";
import { useDemoFutures } from "./useDemoFutures";

const api = vi.hoisted(() => ({ fetchFuturesTicker: vi.fn() }));

vi.mock("@/api/binanceFutures", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/binanceFutures")>(),
  fetchFuturesTicker: api.fetchFuturesTicker,
}));

describe("useDemoFutures local-only transactions", () => {
  beforeEach(() => {
    localStorage.clear();
    api.fetchFuturesTicker.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("commits atomically against the latest account and persists Strategy Bot authority", () => {
    const { result } = renderHook(() => useDemoFutures("", Number.NaN));

    act(() => {
      result.current.placeOrder({
        symbol: "ETHUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "ISOLATED",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        now: 1,
      });
    });
    expect(result.current.account.positions).toHaveLength(1);

    let observedPositions = -1;
    act(() => {
      result.current.runLocalOnlyTransaction((latest) => {
        observedPositions = latest.positions.length;
        const placed = placeDemoOrder(latest, {
          symbol: "BTCUSDT",
          side: "LONG",
          type: "MARKET",
          marginMode: "ISOLATED",
          leverage: 2,
          margin: 100,
          markPrice: 200,
          now: 2,
        });
        return { account: placed.account, value: placed.orderId };
      });
    });

    expect(observedPositions).toBe(1);
    expect(result.current.account.positions).toHaveLength(2);
    expect(result.current.account.positions.map((position) => position.symbol).sort()).toEqual(["BTCUSDT", "ETHUSDT"]);
    expect(hasDemoFuturesLocalAuthority()).toBe(true);
    expect(localStorage.getItem(DEMO_FUTURES_LOCAL_AUTHORITY_KEY)).toBe("STRATEGY_BOT");
  });

  it("does not claim local authority for a no-op transaction and reset clears an active authority", () => {
    const { result } = renderHook(() => useDemoFutures("", Number.NaN));

    act(() => {
      result.current.runLocalOnlyTransaction((latest) => ({ account: latest, value: "WAIT" }));
    });
    expect(hasDemoFuturesLocalAuthority()).toBe(false);

    act(() => {
      result.current.runLocalOnlyTransaction((latest) => {
        const placed = placeDemoOrder(latest, {
          symbol: "BTCUSDT",
          side: "SHORT",
          type: "MARKET",
          marginMode: "ISOLATED",
          leverage: 3,
          margin: 50,
          markPrice: 200,
          now: 2,
        });
        return { account: placed.account, value: placed.orderId };
      });
    });
    expect(hasDemoFuturesLocalAuthority()).toBe(true);

    act(() => result.current.resetAccount());
    expect(hasDemoFuturesLocalAuthority()).toBe(false);
    expect(result.current.account.positions).toHaveLength(0);
  });
});
