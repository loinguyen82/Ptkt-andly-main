import { useEffect } from "react";
import { liveMarketStore } from "@/features/market/live-market-store";
import { usePortfolioRuntimeCommands } from "./portfolio-runtime-context";

export default function LivePortfolioTickerBridge() {
  const { applyMarketTick } = usePortfolioRuntimeCommands();

  useEffect(() => {
    for (const snapshot of liveMarketStore.getAllSnapshots()) {
      if (snapshot.ticker) applyMarketTick(snapshot.apiSymbol, snapshot.ticker.lastPrice);
    }
    return liveMarketStore.subscribeAll((snapshot) => {
      if (snapshot.ticker) applyMarketTick(snapshot.apiSymbol, snapshot.ticker.lastPrice);
    });
  }, [applyMarketTick]);

  return null;
}
