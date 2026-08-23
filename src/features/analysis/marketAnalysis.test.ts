import { describe, expect, it } from "vitest";
import {
  averageVolume,
  classifyRsi,
  formatPrice,
  marketTrend,
  selectedMarketPair,
} from "./marketAnalysis";

describe("market analysis helpers", () => {
  it("formats prices by magnitude", () => {
    expect(formatPrice(1.23456)).toBe("1.2346");
    expect(formatPrice(12.3)).toBe("12.30");
    expect(formatPrice(undefined)).toBe("—");
  });

  it("classifies RSI thresholds", () => {
    expect(classifyRsi(70)).toBe("Lực mua đang cao");
    expect(classifyRsi(30)).toBe("Lực bán đang cao");
    expect(classifyRsi(50)).toBe("Đang cân bằng");
  });

  it("averages the most recent twenty candles", () => {
    const candles = Array.from({ length: 25 }, (_, index) => ({ volume: index + 1 })) as never[];
    expect(averageVolume(candles)).toBe(15.5);
  });

  it("derives market trend from sentiment", () => {
    expect(marketTrend({ bullish: 56, bearish: 44 } as never)).toBe("Tăng");
    expect(marketTrend({ bullish: 40, bearish: 60 } as never)).toBe("Giảm");
    expect(marketTrend({ bullish: 50, bearish: 50 } as never)).toBe("Đi ngang");
  });

  it("uses confirmed-close metadata instead of the degraded presentation price", () => {
    const marketPair = { apiSymbol: "BTCUSDT", currentPrice: 105, analysisPrice: 100 } as never;
    const contract = { apiSymbol: "BTCUSDT" } as never;
    const ticker = { apiSymbol: "BTCUSDT", lastPrice: 105 } as never;

    expect(selectedMarketPair(marketPair, contract, ticker, marketPair).currentPrice).toBe(100);
  });
});
