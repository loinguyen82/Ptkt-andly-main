import type { ComponentProps } from "react";
import TradingHeader from "./TradingHeader";
import { useLiveMarketSnapshot } from "@/features/market/live-market-store";

type Props = ComponentProps<typeof TradingHeader>;

export default function LiveTradingHeader(props: Props) {
  const live = useLiveMarketSnapshot(props.selectedContract.apiSymbol);
  const selectedPair = live.ticker
    ? { ...props.selectedPair, currentPrice: live.ticker.lastPrice }
    : props.selectedPair;

  return (
    <TradingHeader
      {...props}
      selectedPair={selectedPair}
      lastUpdated={live.receivedAt ?? props.lastUpdated}
    />
  );
}
