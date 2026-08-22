import type {
  Bias,
  Candle,
  IchimokuComponent,
  IchimokuParams,
  IchimokuSeries,
  NumberSeries,
  ReactionEvent,
  ReactionType,
} from "../types.js";
import { clamp, safeDivide } from "../utils/numeric.js";
import { makeId } from "../utils/id.js";

export interface ReactionConfig {
  tickSize: number;
  touchTicks: number;
  touchAtrFactor: number;
  touchPercentFactor: number;
  breakAtrFactor: number;
  minimumBullishCloseLocation: number;
  maximumBearishCloseLocation: number;
  confirmationBars: number;
}

export const DEFAULT_REACTION_CONFIG: ReactionConfig = {
  tickSize: 0.01,
  touchTicks: 2,
  touchAtrFactor: 0.03,
  touchPercentFactor: 0.0002,
  breakAtrFactor: 0.02,
  minimumBullishCloseLocation: 0.55,
  maximumBearishCloseLocation: 0.45,
  confirmationBars: 1,
};

interface LineDescriptor {
  component: IchimokuComponent;
  values: NumberSeries;
}

function closeLocation(candle: Candle): number {
  return safeDivide(candle.close - candle.low, candle.high - candle.low, 0.5);
}

function tolerance(candle: Candle, atr: number | undefined, config: ReactionConfig): number {
  return Math.max(
    config.tickSize * config.touchTicks,
    (atr ?? 0) * config.touchAtrFactor,
    candle.close * config.touchPercentFactor,
  );
}

function breakBuffer(atr: number | undefined, config: ReactionConfig): number {
  return Math.max(config.tickSize * config.touchTicks, (atr ?? 0) * config.breakAtrFactor);
}

export function validateReactionConfig(config: ReactionConfig): void {
  const nonNegative = [
    config.touchTicks,
    config.touchAtrFactor,
    config.touchPercentFactor,
    config.breakAtrFactor,
  ];
  if (!Number.isFinite(config.tickSize) || config.tickSize <= 0) {
    throw new Error("Reaction tickSize must be positive");
  }
  if (nonNegative.some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error("Reaction tolerances must be non-negative finite numbers");
  }
  if (!Number.isInteger(config.confirmationBars) || config.confirmationBars < 1) {
    throw new Error("Reaction confirmationBars must be a positive integer");
  }
  if (
    !Number.isFinite(config.minimumBullishCloseLocation) ||
    !Number.isFinite(config.maximumBearishCloseLocation) ||
    config.minimumBullishCloseLocation < 0 ||
    config.minimumBullishCloseLocation > 1 ||
    config.maximumBearishCloseLocation < 0 ||
    config.maximumBearishCloseLocation > 1
  ) {
    throw new Error("Reaction close-location thresholds must be between 0 and 1");
  }
}

function eventStrength(candle: Candle, line: number, atr: number | undefined, base: number): number {
  if (atr === undefined || atr <= 0) return base;
  const displacement = Math.abs(candle.close - line) / atr;
  return clamp(base + Math.min(20, displacement * 15), 0, 100);
}

function createEvent(args: {
  candle: Candle;
  index: number;
  component: IchimokuComponent;
  event: ReactionType;
  direction: Bias;
  lineValue: number;
  strength: number;
  confirmed: boolean;
  reason: string;
  chartCoordinate?: number;
}): ReactionEvent {
  return {
    id: makeId(
      "reaction",
      args.candle.symbol,
      args.candle.timeframe,
      args.component,
      args.event,
      args.candle.closeTime,
    ),
    component: args.component,
    event: args.event,
    direction: args.direction,
    timeframe: args.candle.timeframe,
    candleIndex: args.index,
    candleCloseTime: args.candle.closeTime,
    chartCoordinate: args.chartCoordinate ?? args.index,
    price: args.candle.close,
    lineValue: args.lineValue,
    strength: args.strength,
    confirmed: args.confirmed,
    reason: args.reason,
  };
}

