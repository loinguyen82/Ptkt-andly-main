import type { Page } from "@playwright/test";

const HOUR = 60 * 60 * 1000;

function fixedKlineIntervalMs(interval: string | null): number {
  const match = /^([1-9]\d*)([mhdw])$/.exec(interval ?? "");
  if (!match) return HOUR;
  const count = Number(match[1]);
  const unitMs = { m: 60_000, h: HOUR, d: 24 * HOUR, w: 7 * 24 * HOUR }[match[2]];
  return Number.isSafeInteger(count) && count > 0 ? count * unitMs : HOUR;
}

interface Bar { open: number; high: number; low: number; close: number; }

/**
 * A rising staircase: each leg prints a higher swing high and a higher swing
 * low, which is what `analyzeStructure` needs to report BULLISH (two higher
 * highs plus two higher lows). The last leg deliberately closes mid-range —
 * below the final swing high and above the final swing low — so pivot clusters
 * exist on both sides of the close and `buildTargetRoute` can resolve a
 * checkpoint above and an invalidation below. Closing above every high leaves
 * no forward cluster, which disables the walk-forward panel.
 */
function risingStaircase(): Bar[] {
  const bars: Bar[] = [];
  let base = 100;
  for (let leg = 0; leg < 9; leg += 1) {
    const swingLow = base;
    const swingHigh = base + 8;
    bars.push({ open: swingLow, high: swingLow + 1.5, low: swingLow - 2.5, close: swingLow + 1 });
    bars.push({ open: swingLow + 1, high: swingLow + 3, low: swingLow + 0.5, close: swingLow + 2.5 });
    bars.push({ open: swingLow + 2.5, high: swingLow + 5, low: swingLow + 2, close: swingLow + 4.5 });
    bars.push({ open: swingLow + 4.5, high: swingHigh, low: swingLow + 4, close: swingHigh - 1 });
    bars.push({ open: swingHigh - 1, high: swingHigh - 0.5, low: swingLow + 3, close: swingLow + 3.5 });
    bars.push({ open: swingLow + 3.5, high: swingLow + 5.5, low: swingLow + 2.5, close: swingLow + 3 });
    base += 4;
  }
  return bars;
}

/**
 * Routes all dashboard Binance traffic to deterministic data. Browser tests
 * must not silently pass or fail based on the live exchange, its geo policy,
 * or a real websocket connection.
 */
export async function stubBinanceKlines(page: Page, options: { bars?: number; delayMs?: number } = {}): Promise<void> {
  const shape = risingStaircase();
  const total = options.bars ?? 600;
  const now = Date.now();

  // Keep the application on its REST fallback path without allowing an
  // outbound fstream connection during acceptance tests.
  await page.routeWebSocket(/wss:\/\/fstream\.binance\.com\/(?:market\/)?(?:ws\/|stream\?)/, async (socket) => {
    await socket.close({ code: 1000, reason: "E2E fixture" });
  });

  await page.route(/\/(?:binance-futures-api|fapi\/v1)\/exchangeInfo(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        symbols: [{
          symbol: "BTCUSDT",
          pair: "BTCUSDT",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          marginAsset: "USDT",
          contractType: "PERPETUAL",
          status: "TRADING",
          onboardDate: 1_600_000_000_000,
          pricePrecision: 2,
          quantityPrecision: 3,
          filters: [{ filterType: "PRICE_FILTER", tickSize: "0.01" }],
        }],
      }),
    });
  });

  await page.route(/\/(?:binance-futures-api|fapi\/v1)\/ticker\/24hr(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        symbol: "BTCUSDT",
        lastPrice: "132.00",
        priceChangePercent: "1.25",
        highPrice: "138.00",
        lowPrice: "96.00",
        quoteVolume: "1250000",
      }),
    });
  });

  await page.route(/\/(?:binance-futures-api|fapi\/v1)\/premiumIndex(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        symbol: "BTCUSDT",
        markPrice: "132.00",
        indexPrice: "131.95",
        lastFundingRate: "0.0001",
        nextFundingTime: now + 8 * HOUR,
        time: now,
      }),
    });
  });

  await page.route(/\/(?:binance-futures-api|fapi\/v1)\/openInterest(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ symbol: "BTCUSDT", openInterest: "250000", time: now }),
    });
  });

  await page.route(/\/(?:binance-futures-api|futures\/data)\/globalLongShortAccountRatio(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([{
        symbol: "BTCUSDT",
        longAccount: "0.55",
        shortAccount: "0.45",
        longShortRatio: "1.22",
        timestamp: now,
      }]),
    });
  });

  await page.route(/\/klines\?/, async (route) => {
    if (options.delayMs && options.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    }
    const url = new URL(route.request().url());
    const intervalMs = fixedKlineIntervalMs(url.searchParams.get("interval"));
    // Keep the fixture safely in the past and aligned to each requested
    // fixed-length interval. Binance uses inclusive kline close times.
    const lastOpen = Math.floor((Date.now() - 2 * intervalMs) / intervalMs) * intervalMs;
    const limit = Math.min(1_500, Number(url.searchParams.get("limit") ?? total) || total);
    const startTime = Number(url.searchParams.get("startTime") ?? Number.NaN);
    const endTime = Number(url.searchParams.get("endTime") ?? Number.NaN);

    const rows: unknown[][] = [];
    for (let index = 0; index < Math.min(limit, total); index += 1) {
      const age = Math.min(limit, total) - 1 - index;
      const openTime = lastOpen - age * intervalMs;
      const closeTime = openTime + intervalMs - 1;
      if (Number.isFinite(startTime) && openTime < startTime) continue;
      if (Number.isFinite(endTime) && closeTime > endTime) continue;
      const bar = shape[index % shape.length];
      const drift = Math.floor(index / shape.length) * 24;
      rows.push([
        openTime,
        String(bar.open + drift),
        String(bar.high + drift),
        String(bar.low + drift),
        String(bar.close + drift),
        "1250",
        closeTime,
        "0", 0, "0", "0", "0",
      ]);
    }

    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
  });
}
