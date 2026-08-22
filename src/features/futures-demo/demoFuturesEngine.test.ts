import { describe, expect, it, vi } from "vitest";
import {
  cancelDemoOrder,
  closeDemoPosition,
  createDemoFuturesAccount,
  demoCrossMarginMetrics,
  DEMO_FUTURES_STORAGE_KEY,
  DEMO_MAX_ACTIVE_SYMBOLS,
  estimateCrossLiquidationPrice,
  loadDemoFuturesAccount,
  placeDemoOrder,
  processDemoMarketTick,
  saveDemoFuturesAccount,
} from "./demoFuturesEngine";

const marketLong = (overrides: Partial<Parameters<typeof placeDemoOrder>[1]> = {}) => ({
  symbol: "BTCUSDT",
  side: "LONG" as const,
  type: "MARKET" as const,
  marginMode: "CROSS" as const,
  leverage: 10,
  margin: 100,
  markPrice: 100,
  now: 1_000,
  ...overrides,
});

describe("Futures Demo paper engine", () => {
  it("opens and closes a leveraged market position with simulated fees and PnL", () => {
    const opened = placeDemoOrder(createDemoFuturesAccount(), marketLong());
    expect(opened.status).toBe("FILLED");
    expect(opened.account.availableBalance).toBe(9_899.6);
    expect(opened.account.positions[0]).toMatchObject({ side: "LONG", quantity: 10, entryPrice: 100, margin: 100 });

    const closed = closeDemoPosition(opened.account, opened.account.positions[0].id, 110, "MANUAL", 2_000);
    expect(closed.positions).toHaveLength(0);
    expect(closed.availableBalance).toBe(10_099.16);
    expect(closed.trades[0]).toMatchObject({ exitPrice: 110, realizedPnl: 99.56, reason: "MANUAL" });
  });

  it("reserves margin for Limit orders, fills on price, and refunds cancelled orders", () => {
    const pending = placeDemoOrder(createDemoFuturesAccount(), {
      ...marketLong(), type: "LIMIT", orderPrice: 95,
    });
    expect(pending.status).toBe("OPEN");
    expect(pending.account.availableBalance).toBe(9_900);
    expect(processDemoMarketTick(pending.account, "BTCUSDT", 100, 2_000).positions).toHaveLength(0);

    const filled = processDemoMarketTick(pending.account, "BTCUSDT", 95, 2_000);
    expect(filled.openOrders).toHaveLength(0);
    expect(filled.positions[0]).toMatchObject({ entryPrice: 95, side: "LONG" });

    const another = placeDemoOrder(createDemoFuturesAccount(), { ...marketLong(), type: "LIMIT", orderPrice: 95 });
    const cancelled = cancelDemoOrder(another.account, another.orderId);
    expect(cancelled.availableBalance).toBe(10_000);
    expect(cancelled.openOrders).toHaveLength(0);
  });

  it("fills Stop Market at the current mark and enforces TP, SL, and liquidation", () => {
    const stop = placeDemoOrder(createDemoFuturesAccount(), {
      ...marketLong(), type: "STOP_MARKET", orderPrice: 105, takeProfit: 110, stopLoss: 95,
    });
    expect(processDemoMarketTick(stop.account, "BTCUSDT", 104, 2_000).positions).toHaveLength(0);
    const triggered = processDemoMarketTick(stop.account, "BTCUSDT", 106, 2_000);
    expect(triggered.positions[0].entryPrice).toBe(106);
    const tookProfit = processDemoMarketTick(triggered, "BTCUSDT", 110, 3_000);
    expect(tookProfit.trades[0].reason).toBe("TAKE_PROFIT");

    const liquidatable = placeDemoOrder(createDemoFuturesAccount(), marketLong({ leverage: 20, marginMode: "ISOLATED" }));
    const liquidated = processDemoMarketTick(liquidatable.account, "BTCUSDT", 95, 4_000);
    expect(liquidated.positions).toHaveLength(0);
    expect(liquidated.trades[0]).toMatchObject({ reason: "LIQUIDATION", realizedPnl: -100 });
  });

  it("does not waive the opening fee when a pending order triggers without enough free balance", () => {
    const pending = placeDemoOrder(createDemoFuturesAccount(), {
      ...marketLong({ margin: 9_999 }),
      type: "LIMIT",
      orderPrice: 95,
    }).account;

    const rejectedAtFill = processDemoMarketTick(pending, "BTCUSDT", 95, 2_000);
    expect(rejectedAtFill.positions).toHaveLength(0);
    expect(rejectedAtFill.openOrders).toHaveLength(0);
    expect(rejectedAtFill.availableBalance).toBe(10_000);
  });

  it("forces liquidation accounting when a manual close price has crossed liquidation", () => {
    const opened = placeDemoOrder(createDemoFuturesAccount(), marketLong({ marginMode: "ISOLATED" })).account;
    const closed = closeDemoPosition(opened, opened.positions[0].id, 80, "MANUAL", 2_000);

    expect(closed.availableBalance).toBe(opened.availableBalance);
    expect(closed.trades[0]).toMatchObject({ reason: "LIQUIDATION", realizedPnl: -100 });
  });

  it("uses shared account equity for Cross while Isolated liquidates at its own margin boundary", () => {
    const cross = placeDemoOrder(createDemoFuturesAccount(), marketLong({ margin: 9_000 })).account;
    const isolated = placeDemoOrder(createDemoFuturesAccount(), marketLong({ margin: 9_000, marginMode: "ISOLATED" })).account;

    expect(estimateCrossLiquidationPrice(cross, cross.positions[0].id)).toBeCloseTo(89.3758, 3);
    expect(demoCrossMarginMetrics(cross)).toMatchObject({ positionCount: 1, equity: 9_964 });

    const crossAtNinety = processDemoMarketTick(cross, "BTCUSDT", 90, 2_000);
    const isolatedAtNinety = processDemoMarketTick(isolated, "BTCUSDT", 90, 2_000);
    expect(crossAtNinety.positions).toHaveLength(1);
    expect(isolatedAtNinety.positions).toHaveLength(0);
    expect(isolatedAtNinety.trades[0].reason).toBe("LIQUIDATION");

    const crossLiquidated = processDemoMarketTick(crossAtNinety, "BTCUSDT", 89, 3_000);
    expect(crossLiquidated.positions).toHaveLength(0);
    expect(crossLiquidated.trades[0]).toMatchObject({ reason: "LIQUIDATION", realizedPnl: -9_932.04 });
    expect(crossLiquidated.availableBalance).toBe(31.96);
  });

  it("lets multiple Cross positions share collateral and liquidates the group deterministically", () => {
    const first = placeDemoOrder(createDemoFuturesAccount(), marketLong({ margin: 4_000, now: 1_000 })).account;
    const second = placeDemoOrder(first, marketLong({ margin: 4_000, now: 2_000 })).account;

    const firstThreshold = estimateCrossLiquidationPrice(second, second.positions[0].id);
    const secondThreshold = estimateCrossLiquidationPrice(second, second.positions[1].id);
    expect(firstThreshold).toBeCloseTo(87.9799, 3);
    expect(secondThreshold).toBeCloseTo(firstThreshold!, 10);

    const safe = processDemoMarketTick(second, "BTCUSDT", 88, 3_000);
    expect(safe.positions).toHaveLength(2);
    expect(demoCrossMarginMetrics(safe)).toMatchObject({ positionCount: 2, equity: 368, maintenanceMargin: 352 });

    const liquidated = processDemoMarketTick(safe, "BTCUSDT", 87.9, 4_000);
    expect(liquidated.positions).toHaveLength(0);
    expect(liquidated.trades).toHaveLength(2);
    expect(liquidated.trades.map((trade) => trade.positionId)).toEqual([
      second.positions[1].id,
      second.positions[0].id,
    ]);
    expect(liquidated.trades.every((trade) => trade.reason === "LIQUIDATION")).toBe(true);
    expect(liquidated.availableBalance).toBeCloseTo(259.872, 8);
  });

  it("rechecks shared Cross risk after a manual close changes the common collateral", () => {
    const first = placeDemoOrder(createDemoFuturesAccount(), marketLong({ margin: 4_000, now: 1_000 })).account;
    const second = placeDemoOrder(first, marketLong({ margin: 4_000, now: 2_000 })).account;
    const safe = processDemoMarketTick(second, "BTCUSDT", 88, 3_000);

    const closed = closeDemoPosition(safe, safe.positions[0].id, 87, "MANUAL", 4_000);
    expect(closed.positions).toHaveLength(0);
    expect(closed.trades.map((trade) => trade.reason)).toEqual(["LIQUIDATION", "MANUAL"]);
    expect(closed.availableBalance).toBe(0);
  });

  it("carries a gap-loss deficit into liquidation of the remaining Cross group", () => {
    const first = placeDemoOrder(createDemoFuturesAccount(), marketLong({ margin: 4_000, now: 1_000 })).account;
    const second = placeDemoOrder(first, marketLong({ symbol: "ETHUSDT", margin: 4_000, now: 2_000 })).account;

    const closed = closeDemoPosition(second, second.positions[0].id, 80, "MANUAL", 3_000);
    expect(closed.positions).toHaveLength(0);
    expect(closed.trades.map((trade) => trade.reason)).toEqual(["LIQUIDATION", "MANUAL"]);
    expect(closed.trades[0].symbol).toBe("ETHUSDT");
    expect(closed.trades[1]).toMatchObject({ symbol: "BTCUSDT", realizedPnl: -8_012.8 });
    expect(closed.availableBalance).toBe(1_939.2);
  });

  it("does not apply the isolated liquidation line to a solvent Cross position", () => {
    const opened = placeDemoOrder(createDemoFuturesAccount(), marketLong()).account;
    const closed = closeDemoPosition(opened, opened.positions[0].id, 80, "MANUAL", 2_000);

    expect(closed.trades[0]).toMatchObject({ reason: "MANUAL", realizedPnl: -200.32 });
    expect(closed.availableBalance).toBe(9_799.28);
  });

  it("bounds active demo markets without changing a valid saved account", () => {
    let account = createDemoFuturesAccount();
    for (let index = 0; index < DEMO_MAX_ACTIVE_SYMBOLS; index += 1) {
      account = placeDemoOrder(account, marketLong({
        symbol: `S${index}USDT`,
        margin: 10,
        now: index + 1,
      })).account;
    }

    expect(() => placeDemoOrder(account, marketLong({
      symbol: "OVERFLOWUSDT",
      margin: 10,
      now: 100,
    }))).toThrow(`tối đa ${DEMO_MAX_ACTIVE_SYMBOLS} thị trường`);
    expect(loadDemoFuturesAccount({ getItem: () => JSON.stringify(account) })).toEqual(account);
  });

  it("rejects invalid persisted demo money instead of trusting it", () => {
    const storage = { getItem: () => JSON.stringify({ version: 1, availableBalance: -1 }) };
    expect(loadDemoFuturesAccount(storage).availableBalance).toBe(10_000);
  });

  it("round-trips a valid account with nested positions, orders, trades, and marks", () => {
    const firstPosition = placeDemoOrder(createDemoFuturesAccount(), marketLong()).account;
    const withTrade = closeDemoPosition(firstPosition, firstPosition.positions[0].id, 105, "MANUAL", 2_000);
    const withPendingOrder = placeDemoOrder(withTrade, {
      ...marketLong({ now: 3_000 }),
      type: "LIMIT",
      orderPrice: 90,
    }).account;
    const serialized = JSON.stringify(withPendingOrder);

    expect(loadDemoFuturesAccount({ getItem: () => serialized })).toEqual(withPendingOrder);
  });

  it("rejects corrupt nested records instead of allowing them to poison account math", () => {
    const opened = placeDemoOrder(createDemoFuturesAccount(), marketLong()).account;
    const closed = closeDemoPosition(opened, opened.positions[0].id, 105, "MANUAL", 2_000);
    const pending = placeDemoOrder(createDemoFuturesAccount(), {
      ...marketLong(),
      type: "LIMIT",
      orderPrice: 95,
    }).account;
    const invalidAccounts = [
      { ...opened, positions: [{ ...opened.positions[0], quantity: "10" }] },
      { ...opened, positions: [{ ...opened.positions[0], quantity: opened.positions[0].quantity / 2 }] },
      { ...opened, positions: [{ ...opened.positions[0], liquidationPrice: opened.positions[0].liquidationPrice + 1 }] },
      { ...pending, openOrders: [{ ...pending.openOrders[0], reservedMargin: null }] },
      { ...pending, openOrders: [{ ...pending.openOrders[0], quantity: pending.openOrders[0].quantity / 2 }] },
      { ...closed, trades: [{ ...closed.trades[0], reason: "UNKNOWN" }] },
      { ...closed, trades: [{ ...closed.trades[0], id: "not-an-engine-id" }] },
      { ...opened, markPrices: { BTCUSDT: "100" } },
      { ...opened, positions: [opened.positions[0], opened.positions[0]] },
      { ...opened, nextSequence: 1 },
    ];

    for (const invalidAccount of invalidAccounts) {
      const loaded = loadDemoFuturesAccount({ getItem: () => JSON.stringify(invalidAccount) });
      expect(loaded).toEqual(createDemoFuturesAccount());
    }
  });

  it("recovers from malformed JSON and storage read failures", () => {
    expect(loadDemoFuturesAccount({ getItem: () => "{" })).toEqual(createDemoFuturesAccount());
    expect(loadDemoFuturesAccount({ getItem: () => { throw new Error("blocked"); } })).toEqual(createDemoFuturesAccount());
  });

  it("persists only valid accounts and treats unavailable storage as best-effort", () => {
    const setItem = vi.fn();
    const account = placeDemoOrder(createDemoFuturesAccount(), marketLong()).account;

    saveDemoFuturesAccount(account, { setItem });
    expect(setItem).toHaveBeenCalledWith(DEMO_FUTURES_STORAGE_KEY, JSON.stringify(account));

    saveDemoFuturesAccount({ ...account, markPrices: { BTCUSDT: Number.NaN } }, { setItem });
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(() => saveDemoFuturesAccount(account, { setItem: () => { throw new Error("quota"); } })).not.toThrow();
  });

  it("rejects unsafe timestamps and derived order sizes before corrupting state", () => {
    expect(() => placeDemoOrder(createDemoFuturesAccount(), marketLong({ now: Number.NaN }))).toThrow("Thời điểm đặt lệnh demo không hợp lệ");
    expect(() => placeDemoOrder(createDemoFuturesAccount(), marketLong({ markPrice: Number.MIN_VALUE }))).toThrow("Kích thước lệnh demo vượt giới hạn tính toán");

    const opened = placeDemoOrder(createDemoFuturesAccount(), marketLong()).account;
    expect(closeDemoPosition(opened, opened.positions[0].id, Number.MAX_VALUE)).toBe(opened);
    expect(processDemoMarketTick(opened, "BTCUSDT", 101, Number.NaN)).toBe(opened);
  });

  it("supports Binance-style conditional limit orders with a separate trigger", () => {
    const pending = placeDemoOrder(createDemoFuturesAccount(), {
      ...marketLong(),
      type: "STOP",
      orderPrice: 100,
      stopPrice: 105,
    });
    const triggered = processDemoMarketTick(pending.account, "BTCUSDT", 106, 2_000);
    expect(triggered.positions).toHaveLength(0);
    expect(triggered.openOrders[0]).toMatchObject({ status: "TRIGGERED", stopPrice: 105 });

    const filled = processDemoMarketTick(triggered, "BTCUSDT", 100, 3_000);
    expect(filled.positions[0]).toMatchObject({ entryPrice: 100, side: "LONG" });
  });

  it("applies reduce-only fills without increasing exposure", () => {
    const opened = placeDemoOrder(createDemoFuturesAccount(), {
      ...marketLong(),
      side: "SHORT",
      now: 1_000,
    }).account;
    const reduced = placeDemoOrder(opened, {
      ...marketLong({ margin: 50, side: "LONG", reduceOnly: true, now: 2_000 }),
    }).account;
    expect(reduced.positions).toHaveLength(1);
    expect(reduced.positions[0].side).toBe("SHORT");
    expect(reduced.positions[0].quantity).toBeCloseTo(5, 8);
    expect(reduced.trades[0]).toMatchObject({ quantity: 5, reason: "MANUAL" });
  });

  it("settles funding once per funding timestamp and keeps the payment ledger", () => {
    const opened = placeDemoOrder(createDemoFuturesAccount(), marketLong()).account;
    const settled = processDemoMarketTick(opened, "BTCUSDT", 100, 2_000, { fundingRate: 0.001, fundingTime: 8_000 });
    expect(settled.availableBalance).toBe(9_898.6);
    expect(settled.fundingPayments?.[0]).toMatchObject({ rate: 0.001, amount: -1 });
    expect(processDemoMarketTick(settled, "BTCUSDT", 100, 3_000, { fundingRate: 0.001, fundingTime: 8_000 })).toEqual(settled);
  });

  it("expires an IOC limit order that is not immediately marketable", () => {
    const result = placeDemoOrder(createDemoFuturesAccount(), {
      ...marketLong(),
      type: "LIMIT",
      orderPrice: 95,
      timeInForce: "IOC",
    });
    expect(result.status).toBe("EXPIRED");
    expect(result.account.openOrders).toHaveLength(0);
    expect(result.account.availableBalance).toBe(10_000);
  });
});
