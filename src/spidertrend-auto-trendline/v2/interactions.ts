import { wilderAtr } from "./atr.js";
import { resolveBarValues } from "./adapters.js";
import { linePriceAt } from "./geometry.js";
import { almostEqual, quantileLinear } from "./math.js";
import type {
  BarInteraction,
  Candle,
  FormulaContext,
  ReactionFlags,
  TrendlineEngineProfile,
  TrendlineGeometry,
  TruthWindow,
} from "./types.js";

interface SelectedBar {
  upper: number;
  lower: number;
}

function touches(value: number, linePrice: number, profile: TrendlineEngineProfile): boolean {
  // Geometries are interpolated with IEEE-754 numbers. An anchor at 0.3 may
  // be projected as 0.30000000000000004, so literal equality would make the
  // line fail to touch its own valid decimal-price anchor. This tolerance is
  // only numerical noise (far below a market tick), not a price tolerance.
  const numericalNoise = Number.EPSILON * Math.max(1, Math.abs(value), Math.abs(linePrice)) * 8;
  if (profile.touch.comparator === "EXACT") return almostEqual(value, linePrice, numericalNoise);
  return almostEqual(value, linePrice, Math.max(profile.touch.epsilon, numericalNoise));
}

function isolatedTouch(
  values: readonly boolean[],
  index: number,
  policy: TrendlineEngineProfile["bounce"]["adjacency"],
  endIndex: number,
): boolean {
  if (!values[index]) return false;
  const hasPrevious = index - 1 >= 0;
  const hasNext = index + 1 <= endIndex && index + 1 < values.length;
  if (policy === "PREVIOUS_ONLY") return hasPrevious && !values[index - 1];
  if (policy === "NEXT_ONLY") return hasNext && !values[index + 1];
  return hasPrevious && hasNext && !values[index - 1] && !values[index + 1];
}

function prominence(
  values: readonly number[],
  index: number,
  policy: TrendlineEngineProfile["peaks"]["adjacentProminence"],
  endIndex: number,
): number {
  const current = values[index];
  if (current === undefined) return 0;
  const previous = values[index - 1];
  const next = index + 1 <= endIndex ? values[index + 1] : undefined;
  if (policy === "PREVIOUS") return previous === undefined ? 0 : Math.abs(current - previous);
  if (policy === "NEXT") return next === undefined ? 0 : Math.abs(current - next);
  if (previous === undefined || next === undefined) return 0;
  return Math.min(Math.abs(current - previous), Math.abs(current - next));
}

function isViolationAt(
  candles: readonly Candle[],
  selectedBars: readonly SelectedBar[],
  line: TrendlineGeometry,
  index: number,
  window: TruthWindow,
  profile: TrendlineEngineProfile,
): boolean {
  const current = candles[index];
  if (!current) return false;
  const currentLine = linePriceAt(line, index);
  const equalityIsViolation = profile.violations.equalityIsViolation;

  if (profile.violations.rule === "BAR_RANGE_CROSS") {
    const selected = selectedBars[index];
    if (!selected) return false;
    return equalityIsViolation
      ? selected.lower <= currentLine && selected.upper >= currentLine
      : selected.lower < currentLine && selected.upper > currentLine;
  }

  const previous = candles[index - 1];
  if (!previous || index - 1 < window.startIndex) return false;
  const previousLine = linePriceAt(line, index - 1);
  const crossed = line.side === "RESISTANCE"
    ? (equalityIsViolation ? previous.close <= previousLine && current.close >= currentLine : previous.close <= previousLine && current.close > currentLine)
    : (equalityIsViolation ? previous.close >= previousLine && current.close <= currentLine : previous.close >= previousLine && current.close < currentLine);

  if (!crossed) return false;
  if (profile.violations.rule === "CLOSE_CROSS") return true;

  const next = candles[index + 1];
  if (!next || index + 1 > window.endIndex) return false;
  const nextLine = linePriceAt(line, index + 1);
  return line.side === "RESISTANCE"
    ? (equalityIsViolation ? next.close >= nextLine : next.close > nextLine)
    : (equalityIsViolation ? next.close <= nextLine : next.close < nextLine);
}

export interface EvaluatedLine {
  interactions: BarInteraction[];
  context: FormulaContext;
  distinctConfirmationPoints: number;
}

