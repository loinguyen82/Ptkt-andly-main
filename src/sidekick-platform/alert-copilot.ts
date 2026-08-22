import { validateAlertRule, type AlertRule } from "./dsl";

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").replace(/đ/gu, "d").toUpperCase();
}

function numberToken(value: string): number {
  const normalized = value.replace(",", ".").toUpperCase();
  const numeric = Number(normalized.replace(/K$/u, ""));
  return normalized.endsWith("K") ? numeric * 1_000 : numeric;
}

function market(message: string, fallbackSymbol: string, fallbackTimeframe: string): { symbol: string; timeframe: string } {
  const normalized = normalize(message);
  const text = normalized.replace(/\s+/gu, "");
  const symbol = /(?:^|\s)([A-Z0-9]{2,20})(?:\/)?(?:USDT|USDC|BUSD)(?=\s|$)/u.exec(normalized)?.[1];
  const timeframe = /\b(?:M1|M5|M15|M30|H1|H2|H4|H6|H8|H12|D1|W1|1M|5M|15M|30M|1H|2H|4H|6H|8H|12H|1D|1W)\b/u.exec(normalized)?.[0];
  const aliases: Record<string, string> = { M1: "1M", M5: "5M", M15: "15M", M30: "30M", H1: "1H", H2: "2H", H4: "4H", H6: "6H", H8: "8H", H12: "12H", D1: "1D", W1: "1W" };
  return { symbol: symbol ? `${symbol}USDT` : fallbackSymbol, timeframe: aliases[timeframe ?? ""] ?? timeframe ?? fallbackTimeframe };
}

/** Parses only deterministic bar-close alert conditions; ambiguous prompts return null. */
export function buildAlertRuleFromMessage(message: string, fallbackSymbol: string, fallbackTimeframe: string): AlertRule | null {
  const text = normalize(message);
  const { symbol, timeframe } = market(message, fallbackSymbol, fallbackTimeframe);
  const conditions: AlertRule["conditions"] = [];
  const close = /(?:CLOSE|DONG\s+NEN|GIA)\s*(?:TREN|LON\s+HON|>|VUOT)\s*([0-9]+(?:[.,][0-9]+)?K?)/u.exec(text);
  if (close) conditions.push({ field: "CLOSE", operator: ">", value: numberToken(close[1]) });
  const closeBelow = /(?:CLOSE|DONG\s+NEN|GIA)\s*(?:DUOI|NHO\s+HON|<)\s*([0-9]+(?:[.,][0-9]+)?K?)/u.exec(text);
  if (closeBelow) conditions.push({ field: "CLOSE", operator: "<", value: numberToken(closeBelow[1]) });
  const rsi = /RSI\s*(?:14)?\s*(>|<|TREN|DUOI)\s*([0-9]+(?:[.,][0-9]+)?)/u.exec(text);
  if (rsi) conditions.push({ field: "RSI14", operator: rsi[1] === "<" || rsi[1] === "DUOI" ? "<" : ">", value: numberToken(rsi[2]) });
  if (!conditions.length || !symbol || !timeframe) return null;
  try { return validateAlertRule({ symbol, timeframe, conditions, trigger: "bar_close" }); } catch { return null; }
}
