import { describe, expect, it, vi } from "vitest";
import {
  fetchFuturesKlines,
  fetchHistoricalFuturesKlines,
} from "./binanceFutures";

const MINUTE_MS = 60_000;

function klineRow(openTime: number) {
  return [
    openTime,
    "100",
    "102",
    "99",
    "101",
    "12",
    openTime + MINUTE_MS - 1,
  ];
}

describe("Binance kline page integrity", () => {
  it("rejects a current-history page when one row is malformed instead of returning a silent gap", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      klineRow(MINUTE_MS),
      ["broken"],
    ]), { status: 200 }));

    await expect(fetchFuturesKlines("BTCUSDT", "1m", 100, {
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    })).rejects.toThrow(/không hợp lệ/i);
  });

  it("rejects a paged historical response when one row is malformed instead of returning partial evidence", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      klineRow(MINUTE_MS),
      ["broken"],
    ]), { status: 200 }));

    await expect(fetchHistoricalFuturesKlines({
      apiSymbol: "BTCUSDT",
      interval: "1m",
      startTime: 1,
      endTime: MINUTE_MS * 10,
      limit: 2,
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    })).rejects.toThrow(/không hợp lệ/i);
  });
});
