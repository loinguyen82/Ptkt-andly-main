import type { FormulaContext } from "./types.js";

type Token =
  | { type: "number"; value: number }
  | { type: "identifier"; value: string }
  | { type: "operator"; value: string }
  | { type: "paren"; value: "(" | ")" }
  | { type: "comma" };

type AstNode =
  | { kind: "number"; value: number }
  | { kind: "variable"; name: keyof FormulaContext }
  | { kind: "unary"; operator: "+" | "-"; operand: AstNode }
  | { kind: "binary"; operator: "+" | "-" | "*" | "/" | "^"; left: AstNode; right: AstNode }
  | { kind: "call"; name: "abs" | "min" | "max" | "sqrt" | "log"; args: AstNode[] };

const variables = new Set<keyof FormulaContext>([
  "length",
  "seriesLength",
  "hits",
  "points",
  "points2x",
  "bounceUp",
  "bounceDown",
  "peaksUp",
  "peaksDown",
  "violations",
  "priceDev25",
  "priceDev50",
  "priceDev75",
]);

function tokenize(expression: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expression.length) {
    const char = expression[i]!;
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(char)) {
      let j = i + 1;
      while (j < expression.length && /[0-9.eE+-]/.test(expression[j]!)) {
        const candidate = expression.slice(i, j + 1);
        if (!Number.isFinite(Number(candidate)) && !/[eE][+-]?$/.test(candidate)) break;
        j += 1;
      }
      const raw = expression.slice(i, j);
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error(`Invalid number: ${raw}`);
      tokens.push({ type: "number", value });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      let j = i + 1;
      while (j < expression.length && /[A-Za-z0-9_]/.test(expression[j]!)) j += 1;
      tokens.push({ type: "identifier", value: expression.slice(i, j) });
      i = j;
      continue;
    }
    if ("+-*/^".includes(char)) {
      tokens.push({ type: "operator", value: char });
      i += 1;
      continue;
    }
    if (char === "(" || char === ")") {
      tokens.push({ type: "paren", value: char });
      i += 1;
      continue;
    }
    if (char === ",") {
      tokens.push({ type: "comma" });
      i += 1;
      continue;
    }
    throw new Error(`Unexpected character '${char}' in formula`);
  }
  return tokens;
}

class Parser {
  private index = 0;

  public constructor(private readonly tokens: readonly Token[]) {}

  public parse(): AstNode {
    const node = this.parseAdditive();
    if (this.index !== this.tokens.length) throw new Error("Unexpected trailing formula tokens");
    return node;
  }

  private current(): Token | undefined {
    return this.tokens[this.index];
  }

  private consume(): Token {
    const token = this.tokens[this.index];
    if (!token) throw new Error("Unexpected end of formula");
    this.index += 1;
    return token;
  }

  private parseAdditive(): AstNode {
    let node = this.parseMultiplicative();
    while (this.current()?.type === "operator" && ["+", "-"].includes((this.current() as { value: string }).value)) {
      const operator = (this.consume() as { value: "+" | "-" }).value;
      node = { kind: "binary", operator, left: node, right: this.parseMultiplicative() };
    }
    return node;
  }

  private parseMultiplicative(): AstNode {
    let node = this.parsePower();
    while (this.current()?.type === "operator" && ["*", "/"].includes((this.current() as { value: string }).value)) {
      const operator = (this.consume() as { value: "*" | "/" }).value;
      node = { kind: "binary", operator, left: node, right: this.parsePower() };
    }
    return node;
  }

  private parsePower(): AstNode {
    let node = this.parseUnary();
    if (this.current()?.type === "operator" && (this.current() as { value: string }).value === "^") {
      this.consume();
      node = { kind: "binary", operator: "^", left: node, right: this.parsePower() };
    }
    return node;
  }

  private parseUnary(): AstNode {
    if (this.current()?.type === "operator" && ["+", "-"].includes((this.current() as { value: string }).value)) {
      const operator = (this.consume() as { value: "+" | "-" }).value;
      return { kind: "unary", operator, operand: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): AstNode {
    const token = this.consume();
    if (token.type === "number") return { kind: "number", value: token.value };
    if (token.type === "paren" && token.value === "(") {
      const node = this.parseAdditive();
      const close = this.consume();
      if (close.type !== "paren" || close.value !== ")") throw new Error("Expected ')' in formula");
      return node;
    }
    if (token.type === "identifier") {
      if (this.current()?.type === "paren" && (this.current() as { value: string }).value === "(") {
        this.consume();
        const args: AstNode[] = [];
        if (!(this.current()?.type === "paren" && (this.current() as { value: string }).value === ")")) {
          while (true) {
            args.push(this.parseAdditive());
            if (this.current()?.type === "comma") {
              this.consume();
              continue;
            }
            break;
          }
        }
        const close = this.consume();
        if (close.type !== "paren" || close.value !== ")") throw new Error("Expected ')' after function arguments");
        if (!["abs", "min", "max", "sqrt", "log"].includes(token.value)) {
          throw new Error(`Unsupported function ${token.value}`);
        }
        return { kind: "call", name: token.value as AstNode & never, args } as AstNode;
      }
      if (!variables.has(token.value as keyof FormulaContext)) throw new Error(`Unknown formula variable ${token.value}`);
      return { kind: "variable", name: token.value as keyof FormulaContext };
    }
    throw new Error("Expected number, variable, function, or parenthesized expression");
  }
}

function evaluateAst(node: AstNode, context: FormulaContext): number {
  switch (node.kind) {
    case "number": return node.value;
    case "variable": return context[node.name];
    case "unary": {
      const value = evaluateAst(node.operand, context);
      return node.operator === "-" ? -value : value;
    }
    case "binary": {
      const left = evaluateAst(node.left, context);
      const right = evaluateAst(node.right, context);
      if (node.operator === "+") return left + right;
      if (node.operator === "-") return left - right;
      if (node.operator === "*") return left * right;
      if (node.operator === "/") return right === 0 ? Number.NEGATIVE_INFINITY : left / right;
      return left ** right;
    }
    case "call": {
      const args = node.args.map(arg => evaluateAst(arg, context));
      if (node.name === "abs") return Math.abs(args[0] ?? 0);
      if (node.name === "min") return Math.min(...args);
      if (node.name === "max") return Math.max(...args);
      if (node.name === "sqrt") return Math.sqrt(args[0] ?? 0);
      return Math.log(args[0] ?? 0);
    }
  }
}

const cache = new Map<string, AstNode>();

export function evaluateFormula(expression: string, context: FormulaContext): number {
  let ast = cache.get(expression);
  if (!ast) {
    ast = new Parser(tokenize(expression)).parse();
    cache.set(expression, ast);
  }
  const value = evaluateAst(ast, context);
  return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY;
}
