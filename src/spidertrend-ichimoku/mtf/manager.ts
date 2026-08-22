import type {
  Candle,
  ConfluenceLevel,
  IchimokuAnalysisSnapshot,
  Timeframe,
} from "../types.js";
import { IchimokuRuleEngine, type EngineConfigOverrides } from "../engine.js";
import { buildTimeframeContext } from "./context.js";

interface TimeframeState {
  candles: Candle[];
  snapshot?: IchimokuAnalysisSnapshot;
  externalLevels: ConfluenceLevel[];
  tickSize?: number;
}

export interface MultiTimeframeSeed {
  timeframe: Timeframe;
  candles: Candle[];
  externalLevels?: ConfluenceLevel[];
  tickSize?: number;
}

export class MultiTimeframeIchimokuManager {
  private readonly engine: IchimokuRuleEngine;
  private readonly states = new Map<string, Map<Timeframe, TimeframeState>>();
  private readonly maxCandles: number;
  private readonly maxSymbols: number;

  constructor(config: EngineConfigOverrides = {}, maxCandles = 2_000, maxSymbols = 128) {
    if (!Number.isInteger(maxCandles) || maxCandles <= 0) {
      throw new Error("maxCandles must be a positive integer");
    }
    if (!Number.isInteger(maxSymbols) || maxSymbols <= 0) {
      throw new Error("maxSymbols must be a positive integer");
    }
    this.engine = new IchimokuRuleEngine(config);
    this.maxCandles = maxCandles;
    this.maxSymbols = maxSymbols;
  }

  private storeSymbolStates(symbol: string, states: Map<Timeframe, TimeframeState>): void {
    this.states.delete(symbol);
    this.states.set(symbol, states);
    while (this.states.size > this.maxSymbols) {
      const oldest = this.states.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.states.delete(oldest);
    }
  }

  private existingSymbolStates(symbol: string): Map<Timeframe, TimeframeState> | undefined {
    const states = this.states.get(symbol);
    if (states) this.storeSymbolStates(symbol, states);
    return states;
  }

  private symbolStates(symbol: string): Map<Timeframe, TimeframeState> {
    let states = this.existingSymbolStates(symbol);
    if (!states) {
      states = new Map();
      this.storeSymbolStates(symbol, states);
    }
    return states;
  }

  seed(
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[],
    externalLevels: ConfluenceLevel[] = [],
    tickSize?: number,
  ): IchimokuAnalysisSnapshot {
    if (candles.length === 0) throw new Error("Seed candles cannot be empty");
    if (candles.some(c => c.symbol !== symbol || c.timeframe !== timeframe || !c.isClosed)) {
      throw new Error("Seed candles must be closed and match symbol/timeframe");
    }
    const state: TimeframeState = {
      candles: candles.slice(-this.maxCandles),
      externalLevels: [...externalLevels],
      tickSize,
    };
    this.symbolStates(symbol).set(timeframe, state);
    return this.refreshSymbol(symbol).get(timeframe)!;
  }

  seedMany(symbol: string, seeds: readonly MultiTimeframeSeed[]): Map<Timeframe, IchimokuAnalysisSnapshot> {
    if (!symbol.trim() || seeds.length === 0) throw new Error("At least one timeframe seed is required");
    const priorStates = this.existingSymbolStates(symbol);
    const nextStates = new Map<Timeframe, TimeframeState>();
    for (const seed of seeds) {
      if (nextStates.has(seed.timeframe)) throw new Error(`Duplicate timeframe seed: ${seed.timeframe}`);
      if (seed.candles.length === 0
        || seed.candles.some(candle => candle.symbol !== symbol || candle.timeframe !== seed.timeframe || !candle.isClosed)) {
        throw new Error("Seed candles must be closed and match symbol/timeframe");
      }
      const latestCloseTime = seed.candles.at(-1)!.closeTime;
      const previousSnapshot = priorStates?.get(seed.timeframe)?.snapshot;
      nextStates.set(seed.timeframe, {
        candles: seed.candles.slice(-this.maxCandles),
        externalLevels: [...(seed.externalLevels ?? [])],
        tickSize: seed.tickSize,
        snapshot: previousSnapshot && previousSnapshot.candleCloseTime < latestCloseTime
          ? previousSnapshot
          : undefined,
      });
    }
    this.storeSymbolStates(symbol, nextStates);
    return this.refreshSymbol(symbol);
  }

  ingestClosedCandle(
    candle: Candle,
    externalLevels?: ConfluenceLevel[],
    tickSize?: number,
  ): IchimokuAnalysisSnapshot {
    if (!candle.isClosed) throw new Error("Only closed candles can be ingested");
    const states = this.symbolStates(candle.symbol);
    const state = states.get(candle.timeframe) ?? { candles: [], externalLevels: [] };
    const last = state.candles[state.candles.length - 1];
    if (last && candle.openTime <= last.openTime) {
      throw new Error("New candle must be later than the latest stored candle");
    }
    state.candles.push(candle);
    if (state.candles.length > this.maxCandles) state.candles.splice(0, state.candles.length - this.maxCandles);
    if (externalLevels) state.externalLevels = [...externalLevels];
    if (tickSize !== undefined) state.tickSize = tickSize;
    states.set(candle.timeframe, state);

    return this.refreshSymbol(candle.symbol).get(candle.timeframe)!;
  }

  private refreshSymbol(symbol: string): Map<Timeframe, IchimokuAnalysisSnapshot> {
    const states = this.symbolStates(symbol);
    const previous = new Map<Timeframe, IchimokuAnalysisSnapshot | undefined>();
    const preliminary = new Map<Timeframe, IchimokuAnalysisSnapshot>();

    for (const [timeframe, state] of states) {
      previous.set(timeframe, state.snapshot);
      preliminary.set(timeframe, this.engine.analyze({
        candles: state.candles,
        externalLevels: state.externalLevels,
        previousSnapshot: state.snapshot,
        tickSize: state.tickSize,
      }));
    }

    const output = new Map<Timeframe, IchimokuAnalysisSnapshot>();
    for (const [timeframe, state] of states) {
      const primary = preliminary.get(timeframe)!;
      const snapshot = this.engine.analyze({
        candles: state.candles,
        externalLevels: state.externalLevels,
        timeframeContext: buildTimeframeContext(
          timeframe,
          primary.bias,
          preliminary,
          primary.candleCloseTime,
        ),
        previousSnapshot: previous.get(timeframe),
        tickSize: state.tickSize,
      });
      state.snapshot = snapshot;
      output.set(timeframe, snapshot);
    }
    return output;
  }

  getSnapshot(symbol: string, timeframe: Timeframe): IchimokuAnalysisSnapshot | undefined {
    return this.existingSymbolStates(symbol)?.get(timeframe)?.snapshot;
  }

  getCandles(symbol: string, timeframe: Timeframe): readonly Candle[] {
    return [...(this.existingSymbolStates(symbol)?.get(timeframe)?.candles ?? [])];
  }

  listSnapshots(symbol: string): IchimokuAnalysisSnapshot[] {
    return [...(this.existingSymbolStates(symbol)?.values() ?? [])]
      .map(state => state.snapshot)
      .filter((snapshot): snapshot is IchimokuAnalysisSnapshot => snapshot !== undefined);
  }
}
