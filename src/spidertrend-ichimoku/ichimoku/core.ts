import type { Candle, IchimokuParams, IchimokuSeries, NumberSeries } from "../types.js";
import { midpoint } from "../utils/numeric.js";
import { rollingHighest, rollingLowest, shiftSeries } from "../utils/series.js";

export const DEFAULT_ICHIMOKU_PARAMS: IchimokuParams = {
  tenkanLength: 9,
  kijunLength: 26,
  displacement: 26,
  senkouBLength: 52,
};

export function validateIchimokuParams(params: IchimokuParams): void {
  for (const [name, value] of [
    ["tenkanLength", params.tenkanLength],
    ["kijunLength", params.kijunLength],
    ["senkouBLength", params.senkouBLength],
  ] as const) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`Ichimoku ${name} must be a positive integer`);
    }
  }
  if (!Number.isInteger(params.displacement) || params.displacement < 0) {
    throw new Error("Ichimoku displacement must be a non-negative integer");
  }
}

function midpointSeries(highest: NumberSeries, lowest: NumberSeries): NumberSeries {
  return highest.map((high, index) => {
    const low = lowest[index];
    return high === undefined || low === undefined ? undefined : midpoint(high, low);
  });
}

export function calculateIchimoku(
  candles: Candle[],
  params: IchimokuParams = DEFAULT_ICHIMOKU_PARAMS,
): IchimokuSeries {
  validateIchimokuParams(params);
  const highs = candles.map(c => c.high);
  const lows = candles.map(c => c.low);
  const closes = candles.map(c => c.close);

  const tenkanRaw = midpointSeries(
    rollingHighest(highs, params.tenkanLength),
    rollingLowest(lows, params.tenkanLength),
  );

  const kijunRaw = midpointSeries(
    rollingHighest(highs, params.kijunLength),
    rollingLowest(lows, params.kijunLength),
  );

  const senkouARaw: NumberSeries = tenkanRaw.map((tenkan, index) => {
    const kijun = kijunRaw[index];
    return tenkan === undefined || kijun === undefined ? undefined : midpoint(tenkan, kijun);
  });

  const senkouBRaw = midpointSeries(
    rollingHighest(highs, params.senkouBLength),
    rollingLowest(lows, params.senkouBLength),
  );

  const chikouSource: NumberSeries = closes.slice();
  const currentSpanA: NumberSeries = new Array(candles.length).fill(undefined);
  const currentSpanB: NumberSeries = new Array(candles.length).fill(undefined);
  const currentCloudUpper: NumberSeries = new Array(candles.length).fill(undefined);
  const currentCloudLower: NumberSeries = new Array(candles.length).fill(undefined);

  for (let t = 0; t < candles.length; t += 1) {
    const sourceIndex = t - params.displacement;
    if (sourceIndex < 0) continue;
    const a = senkouARaw[sourceIndex];
    const b = senkouBRaw[sourceIndex];
    currentSpanA[t] = a;
    currentSpanB[t] = b;
    if (a !== undefined && b !== undefined) {
      currentCloudUpper[t] = Math.max(a, b);
      currentCloudLower[t] = Math.min(a, b);
    }
  }

  const plotLength = candles.length + params.displacement;
  const senkouAPlot = shiftSeries(senkouARaw, params.displacement, plotLength);
  const senkouBPlot = shiftSeries(senkouBRaw, params.displacement, plotLength);
  const chikouPlot = shiftSeries(chikouSource, -params.displacement, candles.length);

  return {
    tenkanRaw,
    kijunRaw,
    senkouARaw,
    senkouBRaw,
    chikouSource,
    currentSpanA,
    currentSpanB,
    currentCloudUpper,
    currentCloudLower,
    futureSpanA: senkouARaw.slice(),
    futureSpanB: senkouBRaw.slice(),
    senkouAPlot,
    senkouBPlot,
    chikouPlot,
  };
}
