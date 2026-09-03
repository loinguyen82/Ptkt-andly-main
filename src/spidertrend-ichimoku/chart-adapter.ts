import { LineSeries, LineStyle, type IChartApi, type UTCTimestamp } from "lightweight-charts";
import type { RendererPresentationHandle } from "@/presentation/renderer-presentation-bridge";
import { buildRenderModel } from "./ui/render-model.js";
import type { Candle, IchimokuAnalysisSnapshot } from "./types.js";
import { timeframeToMs } from "./mtf/timeframe.js";

export interface FullIchimokuChartAdapter { update(candles: readonly Candle[], snapshot: IchimokuAnalysisSnapshot | null): void; presentationHandles(): ReadonlyMap<string, RendererPresentationHandle>; destroy(): void; }
const styles = [
  { color: "#38bdf8", lineWidth: 1 as const }, { color: "#facc15", lineWidth: 1 as const }, { color: "#22c55e", lineWidth: 1 as const }, { color: "#ef4444", lineWidth: 1 as const }, { color: "#c084fc", lineWidth: 1 as const, lineStyle: LineStyle.Dotted },
];
export function createFullIchimokuChartAdapter(chart: IChartApi): FullIchimokuChartAdapter {
  const lines = styles.map((style) => chart.addSeries(LineSeries, { ...style, priceLineVisible: false, lastValueVisible: false }));
  const handles = new Map<string, RendererPresentationHandle>();
  return {
    update(candles, snapshot) {
      handles.clear(); lines.forEach((line, index) => { line.applyOptions(styles[index]); line.setData([]); });
      if (!snapshot) return;
      const model = buildRenderModel(snapshot);
      model.lines.forEach((item, lineIndex) => {
        const line = lines[lineIndex]; if (!line) return;
        line.setData(item.values.flatMap((value, index) => {
          if (value === undefined || candles.length === 0) return [];
          const candle = candles[index];
          const openTime = candle?.openTime ?? (
            candles[candles.length - 1]!.openTime +
            (index - candles.length + 1) * timeframeToMs(snapshot.timeframe)
          );
          return [{ time: Math.floor(openTime / 1_000) as UTCTimestamp, value }];
        }));
        const style = styles[lineIndex];
        handles.set(`ichimoku:${snapshot.timeframe}:${item.id[0]}${item.id.slice(1).toLowerCase()}`, { emphasize: () => line.applyOptions({ color: "#f8fafc", lineWidth: 3 }), dim: () => line.applyOptions({ color: "#475569", lineWidth: 1 }), reset: () => line.applyOptions(style) });
      });
      const spanA = lines[2];
      const spanB = lines[3];
      if (spanA && spanB) {
        handles.set(`ichimoku:${snapshot.timeframe}:KumoCurrent`, {
          emphasize: () => { spanA.applyOptions({ color: "#f8fafc", lineWidth: 3 }); spanB.applyOptions({ color: "#f8fafc", lineWidth: 3 }); },
          dim: () => { spanA.applyOptions({ color: "#475569", lineWidth: 1 }); spanB.applyOptions({ color: "#475569", lineWidth: 1 }); },
          reset: () => { spanA.applyOptions(styles[2]); spanB.applyOptions(styles[3]); },
        });
      }
    },
    presentationHandles() { return new Map(handles); },
    destroy() { handles.clear(); lines.forEach((line) => chart.removeSeries(line)); },
  };
}
