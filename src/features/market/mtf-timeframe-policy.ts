import type { Timeframe } from "@/data/tradingData";
import type { MtfTimeframes } from "./useMtfMarketData";

/**
 * Curated analysis-role policy rather than a mechanical adjacent-index rule.
 * The lower role is for timing, the higher role is for regime. Edge
 * timeframes intentionally repeat the primary role when no valid lower/higher
 * timeframe exists; `resolveMtfCoverage` treats a context role equal to the
 * primary timeframe as missing, so actionability fails closed.
 */
const MTF_POLICY: Readonly<Record<Timeframe, MtfTimeframes>> = {
  "1M": { lower: "1M", primary: "1M", higher: "5M" },
  "5M": { lower: "1M", primary: "5M", higher: "15M" },
  "15M": { lower: "5M", primary: "15M", higher: "1H" },
  "30M": { lower: "15M", primary: "30M", higher: "1H" },
  "1H": { lower: "15M", primary: "1H", higher: "4H" },
  "2H": { lower: "30M", primary: "2H", higher: "4H" },
  "4H": { lower: "1H", primary: "4H", higher: "1D" },
  "6H": { lower: "1H", primary: "6H", higher: "1D" },
  "8H": { lower: "2H", primary: "8H", higher: "1D" },
  "12H": { lower: "4H", primary: "12H", higher: "1D" },
  "1D": { lower: "4H", primary: "1D", higher: "1W" },
  "1W": { lower: "1D", primary: "1W", higher: "1W" },
};

export function resolveMtfTimeframes(primary: Timeframe): MtfTimeframes {
  return MTF_POLICY[primary];
}
