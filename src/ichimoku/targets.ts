import type { IchimokuCandle, IchimokuResult, TargetZone, Bias, InvalidationLevel, PathSegment, Scenario } from "./types";

export interface ConfluenceLevel { readonly id: string; readonly source: string; readonly family: string; readonly priceMin: number; readonly priceMax: number; readonly strength: number; readonly timeframe?: string; }
export function clusterLevels(levels: readonly ConfluenceLevel[], tolerance: number): TargetZone[] {
  const sorted = [...levels].sort((a, b) => a.priceMin - b.priceMin); const clusters: ConfluenceLevel[][] = [];
  for (const level of sorted) { const last = clusters.at(-1); if (!last || level.priceMin - Math.max(...last.map((item) => item.priceMax)) > tolerance) clusters.push([level]); else last.push(level); }
  return clusters.map((cluster, index) => { const priceMin = Math.min(...cluster.map((item) => item.priceMin)); const priceMax = Math.max(...cluster.map((item) => item.priceMax)); return { id: `target-${index + 1}`, priceMin, priceMax, representativePrice: (priceMin + priceMax) / 2, distancePercent: 0, confluences: cluster.map((item) => `${item.source}${item.timeframe ? ` ${item.timeframe}` : ""}`) }; });
}
export function buildPath(currentPrice: number, targets: readonly TargetZone[], levels: readonly ConfluenceLevel[]): PathSegment[] {
  const sorted = [...targets].sort((a, b) => Math.abs(a.representativePrice - currentPrice) - Math.abs(b.representativePrice - currentPrice));
  let fromPrice = currentPrice;
  return sorted.map((target) => {
    const lo = Math.min(fromPrice, target.representativePrice);
    const hi = Math.max(fromPrice, target.representativePrice);
    const obstacles = levels.filter((level) => level.priceMax >= lo && level.priceMin <= hi);
    const segment: PathSegment = {
      fromPrice,
      toPrice: target.representativePrice,
      obstacleDensity: obstacles.length,
      expectedSpeed: obstacles.length > 3 ? "SLOW" : obstacles.length ? "NORMAL" : "FAST",
      obstacles: obstacles.map((level) => `${level.source}${level.timeframe ? ` ${level.timeframe}` : ""}`),
      likelyBehavior: obstacles.length > 3 ? "REACTION" : "IMPULSE",
    };
    fromPrice = target.representativePrice;
    return segment;
  });
}
export function buildScenarios(bias: Bias, targets: readonly TargetZone[], invalidations: readonly InvalidationLevel[], path: readonly PathSegment[], confidence: number): [Scenario, Scenario, Scenario] { return [
  { type: "PRIMARY", direction: bias, confidenceScore: confidence, targets, path, narrative: "Cấu trúc hiện tại làm tăng xác suất kịch bản chính tiếp diễn." },
  { type: "ALTERNATIVE", direction: "NEUTRAL", confidenceScore: Math.max(0, 100 - confidence), targets, path: [], narrative: "Giá có thể tích lũy hoặc phản ứng trước vùng mục tiêu." },
  { type: "FAILURE", direction: bias === "BULLISH" ? "BEARISH" : bias === "BEARISH" ? "BULLISH" : "NEUTRAL", confidenceScore: Math.max(0, 100 - confidence), targets: [], path: [], narrative: `Kịch bản thất bại khi chạm mức ${invalidations.at(-1)?.price ?? "vô hiệu hóa"}.` },
 ]; }
