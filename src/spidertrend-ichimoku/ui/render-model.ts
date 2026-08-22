import type {
  IchimokuAnalysisSnapshot,
  IchimokuComponent,
  NumberSeries,
  ReactionEvent,
  Timeframe,
} from "../types.js";

export interface LineStyle {
  width: number;
  opacity: number;
  dash?: number[];
}

export interface RenderLine {
  id: IchimokuComponent;
  timeframe: Timeframe;
  values: NumberSeries;
  style: LineStyle;
}

export interface ReactionOverlay {
  id: string;
  component: IchimokuComponent;
  event: ReactionEvent["event"];
  timeframe: Timeframe;
  candleCloseTime: number;
  startIndex: number;
  endIndex: number;
  chartCoordinate: number;
  activeWidth: number;
  pulseCount: number;
  durationMs: number;
  strength: number;
}

export interface IchimokuRenderModel {
  lines: RenderLine[];
  cloud: {
    spanA: NumberSeries;
    spanB: NumberSeries;
    fillOpacity: number;
    borderWidth: number;
  };
  overlays: ReactionOverlay[];
}

export interface RenderConfig {
  tenkanWidth: number;
  kijunWidth: number;
  spanAWidth: number;
  spanBWidth: number;
  chikouWidth: number;
  kumoBorderWidth: number;
  kumoFillOpacity: number;
  activeWidth: number;
  reactionSegmentBarsBefore: number;
  reactionSegmentBarsAfter: number;
}

export const DEFAULT_RENDER_CONFIG: RenderConfig = {
  tenkanWidth: 1.1,
  kijunWidth: 1.1,
  spanAWidth: 0.9,
  spanBWidth: 0.9,
  chikouWidth: 0.9,
  kumoBorderWidth: 0.8,
  kumoFillOpacity: 0.08,
  activeWidth: 1.9,
  reactionSegmentBarsBefore: 2,
  reactionSegmentBarsAfter: 2,
};

function animationFor(event: ReactionEvent): { pulseCount: number; durationMs: number } {
  if (event.event === "TOUCH") return { pulseCount: 1, durationMs: 850 };
  if (event.event === "BREAK_CONFIRMED") return { pulseCount: 2, durationMs: 1700 };
  if (event.event === "BREAK") return { pulseCount: 1, durationMs: 1050 };
  if (event.event === "RECLAIM" || event.event === "BOUNCE" || event.event === "REJECTION") {
    return { pulseCount: 2, durationMs: 1450 };
  }
  return { pulseCount: 2, durationMs: 1350 };
}

export function buildRenderModel(
  snapshot: IchimokuAnalysisSnapshot,
  config: RenderConfig = DEFAULT_RENDER_CONFIG,
): IchimokuRenderModel {
  const timeframe = snapshot.timeframe;
  const lastCandleIndex = Math.max(0, snapshot.atr.length - 1);
  const lines: RenderLine[] = [
    { id: "TENKAN", timeframe, values: snapshot.ichimoku.tenkanRaw, style: { width: config.tenkanWidth, opacity: 0.9 } },
    { id: "KIJUN", timeframe, values: snapshot.ichimoku.kijunRaw, style: { width: config.kijunWidth, opacity: 0.9 } },
    { id: "SENKOU_A", timeframe, values: snapshot.ichimoku.senkouAPlot, style: { width: config.spanAWidth, opacity: 0.8 } },
    { id: "SENKOU_B", timeframe, values: snapshot.ichimoku.senkouBPlot, style: { width: config.spanBWidth, opacity: 0.8 } },
    { id: "CHIKOU", timeframe, values: snapshot.ichimoku.chikouPlot, style: { width: config.chikouWidth, opacity: 0.75 } },
  ];

  // Chỉ reaction đã confirmed mới được tạo animation chính thức.
  // Preview/touch chưa xác nhận có thể được vẽ bằng layer khác nếu sản phẩm cần.
  const overlays = snapshot.reactions
    .filter(event => event.confirmed)
    .map(event => {
      const animation = animationFor(event);
      return {
        id: event.id,
        component: event.component,
        event: event.event,
        timeframe,
        candleCloseTime: event.candleCloseTime,
        startIndex: Math.max(0, event.chartCoordinate - config.reactionSegmentBarsBefore),
        endIndex: Math.min(lastCandleIndex, event.chartCoordinate + config.reactionSegmentBarsAfter),
        chartCoordinate: event.chartCoordinate,
        activeWidth: config.activeWidth,
        pulseCount: animation.pulseCount,
        durationMs: animation.durationMs,
        strength: event.strength,
      } satisfies ReactionOverlay;
    });

  return {
    lines,
    cloud: {
      spanA: snapshot.ichimoku.senkouAPlot,
      spanB: snapshot.ichimoku.senkouBPlot,
      fillOpacity: config.kumoFillOpacity,
      borderWidth: config.kumoBorderWidth,
    },
    overlays,
  };
}