function detectLineEvents(
  candles: Candle[],
  descriptor: LineDescriptor,
  atrSeries: NumberSeries,
  config: ReactionConfig,
): ReactionEvent[] {
  const index = candles.length - 1;
  if (index < 0) return [];
  const candle = candles[index]!;
  const previous = candles[index - 1];
  const line = descriptor.values[index];
  const previousLine = descriptor.values[index - 1];
  const atr = atrSeries[index];
  if (line === undefined) return [];

  const events: ReactionEvent[] = [];
  const tol = tolerance(candle, atr, config);
  const buffer = breakBuffer(atr, config);
  const touched = candle.low <= line + tol && candle.high >= line - tol;
  const location = closeLocation(candle);

  if (touched) {
    if (candle.close > line && candle.close > candle.open && location >= config.minimumBullishCloseLocation) {
      events.push(createEvent({
        candle,
        index,
        component: descriptor.component,
        event: "BOUNCE",
        direction: "BULLISH",
        lineValue: line,
        strength: eventStrength(candle, line, atr, 65),
        confirmed: true,
        reason: `Nến đóng bật lên phía trên ${descriptor.component}.`,
      }));
    } else if (candle.close < line && candle.close < candle.open && location <= config.maximumBearishCloseLocation) {
      events.push(createEvent({
        candle,
        index,
        component: descriptor.component,
        event: "REJECTION",
        direction: "BEARISH",
        lineValue: line,
        strength: eventStrength(candle, line, atr, 65),
        confirmed: true,
        reason: `Nến bị từ chối và đóng dưới ${descriptor.component}.`,
      }));
    } else {
      events.push(createEvent({
        candle,
        index,
        component: descriptor.component,
        event: "TOUCH",
        direction: "NEUTRAL",
        lineValue: line,
        strength: 35,
        confirmed: true,
        reason: `Giá chạm vùng tolerance của ${descriptor.component}.`,
      }));
    }
  }

  if (previous && previousLine !== undefined) {
    const crossedUp = previous.close <= previousLine && candle.close > line + buffer;
    const crossedDown = previous.close >= previousLine && candle.close < line - buffer;

    if (crossedUp) {
      events.push(createEvent({
        candle,
        index,
        component: descriptor.component,
        event: "RECLAIM",
        direction: "BULLISH",
        lineValue: line,
        strength: eventStrength(candle, line, atr, 72),
        confirmed: true,
        reason: `Giá đóng trở lại phía trên ${descriptor.component}.`,
      }));
      events.push(createEvent({
        candle,
        index,
        component: descriptor.component,
        event: "BREAK",
        direction: "BULLISH",
        lineValue: line,
        strength: eventStrength(candle, line, atr, 68),
        confirmed: false,
        reason: `Nến đầu tiên đóng xuyên lên ${descriptor.component}.`,
      }));
    }

    if (crossedDown) {
      events.push(createEvent({
        candle,
        index,
        component: descriptor.component,
        event: "LOSS",
        direction: "BEARISH",
        lineValue: line,
        strength: eventStrength(candle, line, atr, 72),
        confirmed: true,
        reason: `Giá đóng mất ${descriptor.component}.`,
      }));
      events.push(createEvent({
        candle,
        index,
        component: descriptor.component,
        event: "BREAK",
        direction: "BEARISH",
        lineValue: line,
        strength: eventStrength(candle, line, atr, 68),
        confirmed: false,
        reason: `Nến đầu tiên đóng xuyên xuống ${descriptor.component}.`,
      }));
    }
  }

  const breakIndex = index - config.confirmationBars;
  const beforeBreakIndex = breakIndex - 1;
  if (beforeBreakIndex >= 0) {
    const breakCandle = candles[breakIndex]!;
    const beforeBreak = candles[beforeBreakIndex]!;
    const breakLine = descriptor.values[breakIndex];
    const beforeLine = descriptor.values[beforeBreakIndex];
    if (breakLine !== undefined && beforeLine !== undefined) {
      const breakAtr = atrSeries[breakIndex];
      const breakBuf = breakBuffer(breakAtr, config);
      const bullishBreak = beforeBreak.close <= beforeLine && breakCandle.close > breakLine + breakBuf;
      const bearishBreak = beforeBreak.close >= beforeLine && breakCandle.close < breakLine - breakBuf;
      const confirmationIndexes = Array.from(
        { length: config.confirmationBars },
        (_, offset) => breakIndex + offset + 1,
      );
      const bullishHeld = confirmationIndexes.every(confirmationIndex => {
        const confirmationLine = descriptor.values[confirmationIndex];
        if (confirmationLine === undefined) return false;
        const confirmationCandle = candles[confirmationIndex]!;
        return confirmationCandle.close >= confirmationLine - tolerance(
          confirmationCandle,
          atrSeries[confirmationIndex],
          config,
        );
      });
      const bearishHeld = confirmationIndexes.every(confirmationIndex => {
        const confirmationLine = descriptor.values[confirmationIndex];
        if (confirmationLine === undefined) return false;
        const confirmationCandle = candles[confirmationIndex]!;
        return confirmationCandle.close <= confirmationLine + tolerance(
          confirmationCandle,
          atrSeries[confirmationIndex],
          config,
        );
      });
      if (bullishBreak && bullishHeld) {
        events.push(createEvent({
          candle,
          index,
          component: descriptor.component,
          event: "BREAK_CONFIRMED",
          direction: "BULLISH",
          lineValue: line,
          strength: eventStrength(candle, line, atr, 82),
          confirmed: true,
          reason: `Nến kế tiếp giữ được phía trên ${descriptor.component}; break được xác nhận.`,
        }));
      }
      if (bearishBreak && bearishHeld) {
        events.push(createEvent({
          candle,
          index,
          component: descriptor.component,
          event: "BREAK_CONFIRMED",
          direction: "BEARISH",
          lineValue: line,
          strength: eventStrength(candle, line, atr, 82),
          confirmed: true,
          reason: `Nến kế tiếp giữ được phía dưới ${descriptor.component}; break được xác nhận.`,
        }));
      }
    }
  }

  return events;
}

