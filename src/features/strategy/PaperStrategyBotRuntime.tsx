import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { binanceIntervalByTimeframe, type Timeframe } from "@/data/tradingData";
import {
  createMarketSeriesKey,
  marketDataStore,
  type MarketSeriesKey,
} from "@/features/market/market-data-store";
import { usePortfolioRuntimeCommands } from "@/features/futures-demo/portfolio-runtime-context";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import {
  currentFourTabRuntimeSnapshot,
  subscribeFourTabRuntimeSnapshot,
} from "@/runtime/four-tab-snapshot-bus";
import {
  evaluatePaperStrategyBotAtClose,
  executePaperStrategyBotPendingAtNextOpen,
} from "./paperStrategyBot";
import {
  loadPaperStrategyBotSession,
  savePaperStrategyBotSession,
  subscribePaperStrategyBotSession,
  updatePaperStrategyBotSession,
} from "./paperStrategyBotSession";

function botSeriesKey(apiSymbol: string, timeframe: Timeframe): MarketSeriesKey {
  return createMarketSeriesKey(apiSymbol, binanceIntervalByTimeframe[timeframe]);
}

function sameSnapshotContext(snapshot: FourTabAnalysisSnapshot, symbol: string, timeframe: string): boolean {
  return snapshot.symbol.trim().toUpperCase() === symbol.trim().toUpperCase()
    && snapshot.primaryTimeframe === timeframe;
}

export default function PaperStrategyBotRuntime() {
  const { runLocalOnlyTransaction } = usePortfolioRuntimeCommands();
  const snapshot = useSyncExternalStore(
    subscribeFourTabRuntimeSnapshot,
    currentFourTabRuntimeSnapshot,
    () => null,
  );
  const [sessionRevision, setSessionRevision] = useState(0);
  const session = useMemo(() => {
    void sessionRevision;
    return loadPaperStrategyBotSession();
  }, [sessionRevision]);

  useEffect(() => subscribePaperStrategyBotSession(() => {
    setSessionRevision((revision) => revision + 1);
  }), []);

  useEffect(() => {
    const current = loadPaperStrategyBotSession();
    if (!current || !snapshot || !sameSnapshotContext(snapshot, current.bot.symbol, current.bot.timeframe)) return;
    const key = botSeriesKey(current.bot.apiSymbol, current.bot.timeframe);
    const series = marketDataStore.getSnapshot(key);
    try {
      // Confirmed-close snapshots are the trigger for strategy evaluation.
      // Read the latest paper account only when that trigger runs instead of
      // subscribing this runtime to high-frequency mark-only account updates.
      const result = runLocalOnlyTransaction((latestAccount) => ({
        account: latestAccount,
        value: evaluatePaperStrategyBotAtClose(
          current.bot,
          current.state,
          snapshot,
          series,
          latestAccount,
        ),
      }));
      if (result.state !== current.state || result.event || current.error) {
        savePaperStrategyBotSession(updatePaperStrategyBotSession(
          current,
          result.state,
          result.event,
          undefined,
        ));
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Paper Strategy Bot evaluation failed";
      if (current.error !== message) {
        savePaperStrategyBotSession(updatePaperStrategyBotSession(current, current.state, undefined, message));
      }
    }
  }, [runLocalOnlyTransaction, session?.bot.id, session?.state.lastEvaluatedCutoff, snapshot]);

  useEffect(() => {
    const active = loadPaperStrategyBotSession();
    if (!active) return undefined;
    const key = botSeriesKey(active.bot.apiSymbol, active.bot.timeframe);

    const processPending = () => {
      const current = loadPaperStrategyBotSession();
      if (!current?.state.pending) return;
      const currentKey = botSeriesKey(current.bot.apiSymbol, current.bot.timeframe);
      if (currentKey.id !== key.id) return;
      const series = marketDataStore.getSnapshot(currentKey);
      try {
        const result = runLocalOnlyTransaction((latestAccount) => {
          const execution = executePaperStrategyBotPendingAtNextOpen(
            current.bot,
            current.state,
            series,
            latestAccount,
          );
          return { account: execution.account, value: execution };
        });
        if (result.state !== current.state || result.event || current.error) {
          savePaperStrategyBotSession(updatePaperStrategyBotSession(
            current,
            result.state,
            result.event,
            undefined,
          ));
        }
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "Paper Strategy Bot execution failed";
        if (current.error !== message) {
          savePaperStrategyBotSession(updatePaperStrategyBotSession(current, current.state, undefined, message));
        }
      }
    };

    const unsubscribe = marketDataStore.subscribe(key, processPending, { includeRunning: true });
    processPending();
    return unsubscribe;
  }, [runLocalOnlyTransaction, session?.bot.id, session?.bot.configHash]);

  return null;
}
