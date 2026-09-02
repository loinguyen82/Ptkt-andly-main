import type { PivotTradeSample } from "./trade-replay";

export const BINANCE_AGG_TRADE_MAX_WINDOW_MS = 3_600_000;
export const BINANCE_AGG_TRADE_MAX_LIMIT = 1_000;
const BINANCE_FUTURES_BASE_URL = "https://fapi.binance.com/fapi/v1";
const API_SYMBOL_PATTERN = /^[A-Z0-9_]{3,40}$/;

export interface BinanceAggregateTrade extends PivotTradeSample {
  aggregateTradeId: number;
  quantity: number;
  firstTradeId: number;
  lastTradeId: number;
  buyerIsMaker: boolean;
}

export interface BinanceAggregateTradeRequest {
  apiSymbol: string;
  startTime: number;
  endTime: number;
  limit?: number;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  baseUrl?: string;
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function safeInteger(value: unknown): number | undefined {
  const parsed = finiteNumber(value);
  return parsed !== undefined && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

export function parseBinanceAggregateTrades(payload: unknown): BinanceAggregateTrade[] {
  if (!Array.isArray(payload)) throw new Error("Dữ liệu aggTrades Binance Futures không hợp lệ.");
  const trades = new Map<number, BinanceAggregateTrade>();

  for (const raw of payload) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const aggregateTradeId = safeInteger(row.a);
    const price = finiteNumber(row.p);
    const quantity = finiteNumber(row.q);
    const firstTradeId = safeInteger(row.f);
    const lastTradeId = safeInteger(row.l);
    const timeMs = safeInteger(row.T);
    const buyerIsMaker = row.m;

    if (
      aggregateTradeId === undefined ||
      price === undefined || price <= 0 ||
      quantity === undefined || quantity <= 0 ||
      firstTradeId === undefined ||
      lastTradeId === undefined || lastTradeId < firstTradeId ||
      timeMs === undefined ||
      typeof buyerIsMaker !== "boolean"
    ) continue;

    trades.set(aggregateTradeId, {
      aggregateTradeId,
      price,
      quantity,
      firstTradeId,
      lastTradeId,
      timeMs,
      buyerIsMaker,
    });
  }

  return [...trades.values()].sort((left, right) =>
    left.timeMs - right.timeMs || left.aggregateTradeId - right.aggregateTradeId,
  );
}

/**
 * Fetches Binance USDⓈ-M compressed aggregate trades for a narrow replay
 * window. Binance only exposes this endpoint for recent history (about 24h),
 * and each requested time span must be strictly shorter than one hour.
 */
export async function fetchBinanceAggregateTrades(
  request: BinanceAggregateTradeRequest,
): Promise<BinanceAggregateTrade[]> {
  const symbol = request.apiSymbol.trim().toUpperCase();
  if (!API_SYMBOL_PATTERN.test(symbol)) throw new Error("Mã hợp đồng Binance Futures không hợp lệ.");
  if (
    !Number.isSafeInteger(request.startTime) || request.startTime < 0 ||
    !Number.isSafeInteger(request.endTime) || request.endTime <= request.startTime ||
    request.endTime - request.startTime >= BINANCE_AGG_TRADE_MAX_WINDOW_MS
  ) throw new Error("Khoảng thời gian aggTrades Binance Futures không hợp lệ.");

  const limit = request.limit ?? BINANCE_AGG_TRADE_MAX_LIMIT;
  if (!Number.isFinite(limit) || limit < 1) throw new Error("Giới hạn aggTrades Binance Futures không hợp lệ.");
  const safeLimit = Math.min(BINANCE_AGG_TRADE_MAX_LIMIT, Math.trunc(limit));
  const baseUrl = normalizeBaseUrl(request.baseUrl ?? BINANCE_FUTURES_BASE_URL);
  const fetcher = request.fetcher ?? fetch;
  const trades = new Map<number, BinanceAggregateTrade>();
  let fromId: number | undefined;

  while (true) {
    const params = new URLSearchParams({
      symbol,
      limit: String(safeLimit),
    });
    if (fromId === undefined) {
      params.set("startTime", String(request.startTime));
      params.set("endTime", String(request.endTime));
    } else {
      params.set("fromId", String(fromId));
    }

    const response = await fetcher(`${baseUrl}/aggTrades?${params.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: request.signal,
    });
    if (!response.ok) throw new Error(`Binance Futures aggTrades trả về HTTP ${response.status}.`);

    const payload = await response.json();
    const pageTrades = parseBinanceAggregateTrades(payload);
    if (Array.isArray(payload) && payload.length > 0 && pageTrades.length === 0) {
      throw new Error("Dữ liệu aggTrades Binance Futures không chứa giao dịch hợp lệ.");
    }

    for (const trade of pageTrades) {
      if (trade.timeMs >= request.startTime && trade.timeMs <= request.endTime) {
        trades.set(trade.aggregateTradeId, trade);
      }
    }

    if (
      !Array.isArray(payload) ||
      payload.length < safeLimit ||
      pageTrades.some((trade) => trade.timeMs > request.endTime)
    ) break;

    const lastAggregateTradeId = pageTrades.reduce(
      (highest, trade) => Math.max(highest, trade.aggregateTradeId),
      -1,
    );
    if (lastAggregateTradeId < 0 || lastAggregateTradeId >= Number.MAX_SAFE_INTEGER) {
      throw new Error("Không thể tiếp tục phân trang aggTrades Binance Futures.");
    }

    const nextFromId = lastAggregateTradeId + 1;
    if (fromId !== undefined && nextFromId <= fromId) {
      throw new Error("Phân trang aggTrades Binance Futures không tiến lên.");
    }
    fromId = nextFromId;
  }

  return [...trades.values()].sort((left, right) =>
    left.timeMs - right.timeMs || left.aggregateTradeId - right.aggregateTradeId,
  );
}
