export const DEMO_FUTURES_STORAGE_KEY = "spidertrade-demo-futures-v1";
export const DEMO_INITIAL_BALANCE = 10_000;
/**
 * The paper wallet evaluates every active market in the background. Keeping
 * normal order placement within this bound avoids an unbounded live-data
 * subscription from rapid order automation.
 */
export const DEMO_MAX_ACTIVE_SYMBOLS = 12;

export type DemoOrderSide = "LONG" | "SHORT";
/** Binance USDⓈ-M style order types supported by the paper engine. */
export type DemoOrderType =
  | "MARKET"
  | "LIMIT"
  | "STOP"
  | "STOP_MARKET"
  | "TAKE_PROFIT"
  | "TAKE_PROFIT_MARKET";
export type DemoMarginMode = "CROSS" | "ISOLATED";
export type DemoCloseReason = "MANUAL" | "TAKE_PROFIT" | "STOP_LOSS" | "LIQUIDATION";
export type DemoTimeInForce = "GTC" | "IOC" | "FOK" | "GTX";
export type DemoWorkingType = "MARK_PRICE" | "CONTRACT_PRICE";
export type DemoOrderStatus = "NEW" | "TRIGGERED" | "FILLED" | "CANCELED" | "EXPIRED";

export interface DemoPosition {
  id: string;
  symbol: string;
  side: DemoOrderSide;
  quantity: number;
  entryPrice: number;
  leverage: number;
  marginMode: DemoMarginMode;
  margin: number;
  liquidationPrice: number;
  takeProfit?: number;
  stopLoss?: number;
  /** One-way mode is the default. Kept optional for backwards-compatible saves. */
  positionSide?: "BOTH" | "LONG" | "SHORT";
  openedAt: number;
}

export interface DemoOpenOrder {
  id: string;
  symbol: string;
  side: DemoOrderSide;
  type: Exclude<DemoOrderType, "MARKET">;
  quantity: number;
  orderPrice: number;
  /** Trigger price for conditional orders. Legacy STOP_MARKET orders use orderPrice. */
  stopPrice?: number;
  workingType?: DemoWorkingType;
  timeInForce?: DemoTimeInForce;
  reduceOnly?: boolean;
  status?: DemoOrderStatus;
  triggeredAt?: number;
  notional?: number;
  leverage: number;
  marginMode: DemoMarginMode;
  reservedMargin: number;
  takeProfit?: number;
  stopLoss?: number;
  createdAt: number;
}

export interface DemoTrade {
  id: string;
  positionId: string;
  symbol: string;
  side: DemoOrderSide;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  realizedPnl: number;
  reason: DemoCloseReason;
  closedAt: number;
}

export interface DemoFuturesAccount {
  version: 1;
  availableBalance: number;
  positions: readonly DemoPosition[];
  openOrders: readonly DemoOpenOrder[];
  trades: readonly DemoTrade[];
  markPrices: Readonly<Record<string, number>>;
  /** Optional market snapshots allow the simulator to distinguish mark/contract/index prices. */
  contractPrices?: Readonly<Record<string, number>>;
  indexPrices?: Readonly<Record<string, number>>;
  fundingRates?: Readonly<Record<string, number>>;
  lastFundingTimes?: Readonly<Record<string, number>>;
  nextFundingTimes?: Readonly<Record<string, number>>;
  fundingPayments?: readonly DemoFundingPayment[];
  nextSequence: number;
}

export interface DemoFundingPayment {
  id: string;
  symbol: string;
  positionId: string;
  rate: number;
  notional: number;
  amount: number;
  settledAt: number;
}

export interface PlaceDemoOrderInput {
  symbol: string;
  side: DemoOrderSide;
  type: DemoOrderType;
  marginMode: DemoMarginMode;
  leverage: number;
  margin: number;
  markPrice: number;
  orderPrice?: number;
  stopPrice?: number;
  workingType?: DemoWorkingType;
  timeInForce?: DemoTimeInForce;
  reduceOnly?: boolean;
  takeProfit?: number;
  stopLoss?: number;
  now?: number;
}

export interface PlaceDemoOrderResult {
  account: DemoFuturesAccount;
  status: "FILLED" | "OPEN" | "EXPIRED";
  orderId: string;
}

export interface DemoAccountMetrics {
  availableBalance: number;
  usedMargin: number;
  reservedMargin: number;
  unrealizedPnl: number;
  realizedFunding: number;
  maintenanceMargin: number;
  marginRatio: number;
  equity: number;
}

export interface DemoCrossMarginMetrics {
  equity: number;
  maintenanceMargin: number;
  positionCount: number;
}

const TAKER_FEE_RATE = 0.0004;
const MAKER_FEE_RATE = 0.0002;
const MAINTENANCE_MARGIN_RATE = 0.005;
const MAX_TRADE_HISTORY = 100;
const MAX_FUNDING_HISTORY = 100;
const DEMO_SYMBOL_PATTERN = /^[A-Z0-9_]{2,40}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isDemoSymbol(value: unknown): value is string {
  return typeof value === "string" && DEMO_SYMBOL_PATTERN.test(value);
}

function isTimestamp(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isDemoCloseReason(value: unknown): value is DemoCloseReason {
  return value === "MANUAL" || value === "TAKE_PROFIT" || value === "STOP_LOSS" || value === "LIQUIDATION";
}

function isDemoOrderType(value: unknown): value is DemoOrderType {
  return value === "MARKET"
    || value === "LIMIT"
    || value === "STOP"
    || value === "STOP_MARKET"
    || value === "TAKE_PROFIT"
    || value === "TAKE_PROFIT_MARKET";
}

function isDemoTimeInForce(value: unknown): value is DemoTimeInForce {
  return value === undefined || value === "GTC" || value === "IOC" || value === "FOK" || value === "GTX";
}

function isDemoWorkingType(value: unknown): value is DemoWorkingType {
  return value === undefined || value === "MARK_PRICE" || value === "CONTRACT_PRICE";
}

function isConditionalOrder(type: DemoOrderType): boolean {
  return type === "STOP"
    || type === "STOP_MARKET"
    || type === "TAKE_PROFIT"
    || type === "TAKE_PROFIT_MARKET";
}

function isMarketConditionalOrder(type: DemoOrderType): boolean {
  return type === "STOP_MARKET" || type === "TAKE_PROFIT_MARKET";
}

function isTakeProfitOrder(type: DemoOrderType): boolean {
  return type === "TAKE_PROFIT" || type === "TAKE_PROFIT_MARKET";
}

function isOptionalPositive(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === "number" && finitePositive(value));
}

