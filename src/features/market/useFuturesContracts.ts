import { useEffect, useState } from "react";
import {
  fetchFuturesContracts,
  type BinanceFuturesContract,
} from "@/api/binanceFutures";

interface UseFuturesContractsOptions {
  fallbackContracts: BinanceFuturesContract[];
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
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

    void fetchFuturesContracts({ signal: controller.signal })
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
