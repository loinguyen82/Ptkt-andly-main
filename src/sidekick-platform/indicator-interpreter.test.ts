import { describe, expect, it } from "vitest";
import { evaluateIndicatorAst } from "./indicator-interpreter";

describe("restricted indicator interpreter", () => {
  it("evaluates a validated expression without executing arbitrary code", () => {
    const values = evaluateIndicatorAst({
      version: 1,
      name: "close minus sma",
      expression: { kind: "binary", operator: "-", left: { kind: "series", name: "close" }, right: { kind: "indicator", name: "SMA", period: 2 } },
      plots: [{ name: "DELTA" }],
    }, { open: [1, 2, 3], high: [2, 3, 4], low: [0, 1, 2], close: [1, 2, 4], volume: [10, 10, 10] });
    expect(values[0]).toBeNaN();
    expect(values[2]).toBe(1);
  });

  it("rejects unsupported AST nodes", () => {
    expect(() => evaluateIndicatorAst({ version: 1, name: "unsafe", expression: { kind: "javascript", code: "fetch()" }, plots: [] }, { open: [1], high: [1], low: [1], close: [1], volume: [1] })).toThrow();
  });
});

