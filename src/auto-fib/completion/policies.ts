import { lowerSource, upperSource } from "../price-source";
import type { CompletionContext, CompletionPolicy, CompletionResult } from "../types";

function assertNonNegativeInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
}

function unavailable(reason: string, metrics: CompletionResult["metrics"]): CompletionResult {
  return { completed: false, reason, metrics };
}

export const endStructuralPointConfirmed: CompletionPolicy = {
  id: "end-structural-point-confirmed",
  evaluate({ candidateInterval, candles }) {
    const confirmedAtIndex = candidateInterval.completedAtIndex;
    const completed = confirmedAtIndex >= candidateInterval.structuralEndIndex
      && confirmedAtIndex < candles.length;
    return completed
      ? { completed: true, confirmedAtIndex, terminalExtremeIndex: candidateInterval.structuralEndIndex, reason: "structural end confirmed", metrics: {} }
      : unavailable("awaiting structural end confirmation", {});
  },
};

/** @deprecated Use endStructuralPointConfirmed. Kept for runtime compatibility. */
export const nextOppositeStructuralPoint = endStructuralPointConfirmed;

export function rightBars(requiredBars: number): CompletionPolicy {
  assertNonNegativeInteger(requiredBars, "requiredBars");
  return {
    id: `right-bars-${requiredBars}`,
    evaluate({ candidateInterval, candles }) {
      const confirmedAtIndex = candidateInterval.structuralEndIndex + requiredBars;
      return confirmedAtIndex < candles.length
        ? { completed: true, confirmedAtIndex, terminalExtremeIndex: candidateInterval.structuralEndIndex, reason: "right bars elapsed", metrics: { requiredBars } }
        : unavailable("awaiting right bars", { requiredBars });
    },
  };
}

/**
 * Completes after the end extreme has gone `requiredBars` bars without making
 * a new extreme in the move direction. A new extreme restarts the clock.
 */
export function failureToExtend(requiredBars: number): CompletionPolicy {
  assertNonNegativeInteger(requiredBars, "requiredBars");
  return {
    id: `failure-to-extend-${requiredBars}`,
    evaluate(context) {
      const { candles, candidateInterval, input } = context;
      const endIndex = candidateInterval.structuralEndIndex;
      const end = candles[endIndex];
      if (!end) return unavailable("structural end is outside candle history", { requiredBars });
      if (requiredBars === 0) {
        return { completed: true, confirmedAtIndex: endIndex, terminalExtremeIndex: endIndex, reason: "no extension bars required", metrics: { requiredBars, lastExtensionIndex: endIndex } };
      }

      const bullish = candidateInterval.direction === "bullish";
      let extreme = bullish ? upperSource(end, input) : lowerSource(end, input);
      let lastExtensionIndex = endIndex;
      for (let index = endIndex + 1; index < candles.length; index += 1) {
        const candidate = bullish
          ? upperSource(candles[index], input)
          : lowerSource(candles[index], input);
        const extended = bullish ? candidate > extreme : candidate < extreme;
        if (extended) {
          extreme = candidate;
          lastExtensionIndex = index;
        }
        if (index - lastExtensionIndex >= requiredBars) {
          return {
            completed: true,
            confirmedAtIndex: index,
            terminalExtremeIndex: lastExtensionIndex,
            reason: "move failed to extend",
            metrics: { requiredBars, lastExtensionIndex, terminalExtreme: extreme },
          };
        }
      }
      return unavailable("awaiting failure to extend", { requiredBars, lastExtensionIndex, terminalExtreme: extreme });
    },
  };
}

/** Completes when price retraces `ratio` of the latest extended A -> B move. */
export function priceDeviation(ratio: number): CompletionPolicy {
  if (!Number.isFinite(ratio) || ratio <= 0) {
    throw new Error("ratio must be a positive finite number");
  }
  return {
    id: `price-deviation-${ratio}`,
    evaluate({ candles, candidateInterval, input }) {
      const startIndex = candidateInterval.structuralStartIndex;
      const endIndex = candidateInterval.structuralEndIndex;
      const start = candles[startIndex];
      const end = candles[endIndex];
      if (!start || !end) return unavailable("structural interval is outside candle history", { ratio });

      const bullish = candidateInterval.direction === "bullish";
      const origin = bullish ? lowerSource(start, input) : upperSource(start, input);
      let extreme = bullish ? upperSource(end, input) : lowerSource(end, input);
      let terminalExtremeIndex = endIndex;
      if (Math.abs(extreme - origin) === 0) return unavailable("move has zero price range", { ratio });

      for (let index = endIndex + 1; index < candles.length; index += 1) {
        const candle = candles[index];
        if (bullish) {
          const candidate = upperSource(candle, input);
          if (candidate > extreme) {
            extreme = candidate;
            terminalExtremeIndex = index;
            // The OHLC bar does not reveal whether its high occurred before
            // its low. Wait for a later closed bar before confirming a retrace.
            continue;
          }
          const threshold = extreme - Math.abs(extreme - origin) * ratio;
          if (lowerSource(candle, input) <= threshold) {
            return { completed: true, confirmedAtIndex: index, terminalExtremeIndex, reason: "price deviation reached", metrics: { ratio, terminalExtreme: extreme, threshold } };
          }
        } else {
          const candidate = lowerSource(candle, input);
          if (candidate < extreme) {
            extreme = candidate;
            terminalExtremeIndex = index;
            continue;
          }
          const threshold = extreme + Math.abs(origin - extreme) * ratio;
          if (upperSource(candle, input) >= threshold) {
            return { completed: true, confirmedAtIndex: index, terminalExtremeIndex, reason: "price deviation reached", metrics: { ratio, terminalExtreme: extreme, threshold } };
          }
        }
      }
      return unavailable("awaiting price deviation", { ratio, terminalExtreme: extreme });
    },
  };
}

/** Completes on the earliest successful member policy. */
export function hybrid(...members: readonly CompletionPolicy[]): CompletionPolicy {
  const policies = members.length > 0 ? [...members] : [endStructuralPointConfirmed];
  return {
    id: `hybrid-${policies.map((policy) => policy.id).join("+")}`,
    evaluate(context: CompletionContext) {
      const results = policies.map((policy) => ({ policy, result: policy.evaluate(context) }));
      const winner = results
        .filter((entry) => entry.result.completed && entry.result.confirmedAtIndex !== undefined)
        .sort((a, b) => a.result.confirmedAtIndex! - b.result.confirmedAtIndex! || a.policy.id.localeCompare(b.policy.id))[0];
      if (winner) {
        return {
          ...winner.result,
          reason: `${winner.policy.id}: ${winner.result.reason}`,
          metrics: { ...winner.result.metrics, completedPolicies: results.filter((entry) => entry.result.completed).length, totalPolicies: policies.length },
        };
      }
      return unavailable("awaiting any hybrid completion policy", { completedPolicies: 0, totalPolicies: policies.length });
    },
  };
}
