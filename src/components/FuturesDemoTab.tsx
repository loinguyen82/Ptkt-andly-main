import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { RotateCcw, ShieldCheck, TrendingDown, TrendingUp, WalletCards } from "lucide-react";
import {
  estimateCrossLiquidationPrice,
  estimateLiquidationPrice,
  positionUnrealizedPnl,
  type DemoMarginMode,
  type DemoOrderSide,
  type DemoOrderType,
  type DemoTimeInForce,
  type DemoWorkingType,
} from "@/features/futures-demo/demoFuturesEngine";
import type { DemoFuturesController } from "@/features/futures-demo/useDemoFutures";
import { useOptionalPortfolioRuntime } from "@/features/futures-demo/portfolio-runtime-context";
import type { TradePlanDemoPrefill } from "@/features/trade-plan/planViewModel";

export interface FuturesDemoTabProps {
  apiSymbol: string;
  displaySymbol: string;
  baseAsset: string;
  quoteAsset: string;
  markPrice: number;
  pricePrecision: number;
  /**
   * Kept as an optional injection point for standalone consumers/tests. The
   * dashboard omits it so the lazy tab reads the shared runtime directly and
   * account ticks cannot rerender TradingDashboard.
   */
  demo?: DemoFuturesController;
  planPrefill?: TradePlanDemoPrefill;
}

type AccountSection = "POSITIONS" | "ORDERS" | "HISTORY";

// The simulator has one USDⓈ-M USDT wallet. Keeping USDC contracts out of
// that wallet avoids displaying cross-asset collateral and PnL as if they
// were interchangeable.
const DEMO_MARGIN_ASSET = "USDT";

interface OrderFieldErrors {
  orderPrice?: string;
  triggerPrice?: string;
  takeProfit?: string;
  stopLoss?: string;
}

interface ParsedOptionalPrice {
  value?: number;
  error?: string;
}

const orderTypes: readonly { id: DemoOrderType; label: string }[] = [
  { id: "MARKET", label: "Market" },
  { id: "LIMIT", label: "Limit" },
  { id: "STOP", label: "Stop Limit" },
  { id: "STOP_MARKET", label: "Stop Market" },
  { id: "TAKE_PROFIT", label: "TP Limit" },
  { id: "TAKE_PROFIT_MARKET", label: "TP Market" },
];

const timeInForceOptions: readonly { id: DemoTimeInForce; label: string }[] = [
  { id: "GTC", label: "GTC" },
  { id: "IOC", label: "IOC" },
  { id: "FOK", label: "FOK" },
  { id: "GTX", label: "Post-only" },
];

function positiveNumber(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parseOptionalPrice(value: string, label: string): ParsedOptionalPrice {
  if (!value.trim()) return {};
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { error: `${label} không hợp lệ. Hãy nhập số lớn hơn 0.` };
  }
  return { value: parsed };
}

function formatMoney(value: number, digits = 2): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function priceInput(value: number, precision: number): string {
  return Number.isFinite(value) && value > 0 ? value.toFixed(Math.min(8, Math.max(0, precision))) : "";
}

function closeReasonLabel(reason: string): string {
  if (reason === "TAKE_PROFIT") return "Chốt lời";
  if (reason === "STOP_LOSS") return "Dừng lỗ";
  if (reason === "LIQUIDATION") return "Thanh lý";
  return "Đóng tay";
}

function formatCountdown(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1_000);
  const hours = Math.floor(totalSeconds / 3_600).toString().padStart(2, "0");
  const minutes = Math.floor((totalSeconds % 3_600) / 60).toString().padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}

interface PaperBookRow {
  price: number;
  quantity: number;
  total: number;
  depth: number;
}

function buildPaperBook(mark: number, precision: number): { asks: PaperBookRow[]; bids: PaperBookRow[] } {
  if (!Number.isFinite(mark) || mark <= 0) return { asks: [], bids: [] };
  const step = Math.max(10 ** -Math.max(0, precision), mark * 0.0001);
  const makeRows = (direction: 1 | -1): PaperBookRow[] => Array.from({ length: 6 }, (_, index) => {
    const price = Number((mark + direction * step * (index + 1)).toFixed(Math.max(0, precision)));
    const quantity = Number((0.01 + index * 0.007).toFixed(4));
    return { price, quantity, total: price * quantity, depth: 16 + index * 12 };
  });
  return { asks: makeRows(1).reverse(), bids: makeRows(-1) };
}

