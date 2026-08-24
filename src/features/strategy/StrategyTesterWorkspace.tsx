import { useState } from "react";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import { contractFromTradingPair, tradingPairs, type Timeframe } from "@/data/tradingData";
import { useFuturesContracts } from "@/features/market/useFuturesContracts";
import StrategyTesterPanel from "./StrategyTesterPanel";

const fallbackContracts = tradingPairs.map(contractFromTradingPair);

interface StrategyTesterWorkspaceProps {
  onClose: () => void;
}

export default function StrategyTesterWorkspace({ onClose }: StrategyTesterWorkspaceProps) {
  const { contracts, selectedContract, setSelectedContract, contractsLoading, contractsError, retryContracts } = useFuturesContracts({ fallbackContracts });
  const [defaultTimeframe] = useState<Timeframe>("4H");

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-[#0b0e11]/95 px-2 py-2 backdrop-blur-sm sm:px-4 sm:py-4" role="dialog" aria-modal="true" aria-labelledby="strategy-tester-workspace-title">
      <div className="mx-auto min-h-full w-full max-w-[1180px] border border-[#2b3139] bg-[#181a20] shadow-2xl">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#2b3139] bg-[#111318]/95 px-3 py-3 backdrop-blur-xl sm:px-4">
          <div>
            <h1 id="strategy-tester-workspace-title" className="text-sm font-semibold text-[#eaecef]">Strategy Tester · Backtest Workspace</h1>
            <p className="mt-1 text-[10px] text-[#5e6673]">Chọn market rồi replay chiến lược trên dữ liệu lịch sử đã đóng.</p>
          </div>
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="strategy-tester-symbol">Market</label>
            <select
              id="strategy-tester-symbol"
              value={selectedContract.apiSymbol}
              onChange={(event) => {
                const next = contracts.find((contract) => contract.apiSymbol === event.target.value);
                if (next) setSelectedContract(next);
              }}
              disabled={contractsLoading}
              className="h-9 max-w-[180px] rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2.5 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50"
            >
              {contracts.map((contract) => <option key={contract.apiSymbol} value={contract.apiSymbol}>{contract.displaySymbol}</option>)}
            </select>
            <button type="button" onClick={onClose} className="ui-pressable h-9 rounded-[4px] border border-[#2b3139] px-3 text-xs font-medium text-[#b7bdc6] hover:border-[#474d57] hover:text-[#eaecef]">Đóng</button>
          </div>
        </header>

        {contractsError && (
          <div className="border-b border-[#4b421f] bg-[#3d3215] px-4 py-2 text-[10px] text-[#fcd535]">
            Không tải được danh sách Futures mới nhất. Đang dùng market dự phòng.
            <button type="button" onClick={retryContracts} className="ml-2 underline underline-offset-2">Thử lại</button>
          </div>
        )}

        <StrategyTesterPanel contract={selectedContract} defaultTimeframe={defaultTimeframe} />
      </div>
    </div>
  );
}
