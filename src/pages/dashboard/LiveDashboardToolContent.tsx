import type { ComponentProps } from "react";
import DashboardToolContent from "./DashboardToolContent";
import { useLiveMarketSnapshot } from "@/features/market/live-market-store";

export type { DashboardToolTabId } from "./DashboardToolContent";

type Props = ComponentProps<typeof DashboardToolContent>;

function LivePriceDashboardToolContent(props: Props) {
  const apiSymbol = props.futures.apiSymbol || props.market.pair.apiSymbol;
  const live = useLiveMarketSnapshot(apiSymbol);
  const livePrice = live.ticker?.lastPrice;

  return (
    <DashboardToolContent
      {...props}
      market={{
        ...props.market,
        pair: livePrice
          ? { ...props.market.pair, currentPrice: livePrice }
          : props.market.pair,
        ticker: live.ticker ?? props.market.ticker,
      }}
      futures={{
        ...props.futures,
        markPrice: livePrice ?? props.futures.markPrice,
      }}
    />
  );
}

export default function LiveDashboardToolContent(props: Props) {
  // News, scanner and settings do not render a live mark price. Keep them off
  // the high-frequency ticker subscription so those workspaces stay idle while
  // Binance continues streaming normally in the market runtime.
  return props.activeTab === "market" || props.activeTab === "futures"
    ? <LivePriceDashboardToolContent {...props} />
    : <DashboardToolContent {...props} />;
}
