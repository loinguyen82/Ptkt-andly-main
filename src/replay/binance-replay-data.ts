import { fetchHistoricalFuturesKlines, type BinanceFuturesContract, type BinanceFuturesKline } from "@/api/binanceFutures";
import { binanceIntervalByTimeframe, type Timeframe } from "@/data/tradingData";

export interface HistoricalReplayRequest { contract: BinanceFuturesContract; timeframe: Timeframe; startTime: number; endTime: number; signal?: AbortSignal; onProgress?: (loaded: number) => void; }

export async function loadHistoricalReplayCandles({ contract, timeframe, startTime, endTime, signal, onProgress }: HistoricalReplayRequest): Promise<readonly BinanceFuturesKline[]> {
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime >= endTime) throw new Error("Khoảng thời gian replay không hợp lệ.");
  const interval = binanceIntervalByTimeframe[timeframe];
  const candles = await fetchHistoricalFuturesKlines({ apiSymbol: contract.apiSymbol, interval, startTime, endTime, signal, onPage: onProgress });
  return candles;
}
