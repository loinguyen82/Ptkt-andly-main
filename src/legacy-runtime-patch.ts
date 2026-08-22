export const LEGACY_ASSET_PATH = "/assets/index-XM9iApbK-clean.js";

const FUTURES_API_TOKEN = 'const ma="/binance-api",Mm=';
const FUTURES_SYMBOL_ROUTE_TOKEN = 'e==="XAUUSDT"?"/binance-futures-api":ma';
const PAIR_LIST_TOKEN = ',jt=[{symbol:"BTCUSDT"';
const MARQUEE_SYMBOLS_TOKEN = "jt.map(T=>T.symbol)";
const FUTURES_API_EXPRESSION =
  'const ma=globalThis.location?.hostname?.endsWith(".netlify.app")'
  + '?"' + "https://fapi.binance.com/fapi/v1" + '"'
  + ':"' + "/binance-futures-api" + '",Mm=';

/**
 * Adapts the preserved production runtime without editing the minified asset.
 *
 * The pair selector receives the complete active Futures universe, while the
 * continuously animated ticker stays intentionally small to avoid creating
 * more than a thousand duplicate DOM nodes.
 */
export function patchLegacyRuntime(source: string): string {
  if (!source.includes(FUTURES_API_TOKEN)) {
    throw new Error("LEGACY_FUTURES_API_TOKEN_NOT_FOUND");
  }
  if (!source.includes(FUTURES_SYMBOL_ROUTE_TOKEN)) {
    throw new Error("LEGACY_FUTURES_SYMBOL_ROUTE_TOKEN_NOT_FOUND");
  }
  if (!source.includes(PAIR_LIST_TOKEN)) {
    throw new Error("LEGACY_PAIR_LIST_TOKEN_NOT_FOUND");
  }
  if (!source.includes(MARQUEE_SYMBOLS_TOKEN)) {
    throw new Error("LEGACY_MARQUEE_SYMBOLS_TOKEN_NOT_FOUND");
  }

  return source
    .replace(FUTURES_API_TOKEN, FUTURES_API_EXPRESSION)
    .replace(FUTURES_SYMBOL_ROUTE_TOKEN, "ma")
    .replace(
      PAIR_LIST_TOKEN,
      ',jt=globalThis.__PTKT_FUTURES_PAIRS__?.length'
        + '?globalThis.__PTKT_FUTURES_PAIRS__:[{symbol:"BTCUSDT"',
    )
    .replace(MARQUEE_SYMBOLS_TOKEN, "jt.slice(0,12).map(T=>T.symbol)")
    .concat(`\n//# sourceURL=${LEGACY_ASSET_PATH}?futures-runtime\n`);
}
