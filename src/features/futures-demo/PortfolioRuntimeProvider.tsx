import { useMemo, type ReactNode } from "react";
import { useDemoFutures } from "./useDemoFutures";
import { PortfolioRuntimeCommandsContext, PortfolioRuntimeContext } from "./portfolio-runtime-context";
import { shouldForwardPortfolioMarketTick } from "./portfolio-market-tick-guard";

export function PortfolioRuntimeProvider({ children }: { children: ReactNode }) {
  // The runtime monitors every active paper symbol itself. The live market
  // store is authoritative for the selected dashboard symbol; legacy callers
  // may still attempt to forward the confirmed-close analysis price, so the
  // command boundary rejects that stale mark once a live ticker exists.
  const controller = useDemoFutures("", Number.NaN);
  const {
    applyMarketTick,
    placeOrder,
    cancelOrder,
    closePosition,
    runLocalOnlyTransaction,
    resetAccount,
  } = controller;
  const commands = useMemo(() => ({
    applyMarketTick: (apiSymbol: string, markPrice: number) => {
      if (shouldForwardPortfolioMarketTick(apiSymbol, markPrice)) {
        applyMarketTick(apiSymbol, markPrice);
      }
    },
    placeOrder,
    cancelOrder,
    closePosition,
    runLocalOnlyTransaction,
    resetAccount,
  }), [applyMarketTick, cancelOrder, closePosition, placeOrder, resetAccount, runLocalOnlyTransaction]);
  return (
    <PortfolioRuntimeCommandsContext.Provider value={commands}>
      <PortfolioRuntimeContext.Provider value={controller}>
        {children}
      </PortfolioRuntimeContext.Provider>
    </PortfolioRuntimeCommandsContext.Provider>
  );
}
