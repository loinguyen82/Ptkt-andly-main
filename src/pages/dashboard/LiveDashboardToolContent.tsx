import type { ComponentProps } from "react";
import DashboardToolContent from "./DashboardToolContent";
import { useLiveMarketPrice, useLiveMarketSnapshot } from "@/features/market/live-market-store";

export type { DashboardToolTabId } from "./DashboardToolContent";

type Props = ComponentProps<typeof DashboardToolContent>;

function liveApiSymbol(props: Props): string {
  return props.futures.apiSymbol || props.market.pair.apiSymbol;
}

function LiveMarketDashboardToolContent(props: Props) {
  const live = useLiveMarketSnapshot(liveApiSymbol(props));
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
    />
  );
}

function LiveFuturesDashboardToolContent(props: Props) {
  const livePrice = useLiveMarketPrice(liveApiSymbol(props));

  return (
    <DashboardToolContent
      {...props}
      futures={{
        ...props.futures,
        markPrice: livePrice ?? props.futures.markPrice,
      }}
    />
  );
}

export default function LiveDashboardToolContent(props: Props) {
  // Market renders live 24h ticker statistics, while Futures only needs the
  // mark price. Keep their subscriptions separate so each tab rerenders only
  // for the live data it actually presents.
  if (props.activeTab === "market") return <LiveMarketDashboardToolContent {...props} />;
  if (props.activeTab === "futures") return <LiveFuturesDashboardToolContent {...props} />;

  // News, scanner and settings do not render live market data. Keep them off
  // the high-frequency ticker subscription while Binance continues streaming
  // normally in the market runtime.
  return <DashboardToolContent {...props} />;
}
