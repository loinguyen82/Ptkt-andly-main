import { demoAccountMetrics, type DemoFuturesAccount } from "@/features/futures-demo/demoFuturesEngine";
import {
  validateAlertRule,
  validateIndicatorAst,
  validateScannerDsl,
  validateStrategyDsl,
  type AlertRule,
  type IndicatorAst,
  type ScannerDsl,
  type StrategyDsl,
} from "./dsl";

export const FUTURES_DEMO_BACKTEST_ASSUMPTIONS = Object.freeze({
  execution: "BAR_CLOSE" as const,
  intrabarMode: "DISABLED" as const,
  fees: "CONFIGURED_BY_ENGINE" as const,
  slippage: "CONFIGURED_BY_ENGINE" as const,
  funding: "CONFIGURED_BY_ENGINE" as const,
  lookahead: "DISABLED" as const,
});

export interface SidekickValidationResult<T> {
  ok: boolean;
  value?: T;
  error?: string;
}

function validate<T>(callback: () => T): SidekickValidationResult<T> {
  try { return { ok: true, value: callback() }; }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : "INVALID_TOOL_INPUT" }; }
}

export function validateScannerToolInput(value: unknown): SidekickValidationResult<ScannerDsl> {
  return validate(() => validateScannerDsl(value));
}

export function validateStrategyToolInput(value: unknown): SidekickValidationResult<StrategyDsl> {
  return validate(() => validateStrategyDsl(value));
}

export function validateIndicatorToolInput(value: unknown): SidekickValidationResult<IndicatorAst> {
  return validate(() => validateIndicatorAst(value));
}

export function validateAlertToolInput(value: unknown): SidekickValidationResult<AlertRule> {
  return validate(() => validateAlertRule(value));
}

export interface DemoPortfolioSnapshot {
  source: "FUTURES_DEMO";
  positions: number;
  openOrders: number;
  equity: number;
  availableBalance: number;
  unrealizedPnl: number;
  maintenanceMargin: number;
  marginRatio: number;
}

/** Read-only portfolio adapter. It intentionally accepts only the paper account. */
export function readDemoPortfolio(account: DemoFuturesAccount): DemoPortfolioSnapshot {
  const metrics = demoAccountMetrics(account);
  return {
    source: "FUTURES_DEMO",
    positions: account.positions.length,
    openOrders: account.openOrders.length,
    equity: metrics.equity,
    availableBalance: metrics.availableBalance,
    unrealizedPnl: metrics.unrealizedPnl,
    maintenanceMargin: metrics.maintenanceMargin,
    marginRatio: metrics.marginRatio,
  };
}

export function sanitizeBacktestAssumptions(value: unknown): typeof FUTURES_DEMO_BACKTEST_ASSUMPTIONS {
  // V1 never allows a caller or model to silently enable lookahead/intrabar
  // execution. Future variants can opt into MTF intrabar mode explicitly.
  if (value !== undefined && value !== null && typeof value !== "object") throw new Error("INVALID_BACKTEST_ASSUMPTIONS");
  return FUTURES_DEMO_BACKTEST_ASSUMPTIONS;
}

