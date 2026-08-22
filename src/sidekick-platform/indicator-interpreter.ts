import { validateIndicatorAst, type IndicatorAst } from "./dsl";

export interface IndicatorInterpreterInput {
  open: readonly number[];
  high: readonly number[];
  low: readonly number[];
  close: readonly number[];
  volume: readonly number[];
  indicators?: Readonly<Record<string, readonly (number | undefined)[]>>;
}

const MAX_SERIES_LENGTH = 2_000;
const MAX_EVALUATION_DEPTH = 32;

function finite(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? value : Number.NaN;
}

function rolling(values: readonly number[], period: number, mode: "SMA" | "EMA"): number[] {
  const result = Array<number>(values.length).fill(Number.NaN);
  if (period < 1) return result;
  let sum = 0;
  let previous = Number.NaN;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!Number.isFinite(value)) { sum = 0; previous = Number.NaN; continue; }
    sum += value;
    if (index >= period) sum -= values[index - period]!;
    if (index + 1 < period) continue;
    if (mode === "SMA") result[index] = sum / period;
    else {
      const alpha = 2 / (period + 1);
      previous = Number.isFinite(previous) ? previous + alpha * (value - previous) : sum / period;
      result[index] = previous;
    }
  }
  return result;
}

function rsi(values: readonly number[], period: number): number[] {
  const result = Array<number>(values.length).fill(Number.NaN);
  let gains = 0;
  let losses = 0;
  for (let index = 1; index < values.length; index += 1) {
    const change = values[index]! - values[index - 1]!;
    gains += Math.max(0, change);
    losses += Math.max(0, -change);
    if (index > period) {
      const previousChange = values[index - period]! - values[index - period - 1]!;
      gains -= Math.max(0, previousChange);
      losses -= Math.max(0, -previousChange);
    }
    if (index >= period) result[index] = losses === 0 ? 100 : 100 - 100 / (1 + gains / losses);
  }
  return result;
}

function atr(input: IndicatorInterpreterInput, period: number): number[] {
  const trueRanges = input.close.map((close, index) => {
    if (index === 0) return input.high[index]! - input.low[index]!;
    return Math.max(input.high[index]! - input.low[index]!, Math.abs(input.high[index]! - input.close[index - 1]!), Math.abs(input.low[index]! - input.close[index - 1]!));
  });
  return rolling(trueRanges, period, "SMA");
}

function evaluateExpression(expression: any, input: IndicatorInterpreterInput, length: number, depth: number): number[] {
  if (depth > MAX_EVALUATION_DEPTH) throw new Error("INDICATOR_AST_TOO_DEEP");
  if (expression.kind === "number") return Array(length).fill(expression.value);
  if (expression.kind === "series") return [...input[expression.name as keyof IndicatorInterpreterInput] as readonly number[]];
  if (expression.kind === "indicator") {
    const existing = input.indicators?.[`${expression.name}${expression.period}`];
    if (existing) return existing.map(finite);
    if (expression.name === "SMA" || expression.name === "EMA") return rolling(input.close, expression.period, expression.name);
    if (expression.name === "RSI") return rsi(input.close, expression.period);
    if (expression.name === "ATR") return atr(input, expression.period);
    if (expression.name === "MACD") {
      const fast = rolling(input.close, Math.max(2, expression.period), "EMA");
      const slow = rolling(input.close, Math.max(expression.period + 1, expression.period * 2), "EMA");
      return fast.map((value, index) => Number.isFinite(value) && Number.isFinite(slow[index]) ? value - slow[index]! : Number.NaN);
    }
  }
  if (expression.kind === "binary") {
    const left = evaluateExpression(expression.left, input, length, depth + 1);
    const right = evaluateExpression(expression.right, input, length, depth + 1);
    return left.map((value, index) => {
      const other = right[index]!;
      if (!Number.isFinite(value) || !Number.isFinite(other)) return Number.NaN;
      switch (expression.operator) {
        case "+": return value + other;
        case "-": return value - other;
        case "*": return value * other;
        case "/": return other === 0 ? Number.NaN : value / other;
        case ">": return value > other ? 1 : 0;
        case ">=": return value >= other ? 1 : 0;
        case "<": return value < other ? 1 : 0;
        case "<=": return value <= other ? 1 : 0;
      }
    });
  }
  if (expression.kind === "call") {
    const args = expression.args.map((arg: unknown) => evaluateExpression(arg, input, length, depth + 1));
    return Array.from({ length }, (_, index) => {
      const values = args.map((arg) => arg[index]!);
      if (expression.name === "abs") return Number.isFinite(values[0]) ? Math.abs(values[0]!) : Number.NaN;
      if (expression.name === "max") return values.every(Number.isFinite) ? Math.max(...values) : Number.NaN;
      if (expression.name === "min") return values.every(Number.isFinite) ? Math.min(...values) : Number.NaN;
      return Number.isFinite(values[0]) && values[0] !== 0 ? values[1] ?? Number.NaN : values[2] ?? Number.NaN;
    });
  }
  throw new Error("INDICATOR_AST_UNSUPPORTED");
}

/** Executes the validated, data-only AST without eval or access to host APIs. */
export function evaluateIndicatorAst(astValue: unknown, input: IndicatorInterpreterInput): readonly number[] {
  const ast: IndicatorAst = validateIndicatorAst(astValue);
  const lengths = [input.open.length, input.high.length, input.low.length, input.close.length, input.volume.length];
  const length = lengths[0] ?? 0;
  if (!length || length > MAX_SERIES_LENGTH || lengths.some((item) => item !== length)) throw new Error("INDICATOR_SERIES_INVALID");
  return evaluateExpression(ast.expression, input, length, 0);
}