function detectKumoTransitions(
  candles: Candle[],
  ichimoku: IchimokuSeries,
  atrSeries: NumberSeries,
  config: ReactionConfig,
): ReactionEvent[] {
  const index = candles.length - 1;
  if (index < 1) return [];
  const candle = candles[index]!;
  const previous = candles[index - 1]!;
  const upper = ichimoku.currentCloudUpper[index];
  const lower = ichimoku.currentCloudLower[index];
  const previousUpper = ichimoku.currentCloudUpper[index - 1];
  const previousLower = ichimoku.currentCloudLower[index - 1];
  if (upper === undefined || lower === undefined || previousUpper === undefined || previousLower === undefined) return [];

  const buffer = breakBuffer(atrSeries[index], config);
  const events: ReactionEvent[] = [];
  if (previous.close <= previousUpper && candle.close > upper + buffer) {
    events.push(createEvent({
      candle,
      index,
      component: "KUMO_UPPER",
      event: "BREAK",
      direction: "BULLISH",
      lineValue: upper,
      strength: 80,
      confirmed: false,
      reason: "Giá đóng vượt hoàn toàn mép trên Kumo.",
    }));
  }
  if (previous.close >= previousLower && candle.close < lower - buffer) {
    events.push(createEvent({
      candle,
      index,
      component: "KUMO_LOWER",
      event: "BREAK",
      direction: "BEARISH",
      lineValue: lower,
      strength: 80,
      confirmed: false,
      reason: "Giá đóng xuyên hoàn toàn mép dưới Kumo.",
    }));
  }
  if (previous.close > previousUpper && candle.close <= upper && candle.close >= lower) {
    events.push(createEvent({
      candle,
      index,
      component: "KUMO_UPPER",
      event: "LOSS",
      direction: "BEARISH",
      lineValue: upper,
      strength: 65,
      confirmed: true,
      reason: "Giá quay lại bên trong Kumo từ phía trên.",
    }));
  }
  if (previous.close < previousLower && candle.close >= lower && candle.close <= upper) {
    events.push(createEvent({
      candle,
      index,
      component: "KUMO_LOWER",
      event: "RECLAIM",
      direction: "BULLISH",
      lineValue: lower,
      strength: 65,
      confirmed: true,
      reason: "Giá quay lại bên trong Kumo từ phía dưới.",
    }));
  }

  const breakIndex = index - config.confirmationBars;
  const beforeBreakIndex = breakIndex - 1;
  if (beforeBreakIndex >= 0) {
    const breakCandle = candles[breakIndex]!;
    const beforeBreak = candles[beforeBreakIndex]!;
    const breakUpper = ichimoku.currentCloudUpper[breakIndex];
    const breakLower = ichimoku.currentCloudLower[breakIndex];
    const beforeUpper = ichimoku.currentCloudUpper[beforeBreakIndex];
    const beforeLower = ichimoku.currentCloudLower[beforeBreakIndex];
    if (
      breakUpper !== undefined &&
      breakLower !== undefined &&
      beforeUpper !== undefined &&
      beforeLower !== undefined
    ) {
      const confirmationIndexes = Array.from(
        { length: config.confirmationBars },
        (_, offset) => breakIndex + offset + 1,
      );
      const bullishBreak =
        beforeBreak.close <= beforeUpper &&
        breakCandle.close > breakUpper + breakBuffer(atrSeries[breakIndex], config);
      const bearishBreak =
        beforeBreak.close >= beforeLower &&
        breakCandle.close < breakLower - breakBuffer(atrSeries[breakIndex], config);
      const bullishHeld = confirmationIndexes.every(confirmationIndex => {
        const edge = ichimoku.currentCloudUpper[confirmationIndex];
        if (edge === undefined) return false;
        const confirmationCandle = candles[confirmationIndex]!;
        return confirmationCandle.close >= edge - tolerance(
          confirmationCandle,
          atrSeries[confirmationIndex],
          config,
        );
      });
      const bearishHeld = confirmationIndexes.every(confirmationIndex => {
        const edge = ichimoku.currentCloudLower[confirmationIndex];
        if (edge === undefined) return false;
        const confirmationCandle = candles[confirmationIndex]!;
        return confirmationCandle.close <= edge + tolerance(
          confirmationCandle,
          atrSeries[confirmationIndex],
          config,
        );
      });

      if (bullishBreak && bullishHeld) {
        events.push(createEvent({
          candle,
          index,
          component: "KUMO_UPPER",
          event: "BREAK_CONFIRMED",
          direction: "BULLISH",
          lineValue: upper,
          strength: 86,
          confirmed: true,
          reason: `Giá giữ trên Kumo đủ ${config.confirmationBars} nến; breakout được xác nhận.`,
        }));
      }
      if (bearishBreak && bearishHeld) {
        events.push(createEvent({
          candle,
          index,
          component: "KUMO_LOWER",
          event: "BREAK_CONFIRMED",
          direction: "BEARISH",
          lineValue: lower,
          strength: 86,
          confirmed: true,
          reason: `Giá giữ dưới Kumo đủ ${config.confirmationBars} nến; breakdown được xác nhận.`,
        }));
      }
    }
  }
  return events;
}

