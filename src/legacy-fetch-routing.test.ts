import { afterEach, describe, expect, it } from "vitest";
import {
  rewriteLegacySpotRequestToFutures,
  shouldRouteLegacySpotRequestToFutures,
} from "./legacy-fetch-routing";

const originalLocation = globalThis.location;

describe("legacy fetch routing", () => {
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

  it("reroutes futures symbols away from the legacy spot klines path", () => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: {
        origin: "https://ptkt-andly-main-20260730.netlify.app",
        hostname: "ptkt-andly-main-20260730.netlify.app",
      },
    });

    const requestUrl = "/binance-api/klines?symbol=XAUUSDT&interval=4h&limit=100";

    expect(shouldRouteLegacySpotRequestToFutures(requestUrl, ["XAUUSDT"])).toBe(
      true,
    );
    expect(rewriteLegacySpotRequestToFutures(requestUrl, ["XAUUSDT"])).toBe(
      "https://fapi.binance.com/fapi/v1/klines?symbol=XAUUSDT&interval=4h&limit=100",
    );
  });

  it("reroutes the legacy bulk ticker call when a futures universe is loaded", () => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: {
        origin: "https://ptkt-andly-main-20260730.netlify.app",
        hostname: "ptkt-andly-main-20260730.netlify.app",
      },
    });

    const requestUrl = "/binance-api/ticker/24hr";

    expect(shouldRouteLegacySpotRequestToFutures(requestUrl, ["XAUUSDT"])).toBe(
      true,
    );
    expect(rewriteLegacySpotRequestToFutures(requestUrl, ["XAUUSDT"])).toBe(
      "https://fapi.binance.com/fapi/v1/ticker/24hr",
    );
  });

  it("leaves unrelated spot requests untouched", () => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: {
        origin: "https://ptkt-andly-main-20260730.netlify.app",
        hostname: "ptkt-andly-main-20260730.netlify.app",
      },
    });

    const requestUrl = "/binance-api/depth?symbol=BTCUSDT&limit=5";

    expect(shouldRouteLegacySpotRequestToFutures(requestUrl, ["XAUUSDT"])).toBe(
      false,
    );
    expect(rewriteLegacySpotRequestToFutures(requestUrl, ["XAUUSDT"])).toBe(
      requestUrl,
    );
  });
});
