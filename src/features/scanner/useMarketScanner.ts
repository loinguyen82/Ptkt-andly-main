import { useEffect, useRef, useState } from "react";
import { fetchFuturesTickers, type BinanceFuturesContract } from "@/api/binanceFutures";
import type { Timeframe } from "@/data/tradingData";
import { strategyScriptHash, type StrategyScript } from "@/features/strategy/strategyScript";
import {
  DEFAULT_SCANNER_TIMEFRAMES,
  MARKET_SCANNER_MAX_CONTRACTS,
  MARKET_SCANNER_MAX_JOBS,
  MarketScannerCache,
  rankScannerContracts,
  runMarketScan,
  type ScannerResult,
} from "./marketScanner";

export type { ScannerResult } from "./marketScanner";

export function useMarketScanner(contracts: BinanceFuturesContract[], strategyScript?: StrategyScript) {
  const [results, setResults] = useState<ScannerResult[]>([]);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const abortRef = useRef<AbortController | null>(null);
  const cacheRef = useRef(new MarketScannerCache());
  const strategyKey = strategyScript ? strategyScriptHash(strategyScript) : "none";

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setResults([]);
    setProgress(0);
    setRunning(false);
    setError(undefined);
    setNotice(strategyScript ? `Đã chọn bộ lọc “${strategyScript.name}”. Quét lại để áp dụng.` : undefined);
  }, [strategyKey]);

  const cancel = () => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    setNotice("Đã dừng quét. Kết quả hoàn tất gần nhất vẫn được giữ lại.");
  };

  const scan = async (requestedTimeframe?: Timeframe) => {
    if (abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setProgress(0);
    setError(undefined);
    setNotice(undefined);

    try {
      let rankingNotice: string | undefined;
      const rankedContracts = await fetchFuturesTickers({ signal: controller.signal })
        .then((tickers) => rankScannerContracts(contracts, tickers))
        .catch((cause: unknown) => {
          if (controller.signal.aborted) throw cause;
          rankingNotice = "Không tải được volume 24h; dùng thứ tự hợp đồng ổn định.";
          return rankScannerContracts(contracts);
        });

      const summary = await runMarketScan({
        contracts: rankedContracts,
        signal: controller.signal,
        maxContracts: MARKET_SCANNER_MAX_CONTRACTS,
        maxJobs: MARKET_SCANNER_MAX_JOBS,
        scanTimeframes: requestedTimeframe ? [requestedTimeframe] : DEFAULT_SCANNER_TIMEFRAMES,
        concurrency: 4,
        resultLimit: 100,
        cache: cacheRef.current,
        strategyScript,
        onProgress: (nextProgress) => {
          if (!controller.signal.aborted) setProgress(nextProgress);
        },
      });
      if (controller.signal.aborted) return;
      setResults(summary.results);
      setProgress(100);
      const scopeNotice = `Đã quét tối đa ${MARKET_SCANNER_MAX_CONTRACTS} hợp đồng USDT trên ${requestedTimeframe ? "1" : DEFAULT_SCANNER_TIMEFRAMES.length} khung thời gian.`;
      const strategyNotice = strategyScript
        ? `Bộ lọc “${strategyScript.name}” loại ${summary.strategyRejectedJobs} kết quả không đạt điều kiện.`
        : undefined;
      setNotice([
        rankingNotice,
        scopeNotice,
        strategyNotice,
        summary.skippedJobs > 0 ? `Bỏ qua ${summary.skippedJobs} job vượt ngân sách.` : undefined,
      ].filter(Boolean).join(" "));
      if (summary.failedJobs === summary.totalJobs && summary.totalJobs > 0) {
        setError("Không thể tải dữ liệu cho các thị trường cần quét.");
      } else if (summary.failedJobs > 0) {
        setError(`${summary.failedJobs}/${summary.totalJobs} lượt quét không tải được dữ liệu.`);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Bộ quét gặp lỗi.");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRunning(false);
      }
    }
  };

  return {
    scannerResults: results,
    scannerProgress: progress,
    scannerRunning: running,
    scannerError: error,
    scannerNotice: notice,
    scanMarket: scan,
    cancelMarketScan: cancel,
  };
}
