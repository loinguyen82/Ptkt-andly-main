export interface TimeframeState<T> { readonly symbol: string; readonly timeframe: string; readonly candles: readonly T[]; readonly lastClosedTime?: number; }
export class TimeframeStateStore<T> {
  private readonly states = new Map<string, TimeframeState<T>>();
  get(symbol: string, timeframe: string) { return this.states.get(`${symbol}:${timeframe}`); }
  set(state: TimeframeState<T>) {
    if (!state.symbol.trim() || !state.timeframe.trim()) throw new Error("Timeframe state requires symbol and timeframe");
    if (state.lastClosedTime !== undefined && !Number.isFinite(state.lastClosedTime)) throw new Error("lastClosedTime must be finite");
    const previous = this.get(state.symbol, state.timeframe);
    if (
      previous?.lastClosedTime !== undefined &&
      state.lastClosedTime !== undefined &&
      state.lastClosedTime < previous.lastClosedTime
    ) {
      throw new Error("Cannot replace timeframe state with older data");
    }
    this.states.set(`${state.symbol}:${state.timeframe}`, state);
  }
  shouldUpdate(symbol: string, timeframe: string, closedTime: number) {
    if (!Number.isFinite(closedTime)) throw new Error("closedTime must be finite");
    const previous = this.get(symbol, timeframe)?.lastClosedTime;
    return previous === undefined || closedTime > previous;
  }
}
