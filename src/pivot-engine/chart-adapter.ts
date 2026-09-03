import {
  LineStyle,
  type IPriceLine,
  type ISeriesApi,
} from "lightweight-charts";
import type { RendererPresentationHandle } from "@/presentation/renderer-presentation-bridge";
import type { PivotIndicatorSettings, PivotLevelKey, ProjectedPivotPoint } from "./types";

export interface PivotChartAdapter {
  mount(): void;
  update(points: readonly (ProjectedPivotPoint | null)[], settings: PivotIndicatorSettings): void;
  presentationHandles(): ReadonlyMap<string, RendererPresentationHandle>;
  setVisible(visible: boolean): void;
  destroy(): void;
}

const LEVEL_KEYS: readonly PivotLevelKey[] = ["p", "r1", "r2", "r3", "r4", "s1", "s2", "s3", "s4"];
const PLAIN_LEVEL_TITLES: Readonly<Record<PivotLevelKey, string>> = {
  p: "Cân bằng",
  r1: "Kháng cự gần",
  r2: "Kháng cự tiếp",
  r3: "Kháng cự xa",
  r4: "Kháng cự cực xa",
  s1: "Hỗ trợ gần",
  s2: "Hỗ trợ tiếp",
  s3: "Hỗ trợ xa",
  s4: "Hỗ trợ cực xa",
};
function chartLineStyle(style: PivotIndicatorSettings["lineStyle"]): LineStyle { if (style === "dashed") return LineStyle.Dashed; if (style === "dotted") return LineStyle.Dotted; return LineStyle.Solid; }
function showKeyFor(key: PivotLevelKey): keyof PivotIndicatorSettings { return `show${key[0].toUpperCase()}${key.slice(1)}` as keyof PivotIndicatorSettings; }

export function createPivotChartAdapter(candleSeries: ISeriesApi<"Candlestick">): PivotChartAdapter {
  const priceLines = new Map<PivotLevelKey, IPriceLine>();
  const handles = new Map<string, RendererPresentationHandle>();
  let mounted = false;
  let chartVisible = true;
  let priceLabelsVisible = true;
  const removePriceLine = (key: PivotLevelKey) => { const line = priceLines.get(key); if (!line) return; candleSeries.removePriceLine(line); priceLines.delete(key); };
  return {
    mount() { mounted = true; },
    update(points, settings) {
      handles.clear();
      priceLabelsVisible = settings.showPriceLabels;
      // Price lines represent the current effective Pivot period only. A null
      // tail means the latest chart period has no valid Pivot reference, so do
      // not fall back to an older non-null projection and present stale levels
      // as if they were still current.
      const currentPoint = points.at(-1) ?? undefined;
      if (!currentPoint) {
        for (const key of LEVEL_KEYS) removePriceLine(key);
        return;
      }
      for (const key of LEVEL_KEYS) {
        const price = currentPoint[key];
        const hasPrice = typeof price === "number" && Number.isFinite(price);
        const visible = chartVisible && settings.enabled && Boolean(settings[showKeyFor(key)]) && hasPrice;
        if (!visible || !hasPrice) { removePriceLine(key); continue; }
        const options = { price, color: settings.colors[key], lineWidth: settings.lineWidth, lineStyle: chartLineStyle(settings.lineStyle), lineVisible: true, axisLabelVisible: settings.showPriceLabels, title: settings.showPriceLabels ? PLAIN_LEVEL_TITLES[key] : "" };
        const existing = priceLines.get(key);
        const line = existing ?? (mounted ? candleSeries.createPriceLine(options) : undefined);
        if (existing) existing.applyOptions(options);
        else if (line) priceLines.set(key, line);
        if (line) handles.set(`pivot:${currentPoint.effectivePeriodId}:${key}`, { emphasize: () => line.applyOptions({ color: "#fef3c7", lineWidth: 4 }), dim: () => line.applyOptions({ color: "#5b4a2d", lineWidth: 1 }), reset: () => line.applyOptions(options) });
      }
    },
    presentationHandles() { return new Map(handles); },
    setVisible(visible) { chartVisible = visible; for (const line of priceLines.values()) line.applyOptions({ lineVisible: visible, axisLabelVisible: visible && priceLabelsVisible }); },
    destroy() { handles.clear(); for (const key of LEVEL_KEYS) removePriceLine(key); mounted = false; },
  };
}
