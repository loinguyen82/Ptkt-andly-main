import { useEffect, useMemo, useRef, useState } from "react";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import { summarizeGroupStrategyResults, type GroupStrategyCombination, type GroupStrategySummary } from "@/calibration/group-strategy-tester";
import { saveCalibrationSummary } from "@/calibration/calibration-storage";
import { runWalkForward, type WalkForwardResult } from "@/calibration/walk-forward";
import { contractFromTradingPair, tradingPairs, type Timeframe } from "@/data/tradingData";
import { resolveMtfTimeframes } from "@/features/market/mtf-timeframe-policy";
import { useFuturesContracts } from "@/features/market/useFuturesContracts";
import { plainTradingText } from "@/presentation/everyday-language";
import { loadHistoricalReplayCandles } from "@/replay/binance-replay-data";

interface Props {
  contract: BinanceFuturesContract;
  symbol: string;
  timeframe: Timeframe;
  onSaved?: () => void;
}

interface HistoricalWalkForward {
  candleCount: number;
  result?: WalkForwardResult;
}

const DAY = 24 * 60 * 60 * 1000;
const GROUP_FALLBACK_CONTRACTS = tradingPairs.map(contractFromTradingPair);
const GROUP_PREFERRED_SYMBOLS = ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT"] as const;

function peerGroup(contracts: readonly BinanceFuturesContract[], current: BinanceFuturesContract): BinanceFuturesContract[] {
  const bySymbol = new Map(contracts.map((item) => [item.apiSymbol, item]));
  bySymbol.set(current.apiSymbol, current);
  const output: BinanceFuturesContract[] = [current];
  for (const apiSymbol of GROUP_PREFERRED_SYMBOLS) {
    const candidate = bySymbol.get(apiSymbol);
    if (candidate && !output.some((item) => item.apiSymbol === candidate.apiSymbol)) output.push(candidate);
    if (output.length >= 5) break;
  }
  return output.slice(0, 5);
}

async function historicalWalkForward(
  contract: BinanceFuturesContract,
  symbol: string,
  timeframe: Timeframe,
  signal: AbortSignal,
  onProgress?: (loaded: number) => void,
): Promise<HistoricalWalkForward> {
  const now = Date.now();
  const startTime = now - 90 * DAY;
  const endTime = now - DAY;
  const mtf = resolveMtfTimeframes(timeframe);
  const requested = [...new Set<Timeframe>([timeframe, mtf.lower, mtf.higher, "1D"])] as Timeframe[];
  const progress = new Map<Timeframe, number>();
  const histories = await Promise.all(requested.map(async (requestedTimeframe) => {
    const candles = await loadHistoricalReplayCandles({
      contract,
      timeframe: requestedTimeframe,
      startTime,
      endTime,
      signal,
      onProgress: (count) => {
        progress.set(requestedTimeframe, count);
        onProgress?.([...progress.values()].reduce((sum, value) => sum + value, 0));
      },
    });
    return [requestedTimeframe, candles] as const;
  }));
  const series = Object.fromEntries(histories.map(([seriesTimeframe, candles]) => [
    seriesTimeframe,
    candles.map((candle) => ({ ...candle, closed: true })),
  ])) as Record<string, readonly { openTime: number; closeTime: number; open: number; high: number; low: number; close: number; volume: number; closed: boolean }[]>;
  const input = series[timeframe] ?? [];
  if (input.length < 40) return { candleCount: input.length };
  const trainBars = Math.min(120, Math.max(20, Math.floor(input.length * 0.6)));
  const testBars = Math.min(30, Math.max(10, Math.floor((input.length - trainBars) / 3)));
  const auxiliaryCandles = Object.fromEntries(Object.entries(series).filter(([seriesTimeframe]) => seriesTimeframe !== timeframe));
  return {
    candleCount: input.length,
    result: runWalkForward({
      segment: { symbol, timeframe, regime: "FOUR_TAB_PROTECTED_MTF_OOS", engineVersion: "v2.4-oos-protected" },
      candles: input,
      auxiliaryCandles,
      tickSize: contract.tickSize,
      trainBars,
      testBars,
      stepBars: testBars,
    }),
  };
}

