import type { ComponentProps } from "react";
import SidekickPanel from "./SidekickPanel";
import { normalizeLiveApiSymbol, useLiveMarketSnapshot } from "@/features/market/live-market-store";

type Props = ComponentProps<typeof SidekickPanel>;

export default function LiveSidekickPanel(props: Props) {
  const symbol = normalizeLiveApiSymbol(
    props.workspaceContext?.market.symbol ?? props.snapshot?.symbol,
  );
  const live = useLiveMarketSnapshot(symbol);
  const currentPrice = live.ticker?.lastPrice ?? props.currentPrice;
  const workspaceContext = props.workspaceContext && live.ticker
    ? {
        ...props.workspaceContext,
        market: {
          ...props.workspaceContext.market,
          currentPrice,
          updatedAt: live.receivedAt ?? props.workspaceContext.market.updatedAt,
        },
      }
    : props.workspaceContext;

  return (
    <SidekickPanel
      {...props}
      currentPrice={currentPrice}
      workspaceContext={workspaceContext}
    />
  );
}
