import { describe, expect, it, vi } from "vitest";
import { SafeRendererPresentationBridge } from "./renderer-presentation-bridge";

describe("SafeRendererPresentationBridge", () => {
  it("applies and resets object-specific renderer handles", () => {
    const handle = { emphasize: vi.fn(), dim: vi.fn(), reset: vi.fn() };
    const bridge = new SafeRendererPresentationBridge(new Map([["fib:1", handle]]));
    expect(bridge.emphasize("fib:1")).toBe(true);
    expect(bridge.dim("fib:1")).toBe(true);
    bridge.reset();
    expect(handle.emphasize).toHaveBeenCalledOnce();
    expect(handle.dim).toHaveBeenCalledOnce();
    expect(handle.reset).toHaveBeenCalledOnce();
  });
  it("reports unsupported IDs without mutating renderers", () => {
    const bridge = new SafeRendererPresentationBridge(new Map());
    expect(bridge.emphasize("missing")).toBe(false);
    expect(bridge.diagnostics()).toEqual(["No renderer handle: missing"]);
  });
  it("contains renderer failures and reports diagnostics", () => {
    const bridge = new SafeRendererPresentationBridge(new Map([["bad", { emphasize: () => { throw new Error("boom"); }, dim: vi.fn(), reset: vi.fn() }]]));
    expect(bridge.emphasize("bad")).toBe(false);
    expect(bridge.diagnostics()).toEqual(["Renderer emphasize failed: bad (boom)"]);
  });
});
