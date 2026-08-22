import { describe, expect, it } from "vitest";
import { patchLegacyRuntime } from "./legacy-runtime-patch";

const fixture =
  'const ma="/binance-api",Mm={},jt=[{symbol:"BTCUSDT"}];'
  + 'async function Lm(e){const r=`${e==="XAUUSDT"?"/binance-futures-api":ma}/klines?symbol=${e}`;return r;}'
  + "const symbols=jt.map(T=>T.symbol);";

describe("legacy Futures runtime patch", () => {
  it("routes market data to Futures, injects the full universe and caps the marquee", () => {
    const patched = patchLegacyRuntime(fixture);

    expect(patched).toContain('https://fapi.binance.com/fapi/v1');
    expect(patched).toContain(':"/binance-futures-api",Mm=');
    expect(patched).toContain("globalThis.__PTKT_FUTURES_PAIRS__");
    expect(patched).toContain("jt.slice(0,12).map(T=>T.symbol)");
    expect(patched).toContain("const r=`${ma}/klines?symbol=${e}`;return r;}");
    expect(patched).not.toContain(
      'e==="XAUUSDT"?"/binance-futures-api":ma',
    );
    expect(patched).not.toContain('const ma="/binance-api"');
  });

  it("fails loudly when the preserved bundle shape changes", () => {
    expect(() => patchLegacyRuntime("export {};")).toThrow(
      "LEGACY_FUTURES_API_TOKEN_NOT_FOUND",
    );
  });
});
