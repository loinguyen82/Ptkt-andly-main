import { createContext, useContext } from "react";
import type { DemoFuturesCommands, DemoFuturesController } from "./useDemoFutures";

export const PortfolioRuntimeContext = createContext<DemoFuturesController | undefined>(undefined);
export const PortfolioRuntimeCommandsContext = createContext<DemoFuturesCommands | undefined>(undefined);

/**
 * Read the shared paper-trading runtime without forcing callers that only
 * render conditionally (for example the lazy Futures tab) to own its state.
 */
export function useOptionalPortfolioRuntime(): DemoFuturesController | undefined {
  return useContext(PortfolioRuntimeContext);
}

export function usePortfolioRuntime(): DemoFuturesController {
  const controller = useOptionalPortfolioRuntime();
  if (!controller) throw new Error("Portfolio runtime provider is missing");
  return controller;
}

/** Stable command-only subscription for surfaces that do not render account state. */
export function usePortfolioRuntimeCommands(): DemoFuturesCommands {
  const commands = useContext(PortfolioRuntimeCommandsContext);
  if (!commands) throw new Error("Portfolio runtime provider is missing");
  return commands;
}
