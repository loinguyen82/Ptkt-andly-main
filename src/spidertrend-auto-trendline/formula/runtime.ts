import type { TrendlineFeatures } from "../types.js";

type Token = { type: "number" | "identifier" | "operator" | "lparen" | "rparen" | "comma" | "eof"; value: string };

const functions: Record<string, (...args: number[]) => number> = {
  abs: Math.abs,
  max: (...a) => Math.max(...a),
  min: (...a) => Math.min(...a),
  pow: Math.pow,
  sqrt: Math.sqrt,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round
};

function normalize(source: string): string {
  return source.replace(/Math\.max/g, "max").replace(/Math\.min/g, "min");
}

function tokenize(source: string): Token[] {
  const s = normalize(source);
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i + 1;
      while (j < s.length && /[0-9.eE+-]/.test(s[j]!)) {
        const segment = s.slice(i, j + 1);
        if (!Number.isFinite(Number(segment)) && !/[eE][+-]?$/.test(segment)) break;
        j++;
      }
      const value = s.slice(i, j);
      if (!Number.isFinite(Number(value))) throw new Error(`Invalid number: ${value}`);
      out.push({ type: "number", value }); i = j; continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < s.length && /[A-Za-z0-9_]/.test(s[j]!)) j++;
      out.push({ type: "identifier", value: s.slice(i, j) }); i = j; continue;
    }
    if ("+-*/^".includes(ch)) out.push({ type: "operator", value: ch });
    else if (ch === "(") out.push({ type: "lparen", value: ch });
    else if (ch === ")") out.push({ type: "rparen", value: ch });
    else if (ch === ",") out.push({ type: "comma", value: ch });
    else throw new Error(`Unsupported token: ${ch}`);
    i++;
  }
  out.push({ type: "eof", value: "" });
  return out;
}

class Parser {
  private index = 0;
  constructor(private readonly tokens: Token[], private readonly scope: Record<string, number>) {}
  private peek(): Token { return this.tokens[this.index]!; }
  private next(): Token { return this.tokens[this.index++]!; }
  parse(): number {
    const value = this.expression(0);
    if (this.peek().type !== "eof") throw new Error("Unexpected trailing input");
    return value;
  }
  private expression(minPrec: number): number {
    let left = this.unary();
    while (this.peek().type === "operator") {
      const op = this.peek().value;
      const prec = op === "+" || op === "-" ? 1 : op === "*" || op === "/" ? 2 : 3;
      if (prec < minPrec) break;
      this.next();
      const right = this.expression(op === "^" ? prec : prec + 1);
      left = op === "+" ? left + right : op === "-" ? left - right : op === "*" ? left * right : op === "/" ? left / right : Math.pow(left, right);
    }
    return left;
  }
  private unary(): number {
    if (this.peek().type === "operator" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.next().value;
      const value = this.unary();
      return op === "-" ? -value : value;
    }
    return this.primary();
  }
  private primary(): number {
    const token = this.next();
    if (token.type === "number") return Number(token.value);
    if (token.type === "lparen") {
      const value = this.expression(0);
      if (this.next().type !== "rparen") throw new Error("Expected )");
      return value;
    }
    if (token.type === "identifier") {
      if (this.peek().type === "lparen") {
        this.next();
        const args: number[] = [];
        if (this.peek().type !== "rparen") {
          while (true) {
            args.push(this.expression(0));
            if (this.peek().type === "comma") { this.next(); continue; }
            break;
          }
        }
        if (this.next().type !== "rparen") throw new Error("Expected ) after function args");
        const fn = functions[token.value];
        if (!fn) throw new Error(`Function not allowed: ${token.value}`);
        return fn(...args);
      }
      const value = this.scope[token.value];
      if (value === undefined) throw new Error(`Unknown variable: ${token.value}`);
      return value;
    }
    throw new Error(`Unexpected token: ${token.type}`);
  }
}

export function evaluateFormula(expression: string, features: TrendlineFeatures): number {
  const scope: Record<string, number> = {
    hits: features.hits,
    points: features.points,
    points2x: features.points2x,
    pointsHigh: features.pointsHigh,
    pointsLow: features.pointsLow,
    pointsHigh2x: features.pointsHigh2x,
    pointsLow2x: features.pointsLow2x,
    bounceUp: features.bounceUp,
    bounceDown: features.bounceDown,
    peaksUp: features.peaksUp,
    peaksDown: features.peaksDown,
    violations: features.violations,
    length: features.length,
    seriesLength: features.seriesLength,
    priceDev25: features.priceDev25,
    priceDev50: features.priceDev50,
    priceDev75: features.priceDev75
  };
  const value = new Parser(tokenize(expression), scope).parse();
  return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY;
}