function finitePositive(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

function hasFiniteProduct(left: number, right: number): boolean {
  return finitePositive(left) && finitePositive(right) && finitePositive(left * right);
}

function nearlyEqual(left: number, right: number): boolean {
  return Number.isFinite(left)
    && Number.isFinite(right)
    && Math.abs(left - right) <= Math.max(1, Math.abs(left), Math.abs(right)) * 1e-8;
}

function hasGeneratedId(value: unknown, kind: "position" | "order" | "trade"): value is string {
  if (typeof value !== "string") return false;
  const pattern = kind === "position"
    ? /^position-(?:order-)?\d+-\d+$/
    : new RegExp(`^${kind}-\\d+-\\d+$`);
  return pattern.test(value);
}

function roundMoney(value: number): number {
  return Number(value.toFixed(8));
}

function nextId(account: DemoFuturesAccount, prefix: string, now: number): string {
  return `${prefix}-${now}-${account.nextSequence}`;
}

export function createDemoFuturesAccount(): DemoFuturesAccount {
  return {
    version: 1,
    availableBalance: DEMO_INITIAL_BALANCE,
    positions: [],
    openOrders: [],
    trades: [],
    markPrices: {},
    contractPrices: {},
    indexPrices: {},
    fundingRates: {},
    lastFundingTimes: {},
    nextFundingTimes: {},
    fundingPayments: [],
    nextSequence: 1,
  };
}

export function estimateLiquidationPrice(entryPrice: number, side: DemoOrderSide, leverage: number): number {
  if (!finitePositive(entryPrice) || (side !== "LONG" && side !== "SHORT") || !Number.isFinite(leverage) || leverage < 1) return 0;
  const move = Math.max(0.001, 1 / leverage - MAINTENANCE_MARGIN_RATE);
  const price = side === "LONG"
    ? Math.max(0, entryPrice * (1 - move))
    : entryPrice * (1 + move);
  return finitePositive(price) ? price : 0;
}

export function positionUnrealizedPnl(position: DemoPosition, markPrice: number): number {
  if (!finitePositive(markPrice)) return 0;
  const direction = position.side === "LONG" ? 1 : -1;
  const pnl = (markPrice - position.entryPrice) * position.quantity * direction;
  return Number.isFinite(pnl) ? pnl : 0;
}

export function demoAccountMetrics(account: DemoFuturesAccount): DemoAccountMetrics {
  const usedMargin = account.positions.reduce((sum, position) => sum + position.margin, 0);
  const reservedMargin = account.openOrders.reduce((sum, order) => sum + order.reservedMargin, 0);
  const unrealizedPnl = account.positions.reduce((sum, position) => {
    const mark = account.markPrices[position.symbol] ?? position.entryPrice;
    return sum + positionUnrealizedPnl(position, mark);
  }, 0);
  const realizedFunding = (account.fundingPayments ?? []).reduce((sum, payment) => sum + payment.amount, 0);
  const maintenanceMargin = account.positions.reduce((sum, position) => {
    const mark = account.markPrices[position.symbol] ?? position.entryPrice;
    return sum + position.quantity * mark * MAINTENANCE_MARGIN_RATE;
  }, 0);
  const equity = account.availableBalance + usedMargin + reservedMargin + unrealizedPnl;
  return {
    availableBalance: account.availableBalance,
    usedMargin,
    reservedMargin,
    unrealizedPnl,
    realizedFunding,
    maintenanceMargin,
    marginRatio: equity > 0 ? maintenanceMargin / equity * 100 : Number.POSITIVE_INFINITY,
    equity,
  };
}

function rawPositionPnl(position: DemoPosition, markPrice: number): number {
  const direction = position.side === "LONG" ? 1 : -1;
  return (markPrice - position.entryPrice) * position.quantity * direction;
}

export function demoCrossMarginMetrics(account: DemoFuturesAccount): DemoCrossMarginMetrics {
  let equity = account.availableBalance;
  let maintenanceMargin = 0;
  let positionCount = 0;

  for (const position of account.positions) {
    if (position.marginMode !== "CROSS") continue;
    const markPrice = account.markPrices[position.symbol] ?? position.entryPrice;
    const pnl = rawPositionPnl(position, markPrice);
    const maintenance = position.quantity * markPrice * MAINTENANCE_MARGIN_RATE;
    if (!Number.isFinite(pnl) || !Number.isFinite(maintenance)) {
      return { equity: Number.NaN, maintenanceMargin: Number.NaN, positionCount: 0 };
    }
    equity += position.margin + pnl;
    maintenanceMargin += maintenance;
    positionCount += 1;
  }

  return { equity, maintenanceMargin, positionCount };
}

export function estimateCrossLiquidationPrice(account: DemoFuturesAccount, positionId: string): number | undefined {
  const target = account.positions.find((position) => position.id === positionId && position.marginMode === "CROSS");
  if (!target) return undefined;

  let fixedEquity = account.availableBalance;
  let otherMaintenance = 0;
  let coMovingSignedQuantity = 0;
  let coMovingQuantity = 0;
  let coMovingSignedEntryNotional = 0;
  for (const position of account.positions) {
    if (position.marginMode !== "CROSS") continue;
    fixedEquity += position.margin;
    if (position.symbol === target.symbol) {
      const direction = position.side === "LONG" ? 1 : -1;
      coMovingSignedQuantity += direction * position.quantity;
      coMovingQuantity += position.quantity;
      coMovingSignedEntryNotional += direction * position.quantity * position.entryPrice;
      continue;
    }
    const markPrice = account.markPrices[position.symbol] ?? position.entryPrice;
    const pnl = rawPositionPnl(position, markPrice);
    const maintenance = position.quantity * markPrice * MAINTENANCE_MARGIN_RATE;
    if (!Number.isFinite(pnl) || !Number.isFinite(maintenance)) return undefined;
    fixedEquity += pnl;
    otherMaintenance += maintenance;
  }

  const denominator = coMovingSignedQuantity - MAINTENANCE_MARGIN_RATE * coMovingQuantity;
  if (Math.abs(denominator) <= Number.EPSILON) return undefined;
  const numerator = otherMaintenance - fixedEquity + coMovingSignedEntryNotional;
  const price = numerator / denominator;
  return finitePositive(price) ? price : undefined;
}

function validateTakeProfitStopLoss(input: PlaceDemoOrderInput, executionPrice: number): void {
  if (input.takeProfit !== undefined && !finitePositive(input.takeProfit)) throw new Error("Giá chốt lời không hợp lệ.");
  if (input.stopLoss !== undefined && !finitePositive(input.stopLoss)) throw new Error("Giá dừng lỗ không hợp lệ.");
  if (input.side === "LONG") {
    if (input.takeProfit !== undefined && input.takeProfit <= executionPrice) throw new Error("TP của lệnh Long phải cao hơn giá vào.");
    if (input.stopLoss !== undefined && input.stopLoss >= executionPrice) throw new Error("SL của lệnh Long phải thấp hơn giá vào.");
  } else {
    if (input.takeProfit !== undefined && input.takeProfit >= executionPrice) throw new Error("TP của lệnh Short phải thấp hơn giá vào.");
    if (input.stopLoss !== undefined && input.stopLoss <= executionPrice) throw new Error("SL của lệnh Short phải cao hơn giá vào.");
  }
}

function validateOrder(account: DemoFuturesAccount, input: PlaceDemoOrderInput): number {
  const symbol = input.symbol.trim().toUpperCase();
  if (!isDemoSymbol(symbol)) throw new Error("Thị trường demo không hợp lệ.");
  const activeSymbols = new Set([
    ...account.positions.map((position) => position.symbol),
    ...account.openOrders.map((order) => order.symbol),
  ]);
  if (!activeSymbols.has(symbol) && activeSymbols.size >= DEMO_MAX_ACTIVE_SYMBOLS) {
    throw new Error(`Tài khoản demo chỉ hỗ trợ tối đa ${DEMO_MAX_ACTIVE_SYMBOLS} thị trường đang hoạt động.`);
  }
  if (input.side !== "LONG" && input.side !== "SHORT") throw new Error("Hướng lệnh demo không hợp lệ.");
  if (input.type !== "MARKET" && input.type !== "LIMIT" && input.type !== "STOP_MARKET") throw new Error("Loại lệnh demo không hợp lệ.");
  if (input.marginMode !== "CROSS" && input.marginMode !== "ISOLATED") throw new Error("Chế độ ký quỹ demo không hợp lệ.");
  if (!finitePositive(input.markPrice)) throw new Error("Chưa có giá thị trường hợp lệ.");
  if (!Number.isInteger(input.leverage) || input.leverage < 1 || input.leverage > 125) throw new Error("Đòn bẩy phải từ 1x đến 125x.");
  if (!finitePositive(input.margin)) throw new Error("Số tiền ký quỹ phải lớn hơn 0.");
  if (input.margin > account.availableBalance) throw new Error("Số dư demo khả dụng không đủ.");
  if (input.type !== "MARKET" && !finitePositive(input.orderPrice)) throw new Error("Giá đặt hoặc giá kích hoạt không hợp lệ.");
  const executionPrice = input.type === "MARKET" ? input.markPrice : input.orderPrice!;
  const notional = input.margin * input.leverage;
  const quantity = notional / executionPrice;
  if (!finitePositive(notional) || !finitePositive(quantity)) throw new Error("Kích thước lệnh demo vượt giới hạn tính toán.");
  validateTakeProfitStopLoss(input, executionPrice);
  return executionPrice;
}

/**
 * Keep the v1 validator as the compatibility gate for old saved accounts,
 * while accepting the additional Binance conditional order types introduced
 * by the v2 paper UI.
 */
function validateModernOrderInput(account: DemoFuturesAccount, input: PlaceDemoOrderInput): number {
  const legacyInput: PlaceDemoOrderInput = isConditionalOrder(input.type)
    ? { ...input, type: "STOP_MARKET", orderPrice: input.orderPrice ?? input.stopPrice }
    : input;
  const executionPrice = validateOrder(account, legacyInput);
  if (!isDemoTimeInForce(input.timeInForce)) throw new Error("Thời gian hiệu lực lệnh không hợp lệ.");
  if (!isDemoWorkingType(input.workingType)) throw new Error("Loại giá kích hoạt không hợp lệ.");
  if (isConditionalOrder(input.type) && !finitePositive(input.stopPrice ?? input.orderPrice)) {
    throw new Error("Giá kích hoạt không hợp lệ.");
  }
  if (input.reduceOnly) {
    const oppositeSide: DemoOrderSide = input.side === "LONG" ? "SHORT" : "LONG";
    const symbol = input.symbol.trim().toUpperCase();
    if (!account.positions.some((position) => (
      position.symbol === symbol && position.side === oppositeSide && position.quantity > 0
    ))) throw new Error("Lệnh Reduce-only không có vị thế đối ứng để đóng.");
  }
  if (input.timeInForce === "GTX" && input.type === "LIMIT") {
    const immediatelyMarketable = input.side === "LONG"
      ? input.orderPrice! >= input.markPrice
      : input.orderPrice! <= input.markPrice;
    if (immediatelyMarketable) throw new Error("Lệnh Post-only không được khớp ngay.");
  }
  return executionPrice;
}

function buildPosition(
  account: DemoFuturesAccount,
  input: PlaceDemoOrderInput,
  executionPrice: number,
  margin: number,
  now: number,
  id = nextId(account, "position", now),
): DemoPosition {
  const notional = margin * input.leverage;
  const quantity = notional / executionPrice;
  const liquidationPrice = estimateLiquidationPrice(executionPrice, input.side, input.leverage);
  if (!finitePositive(notional) || !finitePositive(quantity) || !finitePositive(liquidationPrice)) {
    throw new Error("Kích thước vị thế demo vượt giới hạn tính toán.");
  }
  return {
    id,
    symbol: input.symbol.trim().toUpperCase(),
    side: input.side,
    quantity,
    entryPrice: executionPrice,
    leverage: input.leverage,
    marginMode: input.marginMode,
    margin,
    liquidationPrice,
    takeProfit: input.takeProfit,
    stopLoss: input.stopLoss,
    openedAt: now,
  };
}

export function placeDemoOrder(account: DemoFuturesAccount, input: PlaceDemoOrderInput): PlaceDemoOrderResult {
  const executionPrice = validateModernOrderInput(account, input);
  const now = input.now ?? Date.now();
  if (!isTimestamp(now)) throw new Error("Thời điểm đặt lệnh demo không hợp lệ.");
  const id = nextId(account, input.type === "MARKET" ? "position" : "order", now);

  if (input.type === "MARKET") {
    if (input.reduceOnly) {
      const opposite = input.side === "LONG" ? "SHORT" : "LONG";
      let next: DemoFuturesAccount = { ...account, markPrices: { ...account.markPrices, [input.symbol.trim().toUpperCase()]: input.markPrice } };
      let remaining = input.margin * input.leverage / input.markPrice;
      for (const position of next.positions.filter((item) => item.symbol === input.symbol.trim().toUpperCase() && item.side === opposite)) {
        if (remaining <= 0) break;
        const closeQuantity = Math.min(remaining, position.quantity);
        next = closeDemoPositionQuantity(next, position.id, closeQuantity, input.markPrice, "MANUAL", now);
        remaining -= closeQuantity;
      }
      return { status: "FILLED", orderId: id, account: next };
    }
    const position = buildPosition(account, input, executionPrice, input.margin, now, id);
    const fee = position.quantity * executionPrice * TAKER_FEE_RATE;
    if (input.margin + fee > account.availableBalance) throw new Error("Số dư demo không đủ để trả ký quỹ và phí mở lệnh.");
    return {
      status: "FILLED",
      orderId: id,
      account: {
        ...account,
        availableBalance: roundMoney(account.availableBalance - input.margin - fee),
        positions: [...account.positions, position],
        markPrices: { ...account.markPrices, [position.symbol]: input.markPrice },
        nextSequence: account.nextSequence + 1,
      },
    };
  }

  const order: DemoOpenOrder = {
    id,
    symbol: input.symbol.trim().toUpperCase(),
    side: input.side,
    type: input.type,
    quantity: input.margin * input.leverage / executionPrice,
    orderPrice: input.orderPrice ?? input.stopPrice ?? executionPrice,
    stopPrice: input.stopPrice,
    workingType: input.workingType ?? "MARK_PRICE",
    timeInForce: input.timeInForce ?? "GTC",
    reduceOnly: input.reduceOnly ?? false,
    status: "NEW",
    notional: input.margin * input.leverage,
    leverage: input.leverage,
    marginMode: input.marginMode,
    reservedMargin: input.margin,
    takeProfit: input.takeProfit,
    stopLoss: input.stopLoss,
    createdAt: now,
  };
  const reservedAccount: DemoFuturesAccount = {
    ...account,
    availableBalance: roundMoney(account.availableBalance - input.margin),
    openOrders: [...account.openOrders, order],
    markPrices: { ...account.markPrices, [order.symbol]: input.markPrice },
    nextSequence: account.nextSequence + 1,
  };
  if ((order.timeInForce === "IOC" || order.timeInForce === "FOK") && order.type === "LIMIT") {
    const immediatelyMarketable = order.side === "LONG"
      ? input.markPrice <= order.orderPrice
      : input.markPrice >= order.orderPrice;
    if (!immediatelyMarketable) {
      return {
        status: "EXPIRED",
        orderId: id,
        account: { ...reservedAccount, availableBalance: roundMoney(reservedAccount.availableBalance + order.reservedMargin), openOrders: reservedAccount.openOrders.filter((item) => item.id !== id) },
      };
    }
    const filledAccount = processDemoMarketTick(reservedAccount, order.symbol, input.markPrice, now);
    const filled = filledAccount.positions.some((position) => position.id === `position-${id}`);
    return { status: filled ? "FILLED" : "EXPIRED", orderId: id, account: filledAccount };
  }
  return { status: "OPEN", orderId: id, account: reservedAccount };
}

export function cancelDemoOrder(account: DemoFuturesAccount, orderId: string): DemoFuturesAccount {
  const order = account.openOrders.find((item) => item.id === orderId);
  if (!order) return account;
  return {
    ...account,
    availableBalance: roundMoney(account.availableBalance + order.reservedMargin),
    openOrders: account.openOrders.filter((item) => item.id !== orderId),
  };
}

export function closeDemoPosition(
  account: DemoFuturesAccount,
  positionId: string,
  exitPrice: number,
  reason: DemoCloseReason = "MANUAL",
  now = Date.now(),
): DemoFuturesAccount {
  const position = account.positions.find((item) => item.id === positionId);
  if (!position || !finitePositive(exitPrice) || !isDemoCloseReason(reason) || !isTimestamp(now)) return account;
  const crossedIsolatedLiquidation = position.marginMode === "ISOLATED" && (position.side === "LONG"
    ? exitPrice <= position.liquidationPrice
    : exitPrice >= position.liquidationPrice);
  const effectiveReason: DemoCloseReason = crossedIsolatedLiquidation ? "LIQUIDATION" : reason;
  const grossPnl = rawPositionPnl(position, exitPrice);
  const closeFee = exitPrice * position.quantity * TAKER_FEE_RATE;
  if (!Number.isFinite(grossPnl) || !Number.isFinite(closeFee)) return account;
  const isolatedLiquidation = position.marginMode === "ISOLATED" && effectiveReason === "LIQUIDATION";
  const realizedPnl = isolatedLiquidation ? -position.margin : grossPnl - closeFee;
  const releasedCollateral = isolatedLiquidation ? 0 : position.margin + realizedPnl;
  const unsettledCrossBalance = account.availableBalance + releasedCollateral;
  const availableBalance = position.marginMode === "CROSS"
    ? Math.max(0, unsettledCrossBalance)
    : account.availableBalance + Math.max(0, releasedCollateral);
  if (!Number.isFinite(realizedPnl) || !Number.isFinite(availableBalance) || !Number.isFinite(unsettledCrossBalance)) return account;
  const trade: DemoTrade = {
    id: nextId(account, "trade", now),
    positionId: position.id,
    symbol: position.symbol,
    side: position.side,
    quantity: position.quantity,
    entryPrice: position.entryPrice,
    exitPrice,
    realizedPnl: roundMoney(realizedPnl),
    reason: effectiveReason,
    closedAt: now,
  };
  const closedAccount: DemoFuturesAccount = {
    ...account,
    availableBalance: roundMoney(availableBalance),
    positions: account.positions.filter((item) => item.id !== positionId),
    trades: [trade, ...account.trades].slice(0, MAX_TRADE_HISTORY),
    nextSequence: account.nextSequence + 1,
  };
  if (position.marginMode === "CROSS"
    && unsettledCrossBalance < 0
    && closedAccount.positions.some((item) => item.marginMode === "CROSS")) {
    return liquidateCrossPositions(closedAccount, now, unsettledCrossBalance);
  }
  return enforceCrossMargin(closedAccount, now);
}

/** Close only the requested amount, matching Binance reduce-only semantics. */
function closeDemoPositionQuantity(
  account: DemoFuturesAccount,
  positionId: string,
  quantity: number,
  exitPrice: number,
  reason: DemoCloseReason,
  now: number,
): DemoFuturesAccount {
  const position = account.positions.find((item) => item.id === positionId);
  if (!position || !finitePositive(quantity) || quantity >= position.quantity * (1 - 1e-10)) {
    return closeDemoPosition(account, positionId, exitPrice, reason, now);
  }
  if (!finitePositive(exitPrice) || !isTimestamp(now)) return account;
  const grossPnl = rawPositionPnl({ ...position, quantity }, exitPrice);
  const closeFee = exitPrice * quantity * TAKER_FEE_RATE;
  const realizedPnl = grossPnl - closeFee;
  const releasedMargin = position.margin * quantity / position.quantity;
  const remainingQuantity = position.quantity - quantity;
  const remainingMargin = position.margin - releasedMargin;
  if (!Number.isFinite(realizedPnl) || !Number.isFinite(releasedMargin)) return account;
  const collateral = releasedMargin + realizedPnl;
  const availableBalance = position.marginMode === "CROSS"
    ? account.availableBalance + collateral
    : account.availableBalance + Math.max(0, collateral);
  const trade: DemoTrade = {
    id: nextId(account, "trade", now),
    positionId: position.id,
    symbol: position.symbol,
    side: position.side,
    quantity,
    entryPrice: position.entryPrice,
    exitPrice,
    realizedPnl: roundMoney(realizedPnl),
    reason,
    closedAt: now,
  };
  const nextPosition: DemoPosition = {
    ...position,
    quantity: remainingQuantity,
    margin: remainingMargin,
  };
  return enforceCrossMargin({
    ...account,
    availableBalance: roundMoney(Math.max(0, availableBalance)),
    positions: account.positions.map((item) => item.id === position.id ? nextPosition : item),
    trades: [trade, ...account.trades].slice(0, MAX_TRADE_HISTORY),
    nextSequence: account.nextSequence + 1,
  }, now);
}

function orderTriggerPrice(order: DemoOpenOrder): number {
  return order.stopPrice ?? order.orderPrice;
}

function shouldTrigger(order: DemoOpenOrder, triggerPrice: number): boolean {
  if (!isConditionalOrder(order.type)) return true;
  const trigger = orderTriggerPrice(order);
  const stopDirection = isTakeProfitOrder(order.type) ? -1 : 1;
  return order.side === "LONG"
    ? stopDirection > 0 ? triggerPrice >= trigger : triggerPrice <= trigger
    : stopDirection > 0 ? triggerPrice <= trigger : triggerPrice >= trigger;
}

function shouldFill(order: DemoOpenOrder, markPrice: number): boolean {
  if (order.type === "LIMIT") return order.side === "LONG" ? markPrice <= order.orderPrice : markPrice >= order.orderPrice;
  if (isConditionalOrder(order.type) && !isMarketConditionalOrder(order.type) && order.status !== "TRIGGERED") return false;
  if (isMarketConditionalOrder(order.type)) return shouldTrigger(order, markPrice);
  return order.side === "LONG" ? markPrice <= order.orderPrice : markPrice >= order.orderPrice;
}

function closeReason(position: DemoPosition, markPrice: number): DemoCloseReason | undefined {
  if (position.side === "LONG") {
    if (position.marginMode === "ISOLATED" && markPrice <= position.liquidationPrice) return "LIQUIDATION";
    if (position.stopLoss !== undefined && markPrice <= position.stopLoss) return "STOP_LOSS";
    if (position.takeProfit !== undefined && markPrice >= position.takeProfit) return "TAKE_PROFIT";
  } else {
    if (position.marginMode === "ISOLATED" && markPrice >= position.liquidationPrice) return "LIQUIDATION";
    if (position.stopLoss !== undefined && markPrice >= position.stopLoss) return "STOP_LOSS";
    if (position.takeProfit !== undefined && markPrice <= position.takeProfit) return "TAKE_PROFIT";
  }
  return undefined;
}

function liquidateCrossPositions(
  account: DemoFuturesAccount,
  now: number,
  startingAvailableBalance = account.availableBalance,
): DemoFuturesAccount {
  const crossPositions = account.positions.filter((position) => position.marginMode === "CROSS");
  if (crossPositions.length === 0) return account;

  let nextAvailableBalance = startingAvailableBalance;
  let nextSequence = account.nextSequence;
  const liquidationTrades: DemoTrade[] = [];
  for (const position of crossPositions) {
    const markPrice = account.markPrices[position.symbol] ?? position.entryPrice;
    const grossPnl = rawPositionPnl(position, markPrice);
    const closeFee = markPrice * position.quantity * TAKER_FEE_RATE;
    if (!Number.isFinite(grossPnl) || !Number.isFinite(closeFee)) return account;
    const realizedPnl = grossPnl - closeFee;
    nextAvailableBalance += position.margin + realizedPnl;
    liquidationTrades.push({
      id: `trade-${now}-${nextSequence}`,
      positionId: position.id,
      symbol: position.symbol,
      side: position.side,
      quantity: position.quantity,
      entryPrice: position.entryPrice,
      exitPrice: markPrice,
      realizedPnl: roundMoney(realizedPnl),
      reason: "LIQUIDATION",
      closedAt: now,
    });
    nextSequence += 1;
  }

  const crossPositionIds = new Set(crossPositions.map((position) => position.id));
  return {
    ...account,
    availableBalance: roundMoney(Math.max(0, nextAvailableBalance)),
    positions: account.positions.filter((position) => !crossPositionIds.has(position.id)),
    trades: [...liquidationTrades.reverse(), ...account.trades].slice(0, MAX_TRADE_HISTORY),
    nextSequence,
  };
}

function enforceCrossMargin(account: DemoFuturesAccount, now: number): DemoFuturesAccount {
  const crossRisk = demoCrossMarginMetrics(account);
  return crossRisk.positionCount > 0
    && Number.isFinite(crossRisk.equity)
    && crossRisk.equity <= crossRisk.maintenanceMargin
    ? liquidateCrossPositions(account, now)
    : account;
}

export interface DemoMarketTickOptions {
  contractPrice?: number;
  indexPrice?: number;
  fundingRate?: number;
  /** A settlement timestamp is idempotent; repeated ticks cannot charge twice. */
  fundingTime?: number;
  nextFundingTime?: number;
}

/** Apply a periodic perpetual funding payment (positive rate: longs pay shorts). */
export function settleDemoFunding(
  account: DemoFuturesAccount,
  symbol: string,
  fundingRate: number,
  settlementTime: number,
): DemoFuturesAccount {
  const normalizedSymbol = symbol.trim().toUpperCase();
  if (!isDemoSymbol(normalizedSymbol) || !Number.isFinite(fundingRate) || !isTimestamp(settlementTime)) return account;
  const lastSettled = account.lastFundingTimes?.[normalizedSymbol];
  if (lastSettled !== undefined && lastSettled >= settlementTime) return account;
  const markPrice = account.markPrices[normalizedSymbol];
  if (!finitePositive(markPrice)) return account;
  let availableBalance = account.availableBalance;
  let nextSequence = account.nextSequence;
  const payments: DemoFundingPayment[] = [];
  for (const position of account.positions.filter((item) => item.symbol === normalizedSymbol)) {
    const notional = position.quantity * markPrice;
    if (!finitePositive(notional)) continue;
    const payment = (position.side === "LONG" ? 1 : -1) * notional * fundingRate;
    if (!Number.isFinite(payment)) continue;
    availableBalance -= payment;
    payments.push({
      id: `funding-${settlementTime}-${nextSequence}`,
      symbol: normalizedSymbol,
      positionId: position.id,
      rate: fundingRate,
      notional,
      amount: roundMoney(-payment),
      settledAt: settlementTime,
    });
    nextSequence += 1;
  }
  return {
    ...account,
    availableBalance: roundMoney(availableBalance),
    fundingRates: { ...(account.fundingRates ?? {}), [normalizedSymbol]: fundingRate },
    lastFundingTimes: { ...(account.lastFundingTimes ?? {}), [normalizedSymbol]: settlementTime },
    fundingPayments: [...payments.reverse(), ...(account.fundingPayments ?? [])].slice(0, MAX_FUNDING_HISTORY),
    nextSequence,
  };
}

export function processDemoMarketTick(
  account: DemoFuturesAccount,
  symbol: string,
  markPrice: number,
  now = Date.now(),
  options: DemoMarketTickOptions = {},
): DemoFuturesAccount {
  const normalizedSymbol = symbol.trim().toUpperCase();
  if (!isDemoSymbol(normalizedSymbol) || !finitePositive(markPrice) || !isTimestamp(now)) return account;
  let next: DemoFuturesAccount = {
    ...account,
    markPrices: { ...account.markPrices, [normalizedSymbol]: markPrice },
    ...(finitePositive(options.contractPrice) ? { contractPrices: { ...(account.contractPrices ?? {}), [normalizedSymbol]: options.contractPrice } } : {}),
    ...(finitePositive(options.indexPrice) ? { indexPrices: { ...(account.indexPrices ?? {}), [normalizedSymbol]: options.indexPrice } } : {}),
  };
  if (options.fundingRate !== undefined && options.fundingTime !== undefined) {
    next = settleDemoFunding(next, normalizedSymbol, options.fundingRate, options.fundingTime);
  }
  if (options.nextFundingTime !== undefined && isTimestamp(options.nextFundingTime)) {
    next = { ...next, nextFundingTimes: { ...(next.nextFundingTimes ?? {}), [normalizedSymbol]: options.nextFundingTime } };
  }

  // Conditional orders first transition NEW -> TRIGGERED, then a later part
  // of the same tick may fill if the limit is marketable.
  const markedOrders = next.openOrders.map((order) => {
    const triggerPrice = order.workingType === "CONTRACT_PRICE"
      ? next.contractPrices?.[normalizedSymbol] ?? markPrice
      : markPrice;
    if (order.symbol !== normalizedSymbol || !isConditionalOrder(order.type) || order.status === "TRIGGERED") return order;
    return shouldTrigger(order, triggerPrice)
      ? { ...order, status: "TRIGGERED" as const, triggeredAt: now }
      : order;
  });
  next = { ...next, openOrders: markedOrders };
  const triggered = next.openOrders.filter((order) => order.symbol === normalizedSymbol && shouldFill(order, markPrice));
  for (const order of triggered) {
    if (order.reduceOnly) {
      const opposite = order.side === "LONG" ? "SHORT" : "LONG";
      let remaining = order.quantity;
      for (const position of next.positions.filter((item) => item.symbol === normalizedSymbol && item.side === opposite)) {
        if (remaining <= 0) break;
        const closeQuantity = Math.min(remaining, position.quantity);
        next = closeDemoPositionQuantity(next, position.id, closeQuantity, markPrice, "MANUAL", now);
        remaining -= closeQuantity;
      }
      next = {
        ...next,
        availableBalance: roundMoney(next.availableBalance + order.reservedMargin),
        openOrders: next.openOrders.filter((item) => item.id !== order.id),
      };
      continue;
    }
    const input: PlaceDemoOrderInput = {
      symbol: order.symbol,
      side: order.side,
      type: order.type,
      marginMode: order.marginMode,
      leverage: order.leverage,
      margin: order.reservedMargin,
      markPrice,
      orderPrice: order.orderPrice,
      stopPrice: order.stopPrice,
      workingType: order.workingType,
      timeInForce: order.timeInForce,
      takeProfit: order.takeProfit,
      stopLoss: order.stopLoss,
    };
    const fillPrice = order.type === "LIMIT" || order.type === "STOP" || order.type === "TAKE_PROFIT"
      ? order.orderPrice
      : markPrice;
    const feeRate = order.type === "LIMIT" ? MAKER_FEE_RATE : TAKER_FEE_RATE;
    const position = buildPosition(next, input, fillPrice, order.reservedMargin, now, `position-${order.id}`);
    const fee = position.quantity * fillPrice * feeRate;
    if (fee > next.availableBalance) {
      next = {
        ...next,
        availableBalance: roundMoney(next.availableBalance + order.reservedMargin),
        openOrders: next.openOrders.filter((item) => item.id !== order.id),
      };
      continue;
    }
    next = {
      ...next,
      availableBalance: roundMoney(next.availableBalance - fee),
      openOrders: next.openOrders.filter((item) => item.id !== order.id),
      positions: [...next.positions, position],
    };
  }

  const closable = next.positions
    .filter((position) => position.symbol === normalizedSymbol)
    .map((position) => ({ position, reason: closeReason(position, markPrice) }))
    .filter((entry): entry is { position: DemoPosition; reason: DemoCloseReason } => entry.reason !== undefined);
  for (const entry of closable) next = closeDemoPosition(next, entry.position.id, markPrice, entry.reason, now);
  return enforceCrossMargin(next, now);
}

function hasValidExitLevels(
  side: DemoOrderSide,
  referencePrice: number,
  takeProfit: unknown,
  stopLoss: unknown,
): boolean {
  if (!isOptionalPositive(takeProfit) || !isOptionalPositive(stopLoss)) return false;
  if (side === "LONG") {
    return (takeProfit === undefined || takeProfit > referencePrice)
      && (stopLoss === undefined || stopLoss < referencePrice);
  }
  return (takeProfit === undefined || takeProfit < referencePrice)
    && (stopLoss === undefined || stopLoss > referencePrice);
}

function isStoredPosition(value: unknown): value is DemoPosition {
  if (!isRecord(value)
    || !hasGeneratedId(value.id, "position")
    || !isDemoSymbol(value.symbol)
    || (value.side !== "LONG" && value.side !== "SHORT")
    || !finitePositive(value.quantity as number | undefined)
    || !finitePositive(value.entryPrice as number | undefined)
    || !Number.isInteger(value.leverage)
    || (value.leverage as number) < 1
    || (value.leverage as number) > 125
    || (value.marginMode !== "CROSS" && value.marginMode !== "ISOLATED")
    || !finitePositive(value.margin as number | undefined)
    || !finitePositive(value.liquidationPrice as number | undefined)
    || !isTimestamp(value.openedAt)
    || !hasFiniteProduct(value.quantity as number, value.entryPrice as number)
    || !nearlyEqual(
      (value.quantity as number) * (value.entryPrice as number),
      (value.margin as number) * (value.leverage as number),
    )
    || !nearlyEqual(
      value.liquidationPrice as number,
      estimateLiquidationPrice(value.entryPrice as number, value.side, value.leverage as number),
    )
    || !hasValidExitLevels(value.side, value.entryPrice as number, value.takeProfit, value.stopLoss)) return false;

  return value.side === "LONG"
    ? (value.liquidationPrice as number) < (value.entryPrice as number)
    : (value.liquidationPrice as number) > (value.entryPrice as number);
}

function isStoredOpenOrder(value: unknown): value is DemoOpenOrder {
  return isRecord(value)
    && hasGeneratedId(value.id, "order")
    && isDemoSymbol(value.symbol)
    && (value.side === "LONG" || value.side === "SHORT")
    && (value.type === "LIMIT" || value.type === "STOP" || value.type === "STOP_MARKET" || value.type === "TAKE_PROFIT" || value.type === "TAKE_PROFIT_MARKET")
    && finitePositive(value.quantity as number | undefined)
    && finitePositive(value.orderPrice as number | undefined)
    && Number.isInteger(value.leverage)
    && (value.leverage as number) >= 1
    && (value.leverage as number) <= 125
    && (value.marginMode === "CROSS" || value.marginMode === "ISOLATED")
    && finitePositive(value.reservedMargin as number | undefined)
    && hasFiniteProduct(value.quantity as number, value.orderPrice as number)
    && nearlyEqual(
      (value.quantity as number) * (value.orderPrice as number),
      (value.reservedMargin as number) * (value.leverage as number),
    )
    && isDemoTimeInForce(value.timeInForce)
    && isDemoWorkingType(value.workingType)
    && (value.stopPrice === undefined || finitePositive(value.stopPrice as number | undefined))
    && (value.reduceOnly === undefined || typeof value.reduceOnly === "boolean")
    && (value.status === undefined || value.status === "NEW" || value.status === "TRIGGERED")
    && hasValidExitLevels(value.side, (value.stopPrice as number | undefined) ?? value.orderPrice as number, value.takeProfit, value.stopLoss)
    && isTimestamp(value.createdAt);
}

function isStoredTrade(value: unknown): value is DemoTrade {
  return isRecord(value)
    && hasGeneratedId(value.id, "trade")
    && hasGeneratedId(value.positionId, "position")
    && isDemoSymbol(value.symbol)
    && (value.side === "LONG" || value.side === "SHORT")
    && finitePositive(value.quantity as number | undefined)
    && finitePositive(value.entryPrice as number | undefined)
    && finitePositive(value.exitPrice as number | undefined)
    && Number.isFinite(value.realizedPnl)
    && isDemoCloseReason(value.reason)
    && isTimestamp(value.closedAt)
    && hasFiniteProduct(value.quantity as number, value.entryPrice as number)
    && hasFiniteProduct(value.quantity as number, value.exitPrice as number);
}

function isStoredMarkPrices(value: unknown): value is Record<string, number> {
  return isRecord(value) && Object.entries(value).every(([symbol, price]) => isDemoSymbol(symbol) && finitePositive(price as number | undefined));
}

function isStoredOptionalPriceMap(value: unknown): boolean {
  return value === undefined || isStoredMarkPrices(value);
}

function isStoredOptionalFiniteMap(value: unknown): boolean {
  return value === undefined || (isRecord(value) && Object.values(value).every((item) => typeof item === "number" && Number.isFinite(item)));
}

function isStoredFundingPayment(value: unknown): value is DemoFundingPayment {
  return isRecord(value)
    && typeof value.id === "string" && /^funding-\d+-\d+$/.test(value.id)
    && hasGeneratedId(value.positionId, "position")
    && isDemoSymbol(value.symbol)
    && Number.isFinite(value.rate)
    && finitePositive(value.notional as number | undefined)
    && Number.isFinite(value.amount)
    && isTimestamp(value.settledAt);
}

function hasUniqueIds(items: readonly { id: string }[]): boolean {
  return new Set(items.map((item) => item.id)).size === items.length;
}

function idSequence(id: string): number | undefined {
  const match = /-(\d+)$/.exec(id);
  if (!match) return undefined;
  const sequence = Number(match[1]);
  return Number.isSafeInteger(sequence) ? sequence : undefined;
}

function isStoredAccount(value: unknown): value is DemoFuturesAccount {
  if (!isRecord(value)
    || value.version !== 1
    || !Number.isFinite(value.availableBalance)
    || (value.availableBalance as number) < 0
    || !Array.isArray(value.positions)
    || !value.positions.every(isStoredPosition)
    || !Array.isArray(value.openOrders)
    || !value.openOrders.every(isStoredOpenOrder)
    || !Array.isArray(value.trades)
    || value.trades.length > MAX_TRADE_HISTORY
    || !value.trades.every(isStoredTrade)
    || !isStoredMarkPrices(value.markPrices)
    || !isStoredOptionalPriceMap(value.contractPrices)
    || !isStoredOptionalPriceMap(value.indexPrices)
    || !isStoredOptionalFiniteMap(value.fundingRates)
    || !isStoredOptionalPriceMap(value.lastFundingTimes)
    || !isStoredOptionalPriceMap(value.nextFundingTimes)
    || (value.fundingPayments !== undefined && (!Array.isArray(value.fundingPayments) || value.fundingPayments.length > MAX_FUNDING_HISTORY || !value.fundingPayments.every(isStoredFundingPayment)))
    || !Number.isSafeInteger(value.nextSequence)
    || (value.nextSequence as number) <= 0
    || (value.nextSequence as number) >= Number.MAX_SAFE_INTEGER) return false;

  const activeItems = [...value.positions, ...value.openOrders];
  if (!hasUniqueIds(activeItems) || !hasUniqueIds(value.trades)) return false;

  const knownSequences = [...activeItems, ...value.trades]
    .map((item) => idSequence(item.id))
    .filter((sequence): sequence is number => sequence !== undefined);
  if (knownSequences.some((sequence) => sequence >= (value.nextSequence as number))) return false;

  const usedAndReserved = [...value.positions.map((position) => position.margin), ...value.openOrders.map((order) => order.reservedMargin)];
  return Number.isFinite(usedAndReserved.reduce((sum, amount) => sum + amount, value.availableBalance as number));
}

/** Backend boundary validator shared by the Supabase API and local storage. */
export function isDemoFuturesAccount(value: unknown): value is DemoFuturesAccount {
  return isStoredAccount(value);
}

export function loadDemoFuturesAccount(storage: Pick<Storage, "getItem">): DemoFuturesAccount {
  try {
    const raw = storage.getItem(DEMO_FUTURES_STORAGE_KEY);
    if (!raw) return createDemoFuturesAccount();
    const parsed: unknown = JSON.parse(raw);
    return isStoredAccount(parsed) ? parsed : createDemoFuturesAccount();
  } catch {
    return createDemoFuturesAccount();
  }
}

export function saveDemoFuturesAccount(account: DemoFuturesAccount, storage: Pick<Storage, "setItem">): void {
  try {
    if (!isStoredAccount(account)) return;
    storage.setItem(DEMO_FUTURES_STORAGE_KEY, JSON.stringify(account));
  } catch {
    // Paper trading remains usable in memory when storage is unavailable or full.
  }
}
