import { z } from "zod";

const identifier = z.string().trim().min(1).max(80).regex(/^[A-Z0-9_.:-]+$/u);

export const scannerConditionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cross_above"), left: identifier, right: identifier }),
  z.object({ type: z.literal("cross_below"), left: identifier, right: identifier }),
  z.object({ type: z.literal("greater_than"), left: identifier, right: z.union([z.number().finite(), identifier]) }),
  z.object({ type: z.literal("less_than"), left: identifier, right: z.union([z.number().finite(), identifier]) }),
  z.object({ type: z.literal("between"), left: identifier, low: z.number().finite(), high: z.number().finite() }),
]);

export const scannerDslSchema = z.object({
  timeframe: z.string().trim().min(1).max(12),
  universe: z.enum(["BINANCE_USDT_M", "WATCHLIST", "TOP_LIQUIDITY"]),
  conditions: z.array(scannerConditionSchema).min(1).max(20),
  resultLimit: z.number().int().min(1).max(200).default(50),
});

export type ScannerDsl = z.infer<typeof scannerDslSchema>;

const indicatorExpression: z.ZodType<unknown> = z.lazy(() => z.union([
  z.object({ kind: z.literal("number"), value: z.number().finite() }),
  z.object({ kind: z.literal("series"), name: z.enum(["open", "high", "low", "close", "volume"]) }),
  z.object({ kind: z.literal("indicator"), name: z.enum(["SMA", "EMA", "RSI", "ATR", "MACD"]), period: z.number().int().min(1).max(500) }),
  z.object({ kind: z.literal("binary"), operator: z.enum(["+", "-", "*", "/", ">", ">=", "<", "<="]), left: indicatorExpression, right: indicatorExpression }),
  z.object({ kind: z.literal("call"), name: z.enum(["abs", "max", "min", "if" ]), args: z.array(indicatorExpression).min(1).max(4) }),
]));

export const indicatorAstSchema = z.object({
  version: z.literal(1),
  name: z.string().trim().min(1).max(80),
  expression: indicatorExpression,
  plots: z.array(z.object({ name: identifier, color: z.string().trim().max(32).optional() })).max(12),
  markers: z.array(z.object({ when: indicatorExpression, label: z.string().trim().max(80) })).max(12).default([]),
});

export type IndicatorAst = z.infer<typeof indicatorAstSchema>;

const strategyPredicateSchema = z.object({
  left: identifier,
  operator: z.enum([">", ">=", "<", "<=", "CROSS_ABOVE", "CROSS_BELOW"]),
  right: z.union([z.number().finite(), identifier]),
});

export const strategyDslSchema = z.object({
  version: z.literal(1),
  timeframe: z.string().trim().min(1).max(12),
  entry: z.object({ all: z.array(strategyPredicateSchema).min(1).max(20) }),
  exit: z.object({ any: z.array(strategyPredicateSchema).min(1).max(20) }).optional(),
  risk: z.object({
    stopLoss: z.string().trim().min(1).max(120),
    takeProfit: z.string().trim().min(1).max(120),
    maxRiskPercent: z.number().finite().positive().max(100).optional(),
  }),
});

export type StrategyDsl = z.infer<typeof strategyDslSchema>;

export const alertRuleSchema = z.object({
  symbol: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_]+$/u),
  timeframe: z.string().trim().min(1).max(12),
  conditions: z.array(z.object({
    field: identifier,
    operator: z.enum([">", ">=", "<", "<=", "=="]),
    value: z.number().finite(),
  })).min(1).max(12),
  trigger: z.literal("bar_close"),
});

export type AlertRule = z.infer<typeof alertRuleSchema>;

/**
 * Validation is intentionally stricter than parsing. Unknown expression kinds,
 * unsupported calls and oversized ASTs never reach execution. The AST schema
 * is the capability boundary; arbitrary strings such as a user's plot label
 * are not scanned as executable code.
 */
export function validateIndicatorAst(value: unknown): IndicatorAst {
  const parsed = indicatorAstSchema.parse(value);
  const serialized = JSON.stringify(parsed);
  if (serialized.length > 24_000) throw new Error("INDICATOR_AST_TOO_LARGE");
  return parsed;
}

export function validateScannerDsl(value: unknown): ScannerDsl {
  return scannerDslSchema.parse(value);
}

export function validateStrategyDsl(value: unknown): StrategyDsl {
  return strategyDslSchema.parse(value);
}

export function validateAlertRule(value: unknown): AlertRule {
  return alertRuleSchema.parse(value);
}
