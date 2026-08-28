import { useEffect, useState } from "react";
import {
  fetchFuturesContracts,
  fetchFuturesTickers,
  type BinanceFuturesContract,
  type BinanceFuturesTicker,
} from "@/api/binanceFutures";

interface UseFuturesContractsOptions {
  fallbackContracts: BinanceFuturesContract[];
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function sortContractsByTradingVolume(
  contracts: readonly BinanceFuturesContract[],
  tickers: readonly BinanceFuturesTicker[],
): BinanceFuturesContract[] {
  const volumeBySymbol = new Map(tickers.map((ticker) => [ticker.apiSymbol, ticker.quoteVolume]));
  return contracts.slice().sort((left, right) => {
    const leftVolume = volumeBySymbol.get(left.apiSymbol);
    const rightVolume = volumeBySymbol.get(right.apiSymbol);
    if (leftVolume !== undefined || rightVolume !== undefined) {
      const volumeDifference = (rightVolume ?? -1) - (leftVolume ?? -1);
      if (volumeDifference !== 0) return volumeDifference;
    }
    const quoteDifference = left.quoteAsset.localeCompare(right.quoteAsset);
    if (quoteDifference !== 0) return quoteDifference;
    const leftOnboard = left.onboardDate > 0 ? left.onboardDate : Number.MAX_SAFE_INTEGER;
    const rightOnboard = right.onboardDate > 0 ? right.onboardDate : Number.MAX_SAFE_INTEGER;
    return leftOnboard - rightOnboard || left.apiSymbol.localeCompare(right.apiSymbol);
  });
}

export function useFuturesContracts({ fallbackContracts }: UseFuturesContractsOptions) {
  const [contracts, setContracts] = useState<BinanceFuturesContract[]>(fallbackContracts);
  const [selectedContract, setSelectedContract] = useState<BinanceFuturesContract>(fallbackContracts[0]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);

    const contractsRequest = fetchFuturesContracts({ signal: controller.signal });
    const tickersRequest = fetchFuturesTickers({ signal: controller.signal });

    void contractsRequest
      .then((nextContracts) => {
        if (controller.signal.aborted) return;
        setContracts(nextContracts);
        setSelectedContract((current) =>
          nextContracts.find((contract) => contract.apiSymbol === current.apiSymbol) ?? nextContracts[0],
        );
      })
      .catch((nextError: unknown) => {
        if (!controller.signal.aborted) {
          setError(errorMessage(nextError, "Không thể cập nhật danh sách Binance Futures."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    // The selector can render the exchange list immediately. When the single
    // all-symbol 24h ticker snapshot arrives, reorder it by quote volume so the
    // most actively traded contracts appear first without extra per-symbol calls.
    void Promise.all([contractsRequest, tickersRequest])
      .then(([nextContracts, tickers]) => {
        if (controller.signal.aborted) return;
        setContracts(sortContractsByTradingVolume(nextContracts, tickers));
      })
      .catch(() => {
        // Volume ranking is an enhancement only; exchangeInfo remains usable.
      });

    return () => controller.abort();
  }, [attempt]);

  return {
    contracts,
    selectedContract,
    setSelectedContract,
    contractsLoading: loading,
    contractsError: error,
    retryContracts: () => setAttempt((current) => current + 1),
  };
}
