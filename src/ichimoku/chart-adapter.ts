import { AreaSeries, LineSeries, LineStyle, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import type { IchimokuCandle, IchimokuResult } from "./types";
export interface IchimokuChartAdapter { update(candles: readonly IchimokuCandle[], result?: IchimokuResult): void; destroy(): void; }
export function createIchimokuChartAdapter(chart: IChartApi): IchimokuChartAdapter {
  const tenkan = chart.addSeries(LineSeries, { color: "#38bdf8", lineWidth: 1, lineStyle: LineStyle.Solid, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  const kijun = chart.addSeries(LineSeries, { color: "#facc15", lineWidth: 1, lineStyle: LineStyle.Solid, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  const spanA = chart.addSeries(LineSeries, { color: "#22c55e", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  const spanB = chart.addSeries(LineSeries, { color: "#ef4444", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  const chikou = chart.addSeries(LineSeries, { color: "#c084fc", lineWidth: 1, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  const series = [tenkan, kijun, spanA, spanB, chikou];
  let candles: readonly IchimokuCandle[] = [];
  const data = (values: readonly (number | undefined)[], offset = 0) => values.flatMap((value, index) => {
    if (value === undefined || candles.length === 0) return [];
    const coordinate = index + offset;
    if (coordinate < 0) return [];
    const candle = candles[coordinate];
    const previous = candles[candles.length - 2];
    const interval = previous ? candles[candles.length - 1]!.time - previous.time : 60_000;
    const time = candle?.time ?? candles[candles.length - 1]!.time + (coordinate - candles.length + 1) * interval;
    return [{ time: Math.floor(time / 1_000) as UTCTimestamp, value }];
  });
  return { update(nextCandles, result) { candles = nextCandles; if (!result) { series.forEach((item) => item.setData([])); return; } tenkan.setData(data(result.tenkan)); kijun.setData(data(result.kijun)); spanA.setData(data(result.senkouA, result.params.displacement)); spanB.setData(data(result.senkouB, result.params.displacement)); chikou.setData(data(result.chikou, -result.params.displacement)); }, destroy() { series.forEach((item) => chart.removeSeries(item)); } };
}
