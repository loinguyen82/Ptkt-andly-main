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

const SCANNER_PROGRESS_RENDER_STEP = 3;
const SCANNER_UI_CONCURRENCY = 2;
const SCANNER_VISIBLE_RESULT_LIMIT = 50;
const SCANNER_CACHE_TTL_MS = 5 * 60_000;
const SCANNER_BATCH_PAUSE_MS = 40;

function loadPersistedScannerStrategy(): StrategyScript | undefined {
  return resolveSelectedScannerStrategy(loadStrategyScriptLibrary(), loadSelectedScannerStrategyId());
}

function sortVisibleResults(results: Iterable<ScannerResult>): ScannerResult[] {
  return [...results]
    .sort((left, right) => right.score - left.score || left.symbol.localeCompare(right.symbol) || left.timeframe.localeCompare(right.timeframe))
    .slice(0, SCANNER_VISIBLE_RESULT_LIMIT);
}

function pauseBetweenScannerBatches(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, SCANNER_BATCH_PAUSE_MS));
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
    setNotice("Đã dừng quét. Kết quả từ các lô đã hoàn tất vẫn được giữ lại.");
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
        .then((tickers) => rankScannerContracts(contracts, tickers, contracts.length))
        .catch((cause: unknown) => {
          if (controller.signal.aborted) throw cause;
          rankingNotice = "Không tải được khối lượng 24h; vẫn quét toàn bộ theo thứ tự hợp đồng ổn định.";
          return rankScannerContracts(contracts, [], contracts.length);
        });
      if (controller.signal.aborted) return;

      const scanTimeframes: readonly Timeframe[] = requestedTimeframe ? [requestedTimeframe] : DEFAULT_SCANNER_TIMEFRAMES;
      const totalJobs = rankedContracts.length * scanTimeframes.length;
      const mergedResults = new Map<string, ScannerResult>();
      let completedJobs = 0;
      let failedJobs = 0;
      let skippedJobs = 0;
      let strategyRejectedJobs = 0;

      if (totalJobs === 0) {
        setResults([]);
        publishedProgressRef.current = 100;
        setProgress(100);
      }

      for (let offset = 0; offset < rankedContracts.length; offset += MARKET_SCANNER_MAX_CONTRACTS) {
        if (controller.signal.aborted) return;
        const batchContracts = rankedContracts.slice(offset, offset + MARKET_SCANNER_MAX_CONTRACTS);
        const completedBeforeBatch = completedJobs;
        const summary = await runMarketScan({
          contracts: batchContracts,
          signal: controller.signal,
          maxContracts: MARKET_SCANNER_MAX_CONTRACTS,
          maxJobs: MARKET_SCANNER_MAX_JOBS,
          scanTimeframes,
          // Two workers keep request/CPU pressure bounded on phones. The full
          // universe is covered by sequential batches instead of one huge burst.
          concurrency: SCANNER_UI_CONCURRENCY,
          // Keep every result from this small batch in memory; only the merged
          // visible list is capped to avoid a large DOM.
          resultLimit: MARKET_SCANNER_MAX_JOBS,
          cache: cacheRef.current,
          positiveTtlMs: SCANNER_CACHE_TTL_MS,
          negativeTtlMs: SCANNER_CACHE_TTL_MS,
          strategyScript: activeStrategy,
          onProgress: (_localProgress, completedInBatch) => {
            if (controller.signal.aborted || totalJobs === 0) return;
            const globalCompleted = completedBeforeBatch + completedInBatch;
            const nextProgress = Math.round((globalCompleted / totalJobs) * 100);
            const publishedProgress = publishedProgressRef.current;
            if (nextProgress < 100 && nextProgress - publishedProgress < SCANNER_PROGRESS_RENDER_STEP) return;
            publishedProgressRef.current = nextProgress;
            setProgress(nextProgress);
          },
        });
        if (controller.signal.aborted) return;

        completedJobs += summary.completedJobs;
        failedJobs += summary.failedJobs;
        skippedJobs += summary.skippedJobs;
        strategyRejectedJobs += summary.strategyRejectedJobs;
        for (const result of summary.results) {
          mergedResults.set(`${result.symbol}:${result.timeframe}`, result);
        }
        setResults(sortVisibleResults(mergedResults.values()));

        // Give rendering/input a short turn between batches so a several-
        // hundred-symbol scan does not make the rest of the dashboard feel stuck.
        if (offset + MARKET_SCANNER_MAX_CONTRACTS < rankedContracts.length) {
          await pauseBetweenScannerBatches(controller.signal);
        }
      }

      if (controller.signal.aborted) return;
      setResults(sortVisibleResults(mergedResults.values()));
      publishedProgressRef.current = 100;
      setProgress(100);
      const scopeNotice = `Đã quét toàn bộ ${rankedContracts.length} hợp đồng USDT trên ${scanTimeframes.length} khung thời gian, ưu tiên thứ tự theo khối lượng giao dịch 24h.`;
      const strategyNotice = activeStrategy
        ? `Bộ lọc “${activeStrategy.name}” loại ${strategyRejectedJobs} kết quả không đạt điều kiện.`
        : undefined;
      setNotice([
        rankingNotice,
        scopeNotice,
        strategyNotice,
        skippedJobs > 0 ? `Bỏ qua ${skippedJobs} job vượt ngân sách từng lô.` : undefined,
      ].filter(Boolean).join(" "));
      if (failedJobs === totalJobs && totalJobs > 0) {
        setError("Không thể tải dữ liệu cho các thị trường cần quét.");
      } else if (failedJobs > 0) {
        setError(`${failedJobs}/${totalJobs} lượt quét không tải được dữ liệu.`);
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