function percent(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? "—" : `${Math.round(value * 100)}%`;
}

export default function WalkForwardCalibrationPanel({ contract, symbol, timeframe, onSaved }: Props) {
  const [summary, setSummary] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const [groupLoading, setGroupLoading] = useState(false);
  const [groupProgress, setGroupProgress] = useState<string>();
  const [groupSummary, setGroupSummary] = useState<GroupStrategySummary>();
  const [groupError, setGroupError] = useState<string>();
  const abortRef = useRef<AbortController>();
  const { contracts } = useFuturesContracts({ fallbackContracts: GROUP_FALLBACK_CONTRACTS });
  const groupContracts = useMemo(() => peerGroup(contracts, contract), [contracts, contract]);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = undefined;
    setLoading(false);
    setLoaded(0);
    setSummary(undefined);
    setGroupLoading(false);
    setGroupProgress(undefined);
    setGroupSummary(undefined);
    setGroupError(undefined);
  }, [contract.apiSymbol, timeframe]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setLoaded(0);
    try {
      const historical = await historicalWalkForward(contract, symbol, timeframe, controller.signal, setLoaded);
      if (!historical.result) {
        setSummary(`Binance chỉ trả ${historical.candleCount} nến đóng; cần ít nhất 40 nến.`);
        return;
      }
      const result = historical.result;
      saveCalibrationSummary(result.report);
      onSaved?.();
      const predicted = Math.round((result.report.meanPredictedProbability ?? 0) * 100);
      const observed = Math.round((result.report.observedHitRate ?? 0) * 100);
      const calibrationGap = Math.round(result.report.reliabilityError * 100);
      setSummary([
        `${historical.candleCount} nến đóng`,
        `${result.report.walkForward?.windowCount ?? 0} giai đoạn đã xem`,
        `${result.report.walkForward?.resolvedCount ?? 0} kết quả rõ ràng`,
        `${result.report.walkForward?.skippedWindowCount ?? 0} lần chưa có kế hoạch`,
        result.report.sampleCount > 0 ? `máy dự đoán ${predicted}% · thực tế chạm mục tiêu ${observed}% · lệch ${calibrationGap} điểm` : undefined,
        result.gate.allowed ? "đủ dữ liệu để tham khảo" : "cần thêm dữ liệu để kết luận",
      ].filter(Boolean).join(" · "));
    } catch (error) {
      if (!controller.signal.aborted) {
        setSummary(error instanceof Error ? plainTradingText(error.message) : "Không tải được dữ liệu để xem lại.");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = undefined;
        setLoading(false);
      }
    }
  };

  const runGroup = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setGroupLoading(true);
    setGroupError(undefined);
    setGroupSummary(undefined);
    try {
      const combinations: GroupStrategyCombination[] = [];
      for (let index = 0; index < groupContracts.length; index += 1) {
        const peer = groupContracts[index]!;
        setGroupProgress(`${peer.displaySymbol} · ${index + 1}/${groupContracts.length}`);
        const historical = await historicalWalkForward(peer, peer.displaySymbol, timeframe, controller.signal);
        if (!historical.result) continue;
        saveCalibrationSummary(historical.result.report);
        combinations.push({ symbol: peer.displaySymbol, timeframe, result: historical.result });
      }
      if (!combinations.length) {
        setGroupError("Chưa có thị trường nào đủ ít nhất 40 nến đóng để chạy nhóm.");
        return;
      }
      setGroupSummary(summarizeGroupStrategyResults(combinations));
      onSaved?.();
    } catch (error) {
      if (!controller.signal.aborted) {
        setGroupError(error instanceof Error ? plainTradingText(error.message) : "Không chạy được kiểm định nhóm.");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = undefined;
        setGroupLoading(false);
        setGroupProgress(undefined);
      }
    }
  };

  const busy = loading || groupLoading;

  return (
    <div className="space-y-2.5">
      <div className="rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 py-2.5 text-[10px] text-[#848e9c]">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium text-[#eaecef]">Xem lại 90 ngày gần đây</p>
          <div className="flex gap-1">
            {busy && (
              <button type="button" onClick={() => abortRef.current?.abort()} className="ui-pressable min-h-7 rounded-[3px] border border-[#f6465d]/40 px-2 text-[9px] text-[#f6465d]">
                Dừng
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => void run()} className="ui-pressable min-h-7 rounded-[3px] border border-[#4b421f] bg-[#3d3215]/30 px-2 text-[9px] font-medium text-[#fcd535] disabled:cursor-not-allowed disabled:opacity-40">
              {loading ? `Đã tải ${loaded} nến` : "Bắt đầu xem lại"}
            </button>
          </div>
        </div>
        <p>Hệ thống dùng đoạn trước để lập kế hoạch, rồi xem kế hoạch đó đã đi thế nào ở đoạn sau.</p>
        {summary && <p className="mt-1 text-[#f0b90b]">{summary}</p>}
      </div>

      <div className="rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 py-2.5 text-[10px] text-[#848e9c]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-medium text-[#eaecef]">Group Strategy Tester</p>
            <p className="text-[9px] text-[#5e6673]">Chạy cùng engine độc lập trên tối đa 5 thị trường rồi xếp hạng theo độ đủ mẫu trước, không gộp candle giữa các coin.</p>
          </div>
          <button type="button" disabled={busy || groupContracts.length < 2} onClick={() => void runGroup()} className="ui-pressable min-h-7 flex-none rounded-[3px] border border-[#2e5f52] bg-[#163b32]/30 px-2 text-[9px] font-medium text-[#0ecb81] disabled:cursor-not-allowed disabled:opacity-40">
            {groupLoading ? groupProgress ?? "Đang chạy…" : `Kiểm tra ${groupContracts.length} thị trường`}
          </button>
        </div>
        <p className="mt-1">Nhóm hiện tại: {groupContracts.map((item) => item.displaySymbol).join(" · ")}. Mỗi kết quả vẫn dùng rolling out-of-sample và provenance cutoff riêng.</p>
        {groupError && <p className="mt-1 text-[#f6465d]">{groupError}</p>}
        {groupSummary && (
          <div className="mt-2 border-t border-[#2b3139] pt-2">
            <p className="text-[#b7bdc6]">{groupSummary.combinationCount} tổ hợp · {groupSummary.totalSamples} kết quả rõ · hit có trọng số {percent(groupSummary.weightedObservedHitRate)} · trung vị {percent(groupSummary.medianObservedHitRate)} · độ lệch giữa coin {percent(groupSummary.hitRateSpread)}.</p>
            <ol className="mt-2 space-y-1">
              {groupSummary.combinations.map((row) => (
                <li key={`${row.symbol}:${row.timeframe}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-2 rounded-[3px] border border-[#2b3139] px-2 py-1.5">
                  <span className="text-[#5e6673]">#{row.rank}</span>
                  <span className="min-w-0 truncate text-[#b7bdc6]">{row.symbol} · {row.sampleCount} mẫu · chạm target {percent(row.observedHitRate)}</span>
                  <span className={row.gateAllowed ? "text-[#0ecb81]" : "text-[#fcd535]"}>{row.gateAllowed ? "đủ mẫu" : "chưa đủ"}</span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-[9px] text-[#5e6673]">Bảng này đo khả năng tổng quát hóa của cùng một logic qua nhiều thị trường; không phải cam kết lợi nhuận và không tự sửa engine theo coin thắng.</p>
          </div>
        )}
      </div>
    </div>
  );
}
