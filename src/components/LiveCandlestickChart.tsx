import type { ComponentProps } from "react";
import CandlestickChart from "./CandlestickChart";
import { useLiveMarketPrice } from "@/features/market/live-market-store";

type Props = ComponentProps<typeof CandlestickChart>;

export default function LiveCandlestickChart(props: Props) {
  const livePrice = useLiveMarketPrice(props.pair.apiSymbol);
  const pair = livePrice !== undefined
    ? { ...props.pair, currentPrice: livePrice }
    : props.pair;

  return <CandlestickChart {...props} pair={pair} />;
}
