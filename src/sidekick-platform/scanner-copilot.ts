import { validateScannerDsl, type ScannerDsl } from "./dsl";

export interface ScannerResultSnapshot {
  symbol: string;
  timeframe: string;
  score: number;
  type: "LONG" | "SHORT";
  price: number;
  distancePercent: number;
  touches: number;
  confirmedReactions: number;
}

export interface ScannerCopilotPlan {
  dsl: ScannerDsl;
  direction?: "LONG" | "SHORT";
  unsupportedConditions: readonly string[];
  matches: readonly ScannerResultSnapshot[];
  status: "READY" | "NEEDS_SCAN" | "PARTIAL";
}

const timeframeAliases: Record<string, string> = { M1: "1M", M5: "5M", M15: "15M", M30: "30M", H1: "1H", H2: "2H", H4: "4H", H6: "6H", H8: "8H", H12: "12H", D1: "1D", W1: "1W" };

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").replace(/đ/gu, "d").toUpperCase();
}

function timeframeFrom(message: string, fallback: string): string {
  const token = /\b(?:M1|M5|M15|M30|H1|H2|H4|H6|H8|H12|D1|W1|1M|5M|15M|30M|1H|2H|4H|6H|8H|12H|1D|1W)\b/iu.exec(message)?.[0]?.toUpperCase();
  return timeframeAliases[token ?? ""] ?? token ?? fallback.toUpperCase();
}

function numeric(message: string, pattern: RegExp): number | undefined {
  const match = pattern.exec(message);
  const value = match?.[1] ? Number(match[1].replace(",", ".")) : NaN;
  return Number.isFinite(value) ? value : undefined;
}

function buildDsl(message: string, fallbackTimeframe: string): { dsl: ScannerDsl; direction?: "LONG" | "SHORT"; unsupportedConditions: string[] } {
  const text = normalize(message);
  const conditions: ScannerDsl["conditions"] = [];
  const unsupportedConditions: string[] = [];
  const ema = /(?:BREAKOUT|CROSS(?:\s+ABOVE)?|VUOT\s+LEN|VUOT)\s+(?:EMA\s*)?(\d{1,3})/u.exec(text)?.[1];
  if (ema) {
    conditions.push({ type: "cross_above", left: "CLOSE", right: `EMA${ema}` });
    unsupportedConditions.push(`Breakout EMA${ema} đã được lưu trong DSL nhưng chưa thể kiểm chứng từ kết quả scanner trendline hiện có.`);
  }
  const breakdownEma = /(?:BREAKDOWN|CROSS\s+BELOW|THUNG\s+XUONG)\s+(?:EMA\s*)?(\d{1,3})/u.exec(text)?.[1];
  if (breakdownEma) {
    conditions.push({ type: "cross_below", left: "CLOSE", right: `EMA${breakdownEma}` });
    unsupportedConditions.push(`Breakdown EMA${breakdownEma} đã được lưu trong DSL nhưng chưa thể kiểm chứng từ kết quả scanner trendline hiện có.`);
  }
  const rsiBelow = numeric(text, /(?:RSI\s*(?:14)?|RSI)\s*(?:<|DUOI|UNDER|BELOW)\s*(\d+(?:[.,]\d+)?)/u);
  if (rsiBelow !== undefined) {
    conditions.push({ type: "less_than", left: "RSI14", right: rsiBelow });
    unsupportedConditions.push(`RSI14 < ${rsiBelow} đã được lưu trong DSL nhưng chưa thể kiểm chứng từ kết quả scanner trendline hiện có.`);
  }
  const rsiAbove = numeric(text, /(?:RSI\s*(?:14)?|RSI)\s*(?:>|TREN|ABOVE|OVER)\s*(\d+(?:[.,]\d+)?)/u);
  if (rsiAbove !== undefined) {
    conditions.push({ type: "greater_than", left: "RSI14", right: rsiAbove });
    unsupportedConditions.push(`RSI14 > ${rsiAbove} đã được lưu trong DSL nhưng chưa thể kiểm chứng từ kết quả scanner trendline hiện có.`);
  }
  const volumeMultiplier = numeric(text, /(?:VOLUME|KHOI LUONG)\s*(?:GAP|X|>=|>)\s*(\d+(?:[.,]\d+)?)/u);
  if (volumeMultiplier !== undefined) {
    conditions.push({ type: "greater_than", left: "VOLUME", right: "SMA_VOLUME_20" });
    unsupportedConditions.push(`Volume ratio >= ${volumeMultiplier}x (scanner feed chưa gửi đủ volume series)`);
  }
  const score = numeric(text, /(?:SCORE|DIEM|CHAT LUONG)\s*(?:>|TREN|ABOVE)\s*(\d+(?:[.,]\d+)?)/u);
  if (score !== undefined) conditions.push({ type: "greater_than", left: "SCORE", right: score });
  const direction = /\b(?:SHORT|SELL|BAN|BEARISH|GIAM)\b/u.test(text) ? "SHORT" : /\b(?:LONG|BUY|MUA|BULLISH|TANG)\b/u.test(text) ? "LONG" : undefined;
  if (conditions.length === 0) {
    conditions.push({ type: "greater_than", left: "SCORE", right: 60 });
    unsupportedConditions.push("Không nhận diện được điều kiện cụ thể; dùng score >= 60 làm bộ lọc an toàn.");
  }
  return { dsl: validateScannerDsl({ timeframe: timeframeFrom(message, fallbackTimeframe), universe: "BINANCE_USDT_M", conditions, resultLimit: 50 }), direction, unsupportedConditions };
}

function validResult(value: ScannerResultSnapshot): boolean {
  return Boolean(value.symbol && value.timeframe && Number.isFinite(value.score) && Number.isFinite(value.price) && value.price > 0);
}

export function buildScannerCopilotPlan(message: string, fallbackTimeframe: string, results: readonly ScannerResultSnapshot[] = []): ScannerCopilotPlan {
  const parsed = buildDsl(message, fallbackTimeframe);
  const source = results.filter(validResult);
  const filtered = source
    .filter((result) => result.timeframe.toUpperCase() === parsed.dsl.timeframe)
    .filter((result) => !parsed.direction || result.type === parsed.direction)
    .filter((result) => parsed.dsl.conditions.every((condition) => condition.left !== "SCORE" || condition.type !== "greater_than" || result.score > Number(condition.right)))
    .sort((left, right) => right.score - left.score || left.distancePercent - right.distancePercent)
    .slice(0, parsed.dsl.resultLimit);
  return {
    dsl: parsed.dsl,
    ...(parsed.direction ? { direction: parsed.direction } : {}),
    unsupportedConditions: parsed.unsupportedConditions,
    matches: filtered,
    status: source.length === 0 ? "NEEDS_SCAN" : parsed.unsupportedConditions.length ? "PARTIAL" : "READY",
  };
}
