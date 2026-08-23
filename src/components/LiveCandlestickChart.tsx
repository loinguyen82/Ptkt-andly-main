import type { ComponentProps } from "react";
import CandlestickChart from "./CandlestickChart";
import { useLiveMarketSnapshot } from "@/features/market/live-market-store";

type Props = ComponentProps<typeof CandlestickChart>;

export default function LiveCandlestickChart(props: Props) {
  const live = useLiveMarketSnapshot(props.pair.apiSymbol);
  const pair = live.ticker
    ? { ...props.pair, currentPrice: live.ticker.lastPrice }
    : props.pair;

  return <CandlestickChart {...props} pair={pair} />;
}