export default function FuturesDemoTab({
  apiSymbol,
  displaySymbol,
  baseAsset,
  quoteAsset,
  markPrice,
  pricePrecision,
  demo,
  planPrefill,
}: FuturesDemoTabProps) {
  const runtimeDemo = useOptionalPortfolioRuntime();
  const activeDemo = demo ?? runtimeDemo;
  if (!activeDemo) throw new Error("Futures demo runtime is missing");
  const { account, metrics, placeOrder, cancelOrder, closePosition, resetAccount } = activeDemo;
  const [side, setSide] = useState<DemoOrderSide>("LONG");
  const [orderType, setOrderType] = useState<DemoOrderType>("MARKET");
  const [marginMode, setMarginMode] = useState<DemoMarginMode>("CROSS");
  const [leverage, setLeverage] = useState(20);
  const [marginText, setMarginText] = useState("100");
  const [orderPriceText, setOrderPriceText] = useState("");
  const [triggerPriceText, setTriggerPriceText] = useState("");
  const [timeInForce, setTimeInForce] = useState<DemoTimeInForce>("GTC");
  const [workingType, setWorkingType] = useState<DemoWorkingType>("MARK_PRICE");
  const [reduceOnly, setReduceOnly] = useState(false);
  const [takeProfitText, setTakeProfitText] = useState("");
  const [stopLossText, setStopLossText] = useState("");
  const [accountSection, setAccountSection] = useState<AccountSection>("POSITIONS");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string }>();
  const [fieldErrors, setFieldErrors] = useState<OrderFieldErrors>({});
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setOrderPriceText("");
    setTriggerPriceText("");
    setTakeProfitText("");
    setStopLossText("");
    setFeedback(undefined);
    setFieldErrors({});
  }, [apiSymbol]);

  useEffect(() => {
    if (!planPrefill) return;
    // This is deliberately form-only. The user must still submit the normal
    // paper-trading form; no order is ever placed from a plan action.
    setSide(planPrefill.side);
    setOrderType("LIMIT");
    setOrderPriceText(priceInput(planPrefill.entryPrice, pricePrecision));
    setTakeProfitText(priceInput(planPrefill.takeProfit, pricePrecision));
    setStopLossText(priceInput(planPrefill.stopLoss, pricePrecision));
    setFieldErrors({});
    setFeedback({ tone: "success", message: "Đã điền Entry, SL và TP1 từ kế hoạch. Hãy tự kiểm tra trước khi mở lệnh demo." });
  }, [planPrefill, pricePrecision]);

  const hasValidMarkPrice = Number.isFinite(markPrice) && markPrice > 0;
  const supportsDemoMarginAsset = quoteAsset === DEMO_MARGIN_ASSET;
  const canPlaceOrder = hasValidMarkPrice && supportsDemoMarginAsset;
  const margin = positiveNumber(marginText) ?? 0;
  const orderPrice = positiveNumber(orderPriceText);
  const triggerPrice = positiveNumber(triggerPriceText);
  const hasSeparateTrigger = orderType === "STOP" || orderType === "TAKE_PROFIT";
  const isConditional = orderType === "STOP" || orderType === "STOP_MARKET" || orderType === "TAKE_PROFIT" || orderType === "TAKE_PROFIT_MARKET";
  const executionPrice = orderType === "MARKET"
    ? (hasValidMarkPrice ? markPrice : 0)
    : orderPrice ?? (isConditional ? triggerPrice ?? 0 : 0);
  const notional = margin * leverage;
  const quantity = executionPrice > 0 ? notional / executionPrice : 0;
  const isolatedLiquidationPrice = executionPrice > 0 ? estimateLiquidationPrice(executionPrice, side, leverage) : 0;
  const estimatedFee = notional * (orderType === "LIMIT" ? 0.0002 : 0.0004);
  const symbolPositions = useMemo(() => account.positions.filter((position) => position.symbol === apiSymbol), [account.positions, apiSymbol]);
  const symbolOrders = useMemo(() => account.openOrders.filter((order) => order.symbol === apiSymbol), [account.openOrders, apiSymbol]);
  // Trade history belongs to the demo wallet, not the currently selected
  // market. Positions and open orders stay symbol-scoped, while history must
  // remain visible when the user switches markets or changes tabs.
  const allTrades = account.trades;
  const fundingRate = account.fundingRates?.[apiSymbol] ?? 0;
  const nextFundingTime = account.nextFundingTimes?.[apiSymbol];
  const fundingCountdown = nextFundingTime !== undefined
    ? formatCountdown(Math.max(0, nextFundingTime - clock))
    : "—";
  const bookRows = useMemo(() => buildPaperBook(markPrice, pricePrecision), [markPrice, pricePrecision]);

  const allocateBalancePercent = (percent: number) => {
    const availableForMargin = Math.max(0, metrics.availableBalance - estimatedFee);
    setMarginText((availableForMargin * percent).toFixed(2));
  };

  const clearFieldError = (field: keyof OrderFieldErrors) => {
    setFieldErrors((current) => current[field] ? { ...current, [field]: undefined } : current);
  };

  const submitOrder = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canPlaceOrder) return;

    const orderPriceLabel = orderType === "LIMIT" ? "Giá Limit" : "Giá kích hoạt";
    const parsedOrderPrice: ParsedOptionalPrice = orderType === "MARKET"
      ? {}
      : parseOptionalPrice(orderPriceText, orderPriceLabel);
    const parsedTriggerPrice: ParsedOptionalPrice = hasSeparateTrigger
      ? parseOptionalPrice(triggerPriceText, "Giá kích hoạt")
      : (isConditional ? parsedOrderPrice : {});
    const parsedTakeProfit = parseOptionalPrice(takeProfitText, "Giá chốt lời");
    const parsedStopLoss = parseOptionalPrice(stopLossText, "Giá dừng lỗ");
    const nextFieldErrors: OrderFieldErrors = {
      triggerPrice: hasSeparateTrigger && !triggerPriceText.trim()
        ? "Giá kích hoạt là bắt buộc."
        : parsedTriggerPrice.error,
      orderPrice: orderType !== "MARKET" && !orderPriceText.trim()
        ? `${orderPriceLabel} là bắt buộc.`
        : parsedOrderPrice.error,
      takeProfit: parsedTakeProfit.error,
      stopLoss: parsedStopLoss.error,
    };

    setFieldErrors(nextFieldErrors);
    setFeedback(undefined);
    if (Object.values(nextFieldErrors).some(Boolean)) return;

    try {
      const status = placeOrder({
        symbol: apiSymbol,
        side,
        type: orderType,
        marginMode,
        leverage,
        margin,
        markPrice,
        orderPrice: parsedOrderPrice.value,
        stopPrice: parsedTriggerPrice.value,
        workingType,
        timeInForce,
        reduceOnly,
        takeProfit: parsedTakeProfit.value,
        stopLoss: parsedStopLoss.value,
      });
      setFeedback({
        tone: "success",
        message: status === "FILLED"
          ? `Đã mở ${side} demo tại ${formatMoney(executionPrice, pricePrecision)}.`
          : `Đã tạo lệnh chờ ${side} demo.`,
      });
      if (status === "EXPIRED") setFeedback({ tone: "success", message: "Order expired because the selected time-in-force could not fill immediately." });
      setAccountSection(status === "FILLED" ? "POSITIONS" : "ORDERS");
    } catch (error) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "Không thể tạo lệnh demo." });
    }
  };

  const resetDemo = () => {
    if (typeof window !== "undefined" && !window.confirm("Đặt lại toàn bộ ví, vị thế và lịch sử Futures Demo?")) return;
    resetAccount();
    setFeedback({ tone: "success", message: "Đã đặt lại tài khoản về 10,000 USDT demo." });
  };

  const cancelAllSymbolOrders = () => symbolOrders.forEach((order) => cancelOrder(order.id));
  const closeAllSymbolPositions = () => symbolPositions.forEach((position) => closePosition(position.id, account.markPrices[position.symbol] ?? position.entryPrice));

  return (
    <section className="ui-panel-enter px-3 py-4 sm:px-4" aria-labelledby="futures-demo-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-[5px] bg-[#3d3215] text-[#fcd535]"><WalletCards className="h-4 w-4" aria-hidden="true" /></span>
            <div>
              <h2 id="futures-demo-title" className="text-sm font-semibold text-[#eaecef]">Futures Demo</h2>
              <p className="mt-0.5 text-[10px] text-[#848e9c]">Paper trading · không gửi lệnh thật tới Binance</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-[3px] border border-[#204d42] bg-[#13362d] px-2 py-1 text-[9px] font-medium text-[#0ecb81]"><ShieldCheck className="h-3 w-3" aria-hidden="true" />Tiền demo</span>
          <button type="button" onClick={resetDemo} className="ui-pressable inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-[#2b3139] px-2 text-[10px] text-[#848e9c] hover:text-[#eaecef]"><RotateCcw className="h-3 w-3" aria-hidden="true" />Đặt lại</button>
        </div>
      </div>

      <div aria-label="Futures market summary" className="mt-3 grid grid-cols-2 overflow-hidden rounded-[5px] border border-[#2b3139] bg-[#111318] sm:grid-cols-4">
        <MarketStat label="Mark price" value={hasValidMarkPrice ? formatMoney(markPrice, pricePrecision) : "—"} suffix={quoteAsset} tone="text-[#fcd535]" />
        <MarketStat label="Index price" value={hasValidMarkPrice ? formatMoney(account.indexPrices?.[apiSymbol] ?? markPrice, pricePrecision) : "—"} suffix={quoteAsset} />
        <MarketStat label="Funding rate" value={`${fundingRate >= 0 ? "+" : ""}${(fundingRate * 100).toFixed(4)}%`} suffix={`in ${fundingCountdown}`} tone={fundingRate > 0 ? "text-[#f6465d]" : fundingRate < 0 ? "text-[#0ecb81]" : "text-[#848e9c]"} />
        <MarketStat label="Contract" value="Perpetual" suffix="USDT-M" />
      </div>

      <dl className="mt-4 grid grid-cols-2 overflow-hidden rounded-[5px] border border-[#2b3139] bg-[#111318] lg:grid-cols-4">
        {[
          ["Tổng tài sản", metrics.equity, "text-[#eaecef]"],
          ["Khả dụng", metrics.availableBalance, "text-[#eaecef]"],
          ["Ký quỹ đang dùng", metrics.usedMargin + metrics.reservedMargin, "text-[#fcd535]"],
          ["PnL chưa chốt", metrics.unrealizedPnl, metrics.unrealizedPnl >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"],
        ].map(([label, value, color], index) => (
          <div key={String(label)} style={{ "--motion-index": index } as CSSProperties} className="ui-stagger-item border-b border-r border-[#2b3139] p-3 lg:border-b-0">
            <dt className="text-[9px] text-[#5e6673]">{label}</dt>
            <dd className={`mt-1 font-mono text-sm font-semibold tabular-nums ${color}`}>{formatMoney(Number(value))} <span className="text-[8px] font-normal text-[#5e6673]">{DEMO_MARGIN_ASSET}</span></dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#2b3139] bg-[#111318] px-3 py-2 text-[9px] text-[#5e6673]">
        <span>Maintenance margin <strong className="font-mono text-[#b7bdc6]">{formatMoney(metrics.maintenanceMargin, 4)} {DEMO_MARGIN_ASSET}</strong></span>
        <span>Margin ratio <strong className={`font-mono ${metrics.marginRatio >= 80 ? "text-[#f6465d]" : metrics.marginRatio >= 50 ? "text-[#fcd535]" : "text-[#0ecb81]"}`}>{Number.isFinite(metrics.marginRatio) ? `${metrics.marginRatio.toFixed(2)}%` : "—"}</strong></span>
        <span>Funding PnL <strong className={`font-mono ${metrics.realizedFunding >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>{metrics.realizedFunding >= 0 ? "+" : ""}{formatMoney(metrics.realizedFunding, 4)} {DEMO_MARGIN_ASSET}</strong></span>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(320px,0.78fr)_minmax(0,1.22fr)]">
        <form aria-label="Đặt lệnh Futures Demo" onSubmit={submitOrder} className="rounded-[6px] border border-[#2b3139] bg-[#111318] p-3 sm:p-4">
          <div className="flex items-center justify-between gap-3 border-b border-[#2b3139] pb-3">
            <div>
              <strong className="text-sm font-semibold text-[#eaecef]">{displaySymbol} Perpetual</strong>
              <p className="mt-0.5 text-[9px] text-[#5e6673]">Giá tham chiếu trực tiếp</p>
            </div>
            <span className="font-mono text-base font-semibold tabular-nums text-[#fcd535]">{hasValidMarkPrice ? formatMoney(markPrice, pricePrecision) : "—"}</span>
          </div>

          {!hasValidMarkPrice && <p id="futures-demo-mark-price-error" role="alert" className="mt-2 text-[9px] text-[#f6465d]">Chưa có giá thị trường hợp lệ. Không thể đặt lệnh demo.</p>}
          {!supportsDemoMarginAsset && <p id="futures-demo-margin-asset-error" role="alert" className="mt-2 text-[9px] text-[#fcd535]">Futures Demo hiện chỉ hỗ trợ ký quỹ {DEMO_MARGIN_ASSET}; hợp đồng này dùng {quoteAsset}, nên không thể đặt lệnh bằng số dư demo USDT.</p>}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" aria-pressed={side === "LONG"} onClick={() => setSide("LONG")} className={`ui-pressable flex h-10 items-center justify-center gap-2 rounded-[4px] text-xs font-semibold ${side === "LONG" ? "bg-[#0ecb81] text-[#071a13]" : "border border-[#204d42] text-[#0ecb81] hover:bg-[#13362d]"}`}><TrendingUp className="h-4 w-4" aria-hidden="true" />Long</button>
            <button type="button" aria-pressed={side === "SHORT"} onClick={() => setSide("SHORT")} className={`ui-pressable flex h-10 items-center justify-center gap-2 rounded-[4px] text-xs font-semibold ${side === "SHORT" ? "bg-[#f6465d] text-white" : "border border-[#522931] text-[#f6465d] hover:bg-[#321d23]"}`}><TrendingDown className="h-4 w-4" aria-hidden="true" />Short</button>
          </div>

          <div className="mt-3 grid grid-cols-3 rounded-[4px] bg-[#181a20] p-1" role="group" aria-label="Loại lệnh demo">
            {orderTypes.map((type) => <button key={type.id} type="button" aria-pressed={orderType === type.id} onClick={() => setOrderType(type.id)} className={`ui-pressable min-h-8 rounded-[3px] px-1 text-[10px] font-medium ${orderType === type.id ? "bg-[#2b3139] text-[#fcd535]" : "text-[#848e9c] hover:text-[#eaecef]"}`}>{type.label}</button>)}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <div>
              <span className="mb-1.5 block text-[9px] text-[#5e6673]">Chế độ ký quỹ</span>
              <div className="grid grid-cols-2 rounded-[4px] border border-[#2b3139] p-0.5">
                {(["CROSS", "ISOLATED"] as const).map((mode) => <button key={mode} type="button" aria-pressed={marginMode === mode} onClick={() => setMarginMode(mode)} className={`ui-pressable h-7 rounded-[3px] text-[9px] ${marginMode === mode ? "bg-[#2b3139] text-[#eaecef]" : "text-[#5e6673]"}`}>{mode === "CROSS" ? "Cross" : "Isolated"}</button>)}
              </div>
              <p className="mt-1 text-[8px] leading-3 text-[#5e6673]">{marginMode === "CROSS" ? "Dùng equity khả dụng chung cho mọi vị thế Cross." : "Rủi ro giới hạn trong ký quỹ của vị thế này."}</p>
            </div>
            <label className="block text-[9px] text-[#5e6673]">Đòn bẩy <strong className="float-right text-[#fcd535]">{leverage}x</strong>
              <input aria-label="Đòn bẩy demo" type="range" min={1} max={125} value={leverage} onChange={(event) => setLeverage(Number(event.target.value))} className="mt-3 h-1 w-full accent-[#fcd535]" />
            </label>
          </div>

          {orderType !== "MARKET" && (
            <label className="mt-3 block text-[9px] text-[#5e6673]">{orderType === "LIMIT" ? "Giá Limit" : "Giá kích hoạt"}
              <span className="mt-1 flex h-10 items-center rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 focus-within:border-[#fcd535]">
                <input
                  aria-label={orderType === "LIMIT" ? "Giá Limit" : "Giá kích hoạt"}
                  aria-invalid={Boolean(fieldErrors.orderPrice)}
                  aria-describedby={fieldErrors.orderPrice ? "futures-demo-order-price-error" : undefined}
                  inputMode="decimal"
                  value={orderPriceText}
                  onChange={(event) => {
                    setOrderPriceText(event.target.value);
                    clearFieldError("orderPrice");
                  }}
                  placeholder={hasValidMarkPrice ? String(markPrice) : "0"}
                  className="min-w-0 flex-1 bg-transparent font-mono text-xs text-[#eaecef] outline-none"
                />
                <span className="text-[9px] text-[#5e6673]">{quoteAsset}</span>
              </span>
              {fieldErrors.orderPrice && <span id="futures-demo-order-price-error" role="alert" className="mt-1 block text-[9px] text-[#f6465d]">{fieldErrors.orderPrice}</span>}
            </label>
          )}

          {hasSeparateTrigger && (
            <label className="mt-3 block text-[9px] text-[#5e6673]">Giá kích hoạt
              <span className="mt-1 flex h-10 items-center rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 focus-within:border-[#fcd535]">
                <input aria-label="Giá kích hoạt" aria-invalid={Boolean(fieldErrors.triggerPrice)} inputMode="decimal" value={triggerPriceText} onChange={(event) => { setTriggerPriceText(event.target.value); clearFieldError("triggerPrice"); }} placeholder={hasValidMarkPrice ? String(markPrice) : "0"} className="min-w-0 flex-1 bg-transparent font-mono text-xs text-[#eaecef] outline-none" />
                <span className="text-[9px] text-[#5e6673]">{quoteAsset}</span>
              </span>
              {fieldErrors.triggerPrice && <span role="alert" className="mt-1 block text-[9px] text-[#f6465d]">{fieldErrors.triggerPrice}</span>}
            </label>
          )}

          <label className="mt-3 block text-[9px] text-[#5e6673]">Tiền ký quỹ
            <span className="mt-1 flex h-10 items-center rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 focus-within:border-[#fcd535]">
              <input aria-label="Tiền ký quỹ demo" inputMode="decimal" value={marginText} onChange={(event) => setMarginText(event.target.value)} className="min-w-0 flex-1 bg-transparent font-mono text-xs text-[#eaecef] outline-none" />
              <span className="text-[9px] text-[#5e6673]">{DEMO_MARGIN_ASSET}</span>
            </span>
          </label>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {[0.25, 0.5, 0.75, 1].map((percent) => <button key={percent} type="button" onClick={() => allocateBalancePercent(percent)} className="ui-pressable h-7 rounded-[3px] bg-[#181a20] text-[9px] text-[#848e9c] hover:bg-[#2b3139] hover:text-[#eaecef]">{percent * 100}%</button>)}
          </div>

          {orderType !== "MARKET" && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="text-[9px] text-[#5e6673]">Time in force
                <select value={timeInForce} onChange={(event) => setTimeInForce(event.target.value as DemoTimeInForce)} className="mt-1 h-9 w-full rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2 text-[10px] text-[#eaecef] outline-none">
                  {timeInForceOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
              </label>
              {isConditional ? (
                <label className="text-[9px] text-[#5e6673]">Working type
                  <select value={workingType} onChange={(event) => setWorkingType(event.target.value as DemoWorkingType)} className="mt-1 h-9 w-full rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2 text-[10px] text-[#eaecef] outline-none">
                    <option value="MARK_PRICE">Mark price</option>
                    <option value="CONTRACT_PRICE">Contract price</option>
                  </select>
                </label>
              ) : <span />}
            </div>
          )}
          <label className="mt-3 inline-flex items-center gap-2 text-[9px] text-[#848e9c]"><input type="checkbox" checked={reduceOnly} onChange={(event) => setReduceOnly(event.target.checked)} className="accent-[#fcd535]" /> Reduce-only (chỉ đóng vị thế)</label>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-[9px] text-[#5e6673]">Chốt lời (TP)
              <input
                aria-label="Giá chốt lời"
                aria-invalid={Boolean(fieldErrors.takeProfit)}
                aria-describedby={fieldErrors.takeProfit ? "futures-demo-take-profit-error" : undefined}
                inputMode="decimal"
                value={takeProfitText}
                onChange={(event) => {
                  setTakeProfitText(event.target.value);
                  clearFieldError("takeProfit");
                }}
                placeholder="Không bắt buộc"
                className="mt-1 h-9 w-full rounded-[4px] border border-[#204d42] bg-[#181a20] px-2 font-mono text-[10px] text-[#0ecb81] outline-none focus:border-[#0ecb81]"
              />
              {fieldErrors.takeProfit && <span id="futures-demo-take-profit-error" role="alert" className="mt-1 block text-[9px] text-[#f6465d]">{fieldErrors.takeProfit}</span>}
            </label>
            <label className="text-[9px] text-[#5e6673]">Dừng lỗ (SL)
              <input
                aria-label="Giá dừng lỗ"
                aria-invalid={Boolean(fieldErrors.stopLoss)}
                aria-describedby={fieldErrors.stopLoss ? "futures-demo-stop-loss-error" : undefined}
                inputMode="decimal"
                value={stopLossText}
                onChange={(event) => {
                  setStopLossText(event.target.value);
                  clearFieldError("stopLoss");
                }}
                placeholder="Không bắt buộc"
                className="mt-1 h-9 w-full rounded-[4px] border border-[#522931] bg-[#181a20] px-2 font-mono text-[10px] text-[#f6465d] outline-none focus:border-[#f6465d]"
              />
              {fieldErrors.stopLoss && <span id="futures-demo-stop-loss-error" role="alert" className="mt-1 block text-[9px] text-[#f6465d]">{fieldErrors.stopLoss}</span>}
            </label>
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 rounded-[4px] bg-[#181a20] p-3 text-[9px]">
            <div><dt className="text-[#5e6673]">Giá trị vị thế</dt><dd className="mt-0.5 font-mono text-[#eaecef]">{formatMoney(notional)} {DEMO_MARGIN_ASSET}</dd></div>
            <div><dt className="text-[#5e6673]">Khối lượng</dt><dd className="mt-0.5 font-mono text-[#eaecef]">{quantity.toLocaleString("en-US", { maximumFractionDigits: 8 })} {baseAsset}</dd></div>
            <div><dt className="text-[#5e6673]">Thanh lý ước tính</dt><dd className="mt-0.5 font-mono text-[#f6465d]">{marginMode === "ISOLATED" && isolatedLiquidationPrice > 0 ? formatMoney(isolatedLiquidationPrice, pricePrecision) : "Theo equity chung"}</dd></div>
            <div><dt className="text-[#5e6673]">Phí mở ước tính</dt><dd className="mt-0.5 font-mono text-[#848e9c]">{formatMoney(estimatedFee, 4)} {DEMO_MARGIN_ASSET}</dd></div>
          </dl>

          {feedback && <p role={feedback.tone === "error" ? "alert" : "status"} className={`ui-alert-enter mt-3 rounded-[4px] border px-3 py-2 text-[10px] ${feedback.tone === "success" ? "border-[#204d42] bg-[#13362d] text-[#0ecb81]" : "border-[#522931] bg-[#321d23] text-[#f6465d]"}`}>{feedback.message}</p>}
          <button type="submit" disabled={!canPlaceOrder} aria-describedby={!hasValidMarkPrice ? "futures-demo-mark-price-error" : !supportsDemoMarginAsset ? "futures-demo-margin-asset-error" : undefined} className={`ui-pressable mt-3 h-11 w-full rounded-[4px] text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${side === "LONG" ? "bg-[#0ecb81] text-[#071a13]" : "bg-[#f6465d] text-white"}`}>
            {orderType === "MARKET" ? "Mở" : "Đặt"} {side === "LONG" ? "Long" : "Short"} demo
          </button>
        </form>

        <div className="min-w-0 space-y-3">
          <PaperOrderBook markPrice={markPrice} pricePrecision={pricePrecision} baseAsset={baseAsset} rows={bookRows} />
          <div className="min-w-0 rounded-[6px] border border-[#2b3139] bg-[#111318]">
          <div className="grid grid-cols-3 border-b border-[#2b3139]" role="tablist" aria-label="Tài khoản Futures Demo">
            {([
              ["POSITIONS", `Vị thế (${symbolPositions.length})`],
              ["ORDERS", `Lệnh chờ (${symbolOrders.length})`],
              ["HISTORY", `Lịch sử (${allTrades.length})`],
            ] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={accountSection === id} onClick={() => setAccountSection(id)} className={`ui-pressable relative h-11 px-1 text-[10px] font-medium ${accountSection === id ? "text-[#fcd535]" : "text-[#848e9c] hover:text-[#eaecef]"}`}>{label}{accountSection === id && <span className="ui-tab-indicator absolute inset-x-3 bottom-0 h-0.5 bg-[#fcd535]" />}</button>)}
           </div>

           <div className="flex items-center justify-end gap-2 border-b border-[#2b3139] px-3 py-2">
             <button type="button" onClick={cancelAllSymbolOrders} disabled={symbolOrders.length === 0} className="ui-pressable rounded-[3px] px-2 py-1 text-[9px] text-[#848e9c] hover:bg-[#1e2329] hover:text-[#eaecef] disabled:cursor-not-allowed disabled:opacity-40">Cancel all</button>
             <button type="button" onClick={closeAllSymbolPositions} disabled={symbolPositions.length === 0} className="ui-pressable rounded-[3px] border border-[#522931] px-2 py-1 text-[9px] text-[#f6465d] hover:bg-[#321d23] disabled:cursor-not-allowed disabled:opacity-40">Close all</button>
           </div>

           <div role="tabpanel" className="min-h-[360px] p-3">
            {accountSection === "POSITIONS" && (
              <div className="space-y-2">
                {symbolPositions.map((position, index) => {
                  const currentMark = account.markPrices[position.symbol] ?? position.entryPrice;
                  const pnl = positionUnrealizedPnl(position, currentMark);
                  const roe = position.margin > 0 ? pnl / position.margin * 100 : 0;
                  const effectiveLiquidationPrice = position.marginMode === "CROSS"
                    ? estimateCrossLiquidationPrice(account, position.id)
                    : position.liquidationPrice;
                  return (
                    <article key={position.id} style={{ "--motion-index": index } as CSSProperties} className="ui-stagger-item rounded-[5px] border border-[#2b3139] bg-[#181a20] p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div><strong className="text-xs text-[#eaecef]">{displaySymbol}</strong><span className={`ml-2 rounded-[3px] px-1.5 py-0.5 text-[9px] font-semibold ${position.side === "LONG" ? "bg-[#13362d] text-[#0ecb81]" : "bg-[#321d23] text-[#f6465d]"}`}>{position.side} · {position.leverage}x</span><span className="ml-1 text-[8px] text-[#5e6673]">{position.marginMode}</span></div>
                        <strong className={`font-mono text-sm ${pnl >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>{pnl >= 0 ? "+" : ""}{formatMoney(pnl)} {DEMO_MARGIN_ASSET}</strong>
                      </div>
                      <dl className="mt-3 grid grid-cols-2 gap-2 text-[9px] sm:grid-cols-4">
                        <div><dt className="text-[#5e6673]">Giá vào</dt><dd className="mt-0.5 font-mono text-[#b7bdc6]">{formatMoney(position.entryPrice, pricePrecision)}</dd></div>
                        <div><dt className="text-[#5e6673]">Mark</dt><dd className="mt-0.5 font-mono text-[#b7bdc6]">{formatMoney(currentMark, pricePrecision)}</dd></div>
                        <div><dt className="text-[#5e6673]">ROE</dt><dd className={`mt-0.5 font-mono ${roe >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>{roe >= 0 ? "+" : ""}{roe.toFixed(2)}%</dd></div>
                        <div><dt className="text-[#5e6673]">{position.marginMode === "CROSS" ? "Ngưỡng Cross" : "Thanh lý"}</dt><dd className="mt-0.5 font-mono text-[#f6465d]">{effectiveLiquidationPrice ? formatMoney(effectiveLiquidationPrice, pricePrecision) : "Không có ngưỡng"}</dd></div>
                      </dl>
                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#2b3139] pt-2 text-[9px]"><span className="text-[#5e6673]">TP {position.takeProfit ? formatMoney(position.takeProfit, pricePrecision) : "—"} · SL {position.stopLoss ? formatMoney(position.stopLoss, pricePrecision) : "—"}</span><button type="button" onClick={() => closePosition(position.id, currentMark)} className="ui-pressable h-7 rounded-[3px] border border-[#474d57] px-2 text-[#b7bdc6] hover:border-[#fcd535] hover:text-[#fcd535]">Đóng vị thế</button></div>
                    </article>
                  );
                })}
                {symbolPositions.length === 0 && <EmptyState text="Chưa có vị thế demo trên thị trường này." />}
              </div>
            )}

            {accountSection === "ORDERS" && (
              <div className="space-y-2">
                {symbolOrders.map((order, index) => <article key={order.id} style={{ "--motion-index": index } as CSSProperties} className="ui-stagger-item flex items-center justify-between gap-3 rounded-[5px] border border-[#2b3139] bg-[#181a20] p-3"><div><strong className={`text-xs ${order.side === "LONG" ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>{order.side} · {order.type === "LIMIT" ? "Limit" : "Stop Market"}</strong><p className="mt-1 font-mono text-[10px] text-[#b7bdc6]">{formatMoney(order.orderPrice, pricePrecision)} · {order.quantity.toLocaleString("en-US", { maximumFractionDigits: 8 })} {baseAsset}</p><p className="mt-1 text-[8px] text-[#5e6673]">{order.marginMode} · {order.leverage}x · giữ {formatMoney(order.reservedMargin)} USDT</p></div><button type="button" onClick={() => cancelOrder(order.id)} className="ui-pressable h-8 rounded-[3px] border border-[#522931] px-2 text-[9px] text-[#f6465d] hover:bg-[#321d23]">Hủy lệnh</button></article>)}
                {symbolOrders.length === 0 && <EmptyState text="Chưa có lệnh Limit hoặc Stop Market đang chờ." />}
              </div>
            )}

            {accountSection === "HISTORY" && (
              <div className="space-y-2">
                {allTrades.map((trade, index) => <article key={trade.id} style={{ "--motion-index": index } as CSSProperties} className="ui-stagger-item grid grid-cols-[1fr_auto] gap-3 rounded-[5px] border border-[#2b3139] bg-[#181a20] p-3"><div><strong className="text-xs text-[#eaecef]">{trade.symbol} · {trade.side} · {closeReasonLabel(trade.reason)}</strong><p className="mt-1 font-mono text-[9px] text-[#848e9c]">{formatMoney(trade.entryPrice, pricePrecision)} → {formatMoney(trade.exitPrice, pricePrecision)}</p></div><strong className={`font-mono text-xs ${trade.realizedPnl >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>{trade.realizedPnl >= 0 ? "+" : ""}{formatMoney(trade.realizedPnl)} USDT</strong></article>)}
                {allTrades.length === 0 && <EmptyState text="Lịch sử đóng vị thế demo sẽ xuất hiện tại đây." />}
              </div>
            )}
          </div>
        </div>
      </div>
      </div>
    </section>
  );
}

function EmptyState({ text }: { text: string }) {
  return <p className="flex min-h-48 items-center justify-center rounded-[5px] border border-dashed border-[#2b3139] px-4 text-center text-[10px] text-[#5e6673]">{text}</p>;
}

function MarketStat({ label, value, suffix, tone = "text-[#eaecef]" }: { label: string; value: string; suffix: string; tone?: string }) {
  return <div className="border-r border-[#2b3139] p-2.5 last:border-r-0 sm:p-3"><dt className="text-[9px] text-[#5e6673]">{label}</dt><dd className={`mt-1 font-mono text-xs font-semibold tabular-nums ${tone}`}>{value}</dd><dd className="mt-0.5 text-[8px] text-[#5e6673]">{suffix}</dd></div>;
}

function PaperOrderBook({ markPrice, pricePrecision, baseAsset, rows }: { markPrice: number; pricePrecision: number; baseAsset: string; rows: { asks: PaperBookRow[]; bids: PaperBookRow[] } }) {
  return <section aria-label="Paper order book" className="overflow-hidden rounded-[6px] border border-[#2b3139] bg-[#111318]">
    <div className="flex items-center justify-between border-b border-[#2b3139] px-3 py-2.5">
      <div><h3 className="text-xs font-semibold text-[#eaecef]">Order book</h3><p className="mt-0.5 text-[8px] text-[#5e6673]">Paper depth · không phát sinh khớp lệnh thật</p></div>
      <span className="rounded-[3px] border border-[#2b3139] px-1.5 py-1 text-[8px] text-[#848e9c]">Mark {Number.isFinite(markPrice) ? formatMoney(markPrice, pricePrecision) : "—"}</span>
    </div>
    <div className="grid grid-cols-[1fr_auto_1fr] items-center px-3 pt-2 text-[8px] text-[#5e6673]"><span>Price (USDT)</span><span>Size ({baseAsset})</span><span className="text-right">Total (USDT)</span></div>
    <div className="space-y-0.5 px-3 py-2">
      {rows.asks.map((row) => <BookRow key={`ask-${row.price}`} row={row} pricePrecision={pricePrecision} baseAsset={baseAsset} side="ask" />)}
    </div>
    <div className="flex items-center justify-between border-y border-[#2b3139] bg-[#181a20] px-3 py-2"><strong className="font-mono text-sm text-[#fcd535]">{Number.isFinite(markPrice) ? formatMoney(markPrice, pricePrecision) : "—"}</strong><span className="text-[8px] text-[#5e6673]">Mark price</span></div>
    <div className="space-y-0.5 px-3 py-2">
      {rows.bids.map((row) => <BookRow key={`bid-${row.price}`} row={row} pricePrecision={pricePrecision} baseAsset={baseAsset} side="bid" />)}
    </div>
  </section>;
}

function BookRow({ row, pricePrecision, baseAsset, side }: { row: PaperBookRow; pricePrecision: number; baseAsset: string; side: "ask" | "bid" }) {
  return <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-2 py-0.5 font-mono text-[9px] tabular-nums">
    <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 right-0 opacity-15 ${side === "ask" ? "bg-[#f6465d]" : "bg-[#0ecb81]"}`} style={{ width: `${row.depth}%` }} />
    <span className={`relative ${side === "ask" ? "text-[#f6465d]" : "text-[#0ecb81]"}`}>{formatMoney(row.price, pricePrecision)}</span>
    <span className="relative text-[#b7bdc6]">{row.quantity.toFixed(4)} {baseAsset}</span>
    <span className="relative text-right text-[#848e9c]">{formatMoney(row.total, 2)}</span>
  </div>;
}