function detectChikouClearance(
  candles: Candle[],
  params: IchimokuParams,
  atrSeries: NumberSeries,
): ReactionEvent[] {
  const index = candles.length - 1;
  const coordinate = index - params.displacement;
  const previousCoordinate = coordinate - 1;
  if (coordinate < 0 || previousCoordinate < 0 || index < 1) return [];

  const candle = candles[index]!;
  const currentHistorical = candles[coordinate]!;
  const previousHistorical = candles[previousCoordinate]!;
  const previousCurrent = candles[index - 1]!;
  const atr = atrSeries[index] ?? 0;
  const buffer = atr * 0.02;
  const events: ReactionEvent[] = [];

  if (previousCurrent.close <= previousHistorical.high && candle.close > currentHistorical.high + buffer) {
    events.push(createEvent({
      candle,
      index,
      component: "CHIKOU",
      event: "CLEARANCE",
      direction: "BULLISH",
      lineValue: currentHistorical.high,
      strength: 75,
      confirmed: true,
      chartCoordinate: coordinate,
      reason: "Chikou vượt vùng giá lịch sử tại tọa độ lùi.",
    }));
  }
  if (previousCurrent.close >= previousHistorical.low && candle.close < currentHistorical.low - buffer) {
    events.push(createEvent({
      candle,
      index,
      component: "CHIKOU",
      event: "CLEARANCE",
      direction: "BEARISH",
      lineValue: currentHistorical.low,
      strength: 75,
      confirmed: true,
      chartCoordinate: coordinate,
      reason: "Chikou phá xuống vùng giá lịch sử tại tọa độ lùi.",
    }));
  }
  return events;
}

function deduplicate(events: ReactionEvent[]): ReactionEvent[] {
  const priority: Record<ReactionType, number> = {
    BREAK_CONFIRMED: 8,
    RECLAIM: 7,
    LOSS: 7,
    BREAK: 6,
    BOUNCE: 5,
    REJECTION: 5,
    CLEARANCE: 5,
    TOUCH: 1,
  };
  const map = new Map<string, ReactionEvent>();
  for (const event of events) {
    const key = `${event.component}:${event.direction}:${event.candleIndex}`;
    const existing = map.get(key);
    if (!existing || priority[event.event] > priority[existing.event]) map.set(key, event);
  }
  return [...map.values()].sort((a, b) => b.strength - a.strength);
}

export function detectIchimokuReactions(
  candles: Candle[],
  ichimoku: IchimokuSeries,
  atrSeries: NumberSeries,
  params: IchimokuParams,
  config: ReactionConfig = DEFAULT_REACTION_CONFIG,
): ReactionEvent[] {
  validateReactionConfig(config);
  if (candles.length === 0) return [];
  const lines: LineDescriptor[] = [
    { component: "TENKAN", values: ichimoku.tenkanRaw },
    { component: "KIJUN", values: ichimoku.kijunRaw },
    { component: "SENKOU_A", values: ichimoku.currentSpanA },
    { component: "SENKOU_B", values: ichimoku.currentSpanB },
  ];
  const events = lines.flatMap(line => detectLineEvents(candles, line, atrSeries, config));
  events.push(...detectKumoTransitions(candles, ichimoku, atrSeries, config));
  events.push(...detectChikouClearance(candles, params, atrSeries));
  return deduplicate(events);
}
