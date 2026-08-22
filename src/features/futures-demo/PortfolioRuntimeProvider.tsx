import { useMemo, type ReactNode } from "react";
import { useDemoFutures } from "./useDemoFutures";
import { PortfolioRuntimeCommandsContext, PortfolioRuntimeContext } from "./portfolio-runtime-context";

export function PortfolioRuntimeProvider({ children }: { children: ReactNode }) {
  // The runtime monitors every active paper symbol itself. Dashboard ticks are
  // still forwarded for immediate updates, while this independent feed keeps
  // TP/SL, liquidation and pending orders alive outside the Futures surface.
  const controller = useDemoFutures("", Number.NaN);
  const commands = useMemo(() => ({
    applyMarketTick: controller.applyMarketTick,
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
