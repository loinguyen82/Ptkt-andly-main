import { resolveRuntimeProxyPath } from "./runtime-proxy-path";

export type FuturesPairDescriptor = {
  symbol: string;
  name: string;
  short: string;
  category: "crypto" | "commodity";
  emoji: string;
  baseAsset: string;
  quoteAsset: string;
};

type BinanceFuturesSymbol = {
  symbol?: unknown;
  baseAsset?: unknown;
  quoteAsset?: unknown;
  status?: unknown;
  contractType?: unknown;
};

type BinanceExchangeInfo = {
  symbols?: BinanceFuturesSymbol[];
};

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type FuturesUniverseResult = {
  pairs: FuturesPairDescriptor[];
  source: "BINANCE" | "FALLBACK";
};

const FEATURED_SYMBOL_ORDER = [
  "BTCUSDT",
  "ETHUSDT",
  "BNBUSDT",
  "SOLUSDT",
  "XRPUSDT",
  "DOGEUSDT",
  "ADAUSDT",
  "AVAXUSDT",
  "LINKUSDT",
  "SUIUSDT",
  "PEPEUSDT",
  "TRUMPUSDT",
  "XAUUSDT",
];

const ASSET_NAMES: Record<string, string> = {
  ADA: "Cardano",
  AVAX: "Avalanche",
  BNB: "BNB",
  BTC: "Bitcoin",
  DOGE: "Dogecoin",
  ETH: "Ethereum",
  LINK: "Chainlink",
  PEPE: "Pepe",
  SOL: "Solana",
  SUI: "Sui",
  TRUMP: "Official Trump",
  XAU: "Gold",
  XRP: "XRP",
};

const ASSET_ICONS: Record<string, string> = {
  ADA: "₳",
  AVAX: "▲",
  BNB: "◆",
  BTC: "₿",
  DOGE: "Ð",
  ETH: "Ξ",
  LINK: "⬡",
  PEPE: "🐸",
  SOL: "◎",
  SUI: "💧",
  TRUMP: "🏛",
  XAU: "🥇",
  XRP: "✕",
};

const QUOTE_ORDER: Record<string, number> = {
  USDT: 0,
  USDC: 1,
  USD1: 2,
  U: 3,
  BTC: 4,
};

function createDescriptor(
  symbol: string,
  baseAsset: string,
  quoteAsset: string,
  contractType: "PERPETUAL" | "TRADIFI_PERPETUAL" = "PERPETUAL",
): FuturesPairDescriptor {
  return {
    symbol,
    name: ASSET_NAMES[baseAsset] ?? baseAsset,
    short: `${baseAsset}/${quoteAsset}`,
    category: contractType === "TRADIFI_PERPETUAL" ? "commodity" : "crypto",
    emoji: ASSET_ICONS[baseAsset]
      ?? (contractType === "TRADIFI_PERPETUAL" ? "▣" : "◈"),
    baseAsset,
    quoteAsset,
  };
}

export const FALLBACK_FUTURES_PAIRS: FuturesPairDescriptor[] = FEATURED_SYMBOL_ORDER.map(
  (symbol) => {
    const quoteAsset = "USDT";
    const baseAsset = symbol.slice(0, -quoteAsset.length);
    return createDescriptor(
      symbol,
      baseAsset,
      quoteAsset,
      symbol === "XAUUSDT" ? "TRADIFI_PERPETUAL" : "PERPETUAL",
    );
  },
);

export function parseFuturesExchangeInfo(
  payload: BinanceExchangeInfo,
): FuturesPairDescriptor[] {
  const pairs = (payload.symbols ?? []).flatMap((item) => {
    if (
      item.status !== "TRADING"
      || (item.contractType !== "PERPETUAL"
        && item.contractType !== "TRADIFI_PERPETUAL")
      || typeof item.symbol !== "string"
      || typeof item.baseAsset !== "string"
      || typeof item.quoteAsset !== "string"
    ) return [];
    return [createDescriptor(
      item.symbol,
      item.baseAsset,
      item.quoteAsset,
      item.contractType,
    )];
  });

  const featuredRank = new Map(
    FEATURED_SYMBOL_ORDER.map((symbol, index) => [symbol, index]),
  );
  return pairs.sort((left, right) => {
    const leftFeatured = featuredRank.get(left.symbol);
    const rightFeatured = featuredRank.get(right.symbol);
    if (leftFeatured !== undefined || rightFeatured !== undefined) {
      if (leftFeatured === undefined) return 1;
      if (rightFeatured === undefined) return -1;
      return leftFeatured - rightFeatured;
    }
    const quoteDifference =
      (QUOTE_ORDER[left.quoteAsset] ?? 99) - (QUOTE_ORDER[right.quoteAsset] ?? 99);
    if (quoteDifference !== 0) return quoteDifference;
    return left.symbol.localeCompare(right.symbol);
  });
}

export async function loadFuturesUniverse(
  fetcher: FetchLike = window.fetch.bind(window),
  timeoutMs = 8_000,
): Promise<FuturesUniverseResult> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(
      `${resolveRuntimeProxyPath("/binance-futures-api")}/exchangeInfo`,
      {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      },
    );
    if (!response.ok) throw new Error(`BINANCE_EXCHANGE_INFO_${response.status}`);
    const pairs = parseFuturesExchangeInfo(
      await response.json() as BinanceExchangeInfo,
    );
    if (pairs.length === 0) throw new Error("BINANCE_FUTURES_UNIVERSE_EMPTY");
    return { pairs, source: "BINANCE" };
  } catch (error) {
    console.warn("PTKT Futures universe fallback", error);
    return {
      pairs: [...FALLBACK_FUTURES_PAIRS],
      source: "FALLBACK",
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

declare global {
  interface Window {
    __PTKT_FUTURES_PAIRS__?: FuturesPairDescriptor[];
    __PTKT_FUTURES_UNIVERSE_SOURCE__?: FuturesUniverseResult["source"];
  }
}
