import { useEffect, useRef, useState } from "react";
import { fetchFuturesTickers, type BinanceFuturesContract } from "@/api/binanceFutures";
import type { Timeframe } from "@/data/tradingData";
import { strategyScriptHash, type StrategyScript } from "@/features/strategy/strategyScript";
import {
  loadSelectedScannerStrategyId,
  loadStrategyScriptLibrary,
  resolveSelectedScannerStrategy,
  SCANNER_STRATEGY_SELECTION_EVENT,
  STRATEGY_SCRIPT_LIBRARY_EVENT,
} from "@/features/strategy/strategyScriptLibrary";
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

const SCANNER_PROGRESS_RENDER_STEP = 4;
const SCANNER_UI_CONCURRENCY = 2;
const SCANNER_VISIBLE_RESULT_LIMIT = 50;

function loadPersistedScannerStrategy(): StrategyScript | undefined {
  return resolveSelectedScannerStrategy(loadStrategyScriptLibrary(), loadSelectedScannerStrategyId());
}

export function useMarketScanner(contracts: BinanceFuturesContract[], strategyScript?: StrategyScript) {
  const [results, setResults] = useState<ScannerResult[]>([]);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [persistedStrategy, setPersistedStrategy] = useState<StrategyScript | undefined>(() => strategyScript ? undefined : loadPersistedScannerStrategy());
  const abortRef = useRef<AbortController | null>(null);
  const cacheRef = useRef(new MarketScannerCache());
  const publishedProgressRef = useRef(0);
  const activeStrategy = strategyScript ?? persistedStrategy;
  const strategyKey = activeStrategy ? strategyScriptHash(activeStrategy) : "none";
  const strategyName = activeStrategy?.name;

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (strategyScript || typeof window === "undefined") return;
    const onStrategyLibraryChange = () => setPersistedStrategy(loadPersistedScannerStrategy());
    window.addEventListener(SCANNER_STRATEGY_SELECTION_EVENT, onStrategyLibraryChange);
    window.addEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, onStrategyLibraryChange);
    return () => {
      window.removeEventListener(SCANNER_STRATEGY_SELECTION_EVENT, onStrategyLibraryChange);
      window.removeEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, onStrategyLibraryChange);
    };
  }, [strategyScript]);
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    publishedProgressRef.current = 0;
    setResults([]);
    setProgress(0);
    setRunning(false);
    setError(undefined);
    setNotice(strategyName ? `Đã chọn bộ lọc “${strategyName}”. Quét lại để áp dụng.` : undefined);
  }, [strategyKey, strategyName]);

  const cancel = () => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    setNotice("Đã dừng quét. Kết quả hoàn tất gần nhất vẫn được giữ lại.");
  };

  const scan = async (requestedTimeframe?: Timeframe) => {
    if (abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    publishedProgressRef.current = 0;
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
        // Keep the exact scan scope/engine logic, but avoid four CPU-heavy
        // analyses completing in the same main-thread burst on mobile devices.
        concurrency: SCANNER_UI_CONCURRENCY,
        // The engine still evaluates every scheduled job. Only the final DOM
        // list is capped so large scans do not mount 100 result cards at once.
        resultLimit: SCANNER_VISIBLE_RESULT_LIMIT,
        cache: cacheRef.current,
        strategyScript: activeStrategy,
        onProgress: (nextProgress) => {
          if (controller.signal.aborted) return;
          const publishedProgress = publishedProgressRef.current;
          if (nextProgress < 100 && nextProgress - publishedProgress < SCANNER_PROGRESS_RENDER_STEP) return;
          publishedProgressRef.current = nextProgress;
          setProgress(nextProgress);
        },
      });
      if (controller.signal.aborted) return;
      setResults(summary.results);
      publishedProgressRef.current = 100;
      setProgress(100);
      const scopeNotice = `Đã quét tối đa ${MARKET_SCANNER_MAX_CONTRACTS} hợp đồng USDT trên ${requestedTimeframe ? "1" : DEFAULT_SCANNER_TIMEFRAMES.length} khung thời gian.`;
      const strategyNotice = activeStrategy
        ? `Bộ lọc “${activeStrategy.name}” loại ${summary.strategyRejectedJobs} kết quả không đạt điều kiện.`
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
