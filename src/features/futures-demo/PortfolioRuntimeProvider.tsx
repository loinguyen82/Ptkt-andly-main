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
  const commands = useMemo(() => ({
    applyMarketTick: (apiSymbol: string, markPrice: number) => {
      if (shouldForwardPortfolioMarketTick(apiSymbol, markPrice)) {
        controller.applyMarketTick(apiSymbol, markPrice);
      }
    },
    placeOrder: controller.placeOrder,
    cancelOrder: controller.cancelOrder,
    closePosition: controller.closePosition,
    resetAccount: controller.resetAccount,
  }), [controller.applyMarketTick, controller.cancelOrder, controller.closePosition, controller.placeOrder, controller.resetAccount]);
  return (
    <PortfolioRuntimeCommandsContext.Provider value={commands}>
      <PortfolioRuntimeContext.Provider value={controller}>
        {children}
      </PortfolioRuntimeContext.Provider>
    </PortfolioRuntimeCommandsContext.Provider>
  );
}