export function evaluateLine(
  candles: readonly Candle[],
  line: TrendlineGeometry,
  flags: ReactionFlags,
  window: TruthWindow,
  profile: TrendlineEngineProfile,
): EvaluatedLine {
  const start = Math.max(window.startIndex, line.anchorA.index);
  const end = window.endIndex;
  const atr14 = wilderAtr(candles, profile.peaks.atrPeriod);
  const linePrices = new Array<number>(candles.length).fill(Number.NaN);
  const highTouches = new Array<boolean>(candles.length).fill(false);
  const lowTouches = new Array<boolean>(candles.length).fill(false);
  // Anchor detection uses the selected Wick/Body input. Interaction accounting
  // must use that same domain; otherwise a Body line can be built from O/C
  // while its own anchors fail the wick-based touch calculation.
  const resolvedBars = candles.map((candle) =>
    resolveBarValues(candle, profile.chartType, profile.drawingInput),
  );
  const highs = resolvedBars.map((bar) => bar.upper);
  const lows = resolvedBars.map((bar) => bar.lower);

  for (let i = start; i <= end; i += 1) {
    const linePrice = linePriceAt(line, i);
    linePrices[i] = linePrice;
    highTouches[i] = touches(highs[i]!, linePrice, profile);
    lowTouches[i] = touches(lows[i]!, linePrice, profile);
  }

  const interactions: BarInteraction[] = [];
  const deviations: number[] = [];
  const confirmationIndices = new Set<number>();
  if (profile.confirmation.includeAnchors) {
    confirmationIndices.add(line.anchorA.index);
    confirmationIndices.add(line.anchorB.index);
  }

  for (let i = start; i <= end; i += 1) {
    const candle = candles[i]!;
    const linePrice = linePrices[i]!;
    const highTouch = highTouches[i]!;
    const lowTouch = lowTouches[i]!;
    // TrendSpider's formula reference names these scoring variables by the
    // candle extreme touching the line: bounceUp = isolated HIGH touch,
    // bounceDown = isolated LOW touch. Dynamic Alert "Bounce" confirmation
    // is a separate two-candle event and must not be mixed into formula score.
    const bounceUp = isolatedTouch(highTouches, i, profile.bounce.adjacency, end);
    const bounceDown = isolatedTouch(lowTouches, i, profile.bounce.adjacency, end);
    const peakThreshold = (atr14[i] ?? 0) * profile.peaks.atrFactor;
    const peakUp = bounceUp && prominence(highs, i, profile.peaks.adjacentProminence, end) > peakThreshold;
    const peakDownBase = profile.peaks.peakDownSource === "LOW_VS_LOW" ? lows : highs;
    const peakDown = bounceDown && prominence(peakDownBase, i, profile.peaks.adjacentProminence, end) > peakThreshold;
    const point = line.side === "RESISTANCE"
      ? Boolean(flags.highN[i] && highTouch)
      : Boolean(flags.lowN[i] && lowTouch);
    const point2x = line.side === "RESISTANCE"
      ? Boolean(flags.high2N[i] && highTouch)
      : Boolean(flags.low2N[i] && lowTouch);
    if (point) confirmationIndices.add(i);
    // TrendSpider defines priceDev25/50/75 against the candle's raw
    // (H + L) / 2. Drawing Input controls trendline geometry/touches; it does
    // not change this explicitly documented scoring reference.
    const midpoint = (candle.high + candle.low) / 2;
    const deviation = Math.abs(linePrice - midpoint) / Math.max(Math.abs(midpoint), Number.EPSILON);
    deviations.push(deviation);

    interactions.push({
      index: i,
      linePrice,
      highTouch,
      lowTouch,
      bounceUp,
      bounceDown,
      peakUp,
      peakDown,
      violation: isViolationAt(candles, resolvedBars, line, i, window, profile),
      point,
      point2x,
      deviation,
    });
  }

  const count = (selector: (event: BarInteraction) => boolean): number => interactions.reduce((sum, event) => sum + (selector(event) ? 1 : 0), 0);
  const relevantTouch = (event: BarInteraction): boolean => line.side === "RESISTANCE" ? event.highTouch : event.lowTouch;
  const context: FormulaContext = {
    length: Math.max(0, end - start + 1),
    seriesLength: window.endIndex - window.startIndex + 1,
    hits: count(relevantTouch),
    points: count(event => event.point),
    points2x: count(event => event.point2x),
    bounceUp: count(event => event.bounceUp),
    bounceDown: count(event => event.bounceDown),
    peaksUp: count(event => event.peakUp),
    peaksDown: count(event => event.peakDown),
    violations: count(event => event.violation),
    priceDev25: quantileLinear(deviations, 0.25),
    priceDev50: quantileLinear(deviations, 0.50),
    priceDev75: quantileLinear(deviations, 0.75),
  };

  return {
    interactions,
    context,
    distinctConfirmationPoints: confirmationIndices.size,
  };
}
