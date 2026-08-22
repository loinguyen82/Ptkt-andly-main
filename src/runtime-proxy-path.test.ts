import { afterEach, describe, expect, it } from "vitest";
import { resolveRuntimeProxyPath } from "./runtime-proxy-path";

const originalLocation = globalThis.location;

function setHostname(hostname: string) {
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: { hostname },
  });
}

describe("runtime proxy path", () => {
  afterEach(() => {
    if (originalLocation) {
      Object.defineProperty(globalThis, "location", {
        configurable: true,
        value: originalLocation,
      });
    } else {
      Reflect.deleteProperty(globalThis, "location");
    }
  });

  it("keeps the same-origin route when there is no browser location", () => {
    Reflect.deleteProperty(globalThis, "location");

    expect(resolveRuntimeProxyPath("/binance-futures-api")).toBe(
      "/binance-futures-api",
    );
  });

  it.each(["localhost", "127.0.0.1", "192.168.0.100"])(
    "keeps the Vite dev proxy on %s",
    (hostname) => {
      setHostname(hostname);

      expect(resolveRuntimeProxyPath("/binance-futures-api")).toBe(
        "/binance-futures-api",
      );
      expect(resolveRuntimeProxyPath("/binance-api")).toBe("/binance-api");
    },
  );

  // Cloudflare answers 403 and Netlify 451 for these routes, so the browser
  // must address Binance directly once deployed.
  it.each([
    "ptkt-andly.pages.dev",
    "ptkt-andly-live-20260731.netlify.app",
  ])("calls Binance directly on %s", (hostname) => {
    setHostname(hostname);

    expect(resolveRuntimeProxyPath("/binance-futures-api")).toBe(
      "https://fapi.binance.com/fapi/v1",
    );
    expect(resolveRuntimeProxyPath("/binance-api")).toBe(
      "https://data-api.binance.vision/api/v3",
    );
  });

  it("leaves unknown routes untouched in production", () => {
    setHostname("ptkt-andly.pages.dev");

    expect(resolveRuntimeProxyPath("/some-other-api")).toBe("/some-other-api");
  });
});
