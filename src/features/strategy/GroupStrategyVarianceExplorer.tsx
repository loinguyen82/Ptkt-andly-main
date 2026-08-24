import { useEffect, useMemo, useState } from "react";
import { summarizeGroupBacktestResults, type GroupBacktestSummary } from "@/calibration/group-strategy-tester";
import {
  clearStrategyTesterSessionCohort,
  strategyTesterSessionSnapshot,
  STRATEGY_TESTER_SESSION_EVENT,
  type StrategyTesterSessionSnapshot,
} from "./strategyTesterSession";

function formatPercent(value: number | undefined, digits = 1): string {
  return value === undefined ? "—" : `${(value * 100).toFixed(digits)}%`;
}

function groupSummary(snapshot: StrategyTesterSessionSnapshot): GroupBacktestSummary | undefined {
  if (!snapshot.latestCohortKey) return undefined;
  const members = snapshot.runs.filter((row) => row.cohortKey === snapshot.latestCohortKey);
  if (members.length === 0) return undefined;
  return summarizeGroupBacktestResults(members.map((row) => ({
    symbol: row.symbol,
    timeframe: row.timeframe,
    result: row.result,
  })));
}

export default function GroupStrategyVarianceExplorer() {
  const [snapshot, setSnapshot] = useState(strategyTesterSessionSnapshot);

  useEffect(() => {
    const refresh = () => setSnapshot(strategyTesterSessionSnapshot());
    window.addEventListener(STRATEGY_TESTER_SESSION_EVENT, refresh);
    return () => window.removeEventListener(STRATEGY_TESTER_SESSION_EVENT, refresh);
  }, []);

  const latestRows = useMemo(
    () => snapshot.latestCohortKey
      ? snapshot.runs.filter((row) => row.cohortKey === snapshot.latestCohortKey)
      : [],
    [snapshot],
  );
  const summary = useMemo(() => groupSummary(snapshot), [snapshot]);
  const policy = latestRows[0];

  if (!summary || !policy) {
    return (
      <section className="border-t border-[#2b3139] bg-[#0b0e11] px-3 py-4 sm:px-4" aria-labelledby="group-strategy-variance-title">
        <h2 id="group-strategy-variance-title" className="text-xs font-semibold text-[#eaecef]">Group Strategy Tester · Variance Explorer</h2>
        <p className="mt-1 max-w-3xl text-[10px] leading-5 text-[#5e6673]">
          Chạy Strategy Tester ít nhất một lần. Các lần chạy có cùng strategy config, data depth và test-window policy sẽ tự vào cùng cohort; khác policy sẽ không bị trộn.
        </p>
      </section>
    );
  }

  return (
    <section className="border-t border-[#2b3139] bg-[#0b0e11]" aria-labelledby="group-strategy-variance-title">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2b3139] px-3 py-3 sm:px-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="group-strategy-variance-title" className="text-xs font-semibold text-[#eaecef]">Group Strategy Tester · Variance Explorer</h2>
            <span className="rounded-[3px] border border-[#2b3139] bg-[#181a20] px-1.5 py-0.5 text-[9px] text-[#848e9c]">{summary.combinationCount} member{summary.combinationCount === 1 ? "" : "s"}</span>
          </div>
          <p className="mt-1 text-[10px] leading-5 text-[#5e6673]">
            Cohort hiện tại · {policy.requestedBars} bars · test window {policy.testWindowPercent}% · {summary.direction} · chỉ aggregate kết quả protected đã chạy, không pool candles/trades.
          </p>
        </div>
        <button
          type="button"
          onClick={() => clearStrategyTesterSessionCohort(snapshot.latestCohortKey)}
          className="ui-pressable h-8 rounded-[3px] border border-[#2b3139] px-2.5 text-[10px] font-medium text-[#848e9c] hover:border-[#474d57] hover:text-[#eaecef]"
        >
          Xóa cohort
        </button>
      </div>

      <div className="grid grid-cols-2 border-b border-[#2b3139] sm:grid-cols-4 xl:grid-cols-8">
        {[
          ["Members", String(summary.combinationCount)],
          ["Trades", summary.totalTrades.toLocaleString("en-US")],
          ["Weighted win", formatPercent(summary.weightedWinRate)],
          ["Profitable", `${summary.profitableCombinationCount}/${summary.combinationCount}`],
          ["Zero trade", String(summary.zeroTradeCombinationCount)],
          ["Mean return", formatPercent(summary.meanNetReturn)],
          ["Return spread", formatPercent(summary.netReturnSpread)],
          ["Worst DD", formatPercent(summary.worstMaxDrawdown)],
        ].map(([label, value]) => (
          <div key={label} className="border-b border-r border-[#2b3139] bg-[#111318] px-3 py-2.5 last:border-r-0">
            <p className="text-[9px] text-[#5e6673]">{label}</p>
            <p className="mt-1 font-mono text-xs font-semibold text-[#eaecef]">{value}</p>
          </div>
        ))}
      </div>

      {summary.combinationCount < 2 && (
        <div className="border-b border-[#2b3139] bg-[#181a20] px-3 py-2 text-[10px] text-[#848e9c] sm:px-4">
          Cần thêm ít nhất một symbol/timeframe cùng cohort để variance có ý nghĩa so sánh. Đổi market hoặc timeframe rồi chạy lại với cùng config/depth/test window.
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="min-w-[860px] w-full text-left text-[10px]">
          <thead className="bg-[#181a20] text-[#5e6673]">
            <tr>
              <th className="px-3 py-2 font-medium">Rank</th>
              <th className="px-3 py-2 font-medium">Market</th>
              <th className="px-3 py-2 font-medium">TF</th>
              <th className="px-3 py-2 font-medium">Trades</th>
              <th className="px-3 py-2 font-medium">Win rate</th>
              <th className="px-3 py-2 font-medium">Net return</th>
              <th className="px-3 py-2 font-medium">Max DD</th>
              <th className="px-3 py-2 font-medium">Evaluated</th>
              <th className="px-3 py-2 font-medium">No next-open</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2b3139] bg-[#111318]">
            {summary.combinations.map((row) => (
              <tr key={`${row.symbol}:${row.timeframe}`}>
                <td className="px-3 py-2 font-mono text-[#848e9c]">#{row.rank}</td>
                <td className="px-3 py-2 font-medium text-[#eaecef]">{row.symbol}</td>
                <td className="px-3 py-2 text-[#b7bdc6]">{row.timeframe}</td>
                <td className="px-3 py-2 font-mono text-[#b7bdc6]">{row.totalTrades}</td>
                <td className="px-3 py-2 font-mono text-[#b7bdc6]">{formatPercent(row.winRate)}</td>
                <td className={`px-3 py-2 font-mono font-medium ${row.netReturn > 0 ? "text-[#0ecb81]" : row.netReturn < 0 ? "text-[#f6465d]" : "text-[#b7bdc6]"}`}>{formatPercent(row.netReturn, 2)}</td>
                <td className="px-3 py-2 font-mono text-[#b7bdc6]">{formatPercent(row.maxDrawdown, 2)}</td>
                <td className="px-3 py-2 font-mono text-[#848e9c]">{row.evaluatedCutoffs}</td>
                <td className="px-3 py-2 font-mono text-[#848e9c]">{row.skippedEntrySignalsWithoutNextBar}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="border-t border-[#2b3139] px-3 py-2 text-[9px] leading-4 text-[#5e6673] sm:px-4">
        <p>Median win {formatPercent(summary.medianWinRate)} · win spread {formatPercent(summary.winRateSpread)} · median return {formatPercent(summary.medianNetReturn)} · mean DD {formatPercent(summary.meanMaxDrawdown)}.</p>
        <p className="truncate" title={summary.strategyConfigHash}>strategyConfigHash · {summary.strategyConfigHash}</p>
      </div>
    </section>
  );
}
