import { useEffect, useRef, useState } from "react";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import type { Timeframe } from "@/data/tradingData";
import { runWalkForward } from "@/calibration/walk-forward";
import { saveCalibrationSummary } from "@/calibration/calibration-storage";
import { loadHistoricalReplayCandles } from "@/replay/binance-replay-data";
import { plainTradingText } from "@/presentation/everyday-language";

interface Props {
  contract: BinanceFuturesContract;
  symbol: string;
  timeframe: Timeframe;
  onSaved?: () => void;
}

const DAY = 24 * 60 * 60 * 1000;

export default function WalkForwardCalibrationPanel({ contract, symbol, timeframe, onSaved }: Props) {
  const [summary, setSummary] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const abortRef = useRef<AbortController>();

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = undefined;
    setLoading(false);
    setLoaded(0);
    setSummary(undefined);
  }, [contract.apiSymbol, timeframe]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setLoaded(0);
    try {
      const historical = await loadHistoricalReplayCandles({
        contract,
        timeframe,
        startTime: Date.now() - 90 * DAY,
        endTime: Date.now() - DAY,
        signal: controller.signal,
        onProgress: setLoaded,
      });
      const input = historical.map((candle) => ({ ...candle, closed: true }));
      if (input.length < 40) {
        setSummary(`Binance chỉ trả ${input.length} nến đóng; cần ít nhất 40 nến.`);
        return;
      }
      const trainBars = Math.min(120, Math.max(20, Math.floor(input.length * 0.6)));
      const testBars = Math.min(30, Math.max(10, Math.floor((input.length - trainBars) / 3)));
      const result = runWalkForward({
        segment: { symbol, timeframe, regime: "FOUR_TAB_TRAIN_SLICE_OOS", engineVersion: "v2.3-oos" },
        candles: input,
        tickSize: contract.tickSize,
        trainBars,
        testBars,
        stepBars: testBars,
      });
      saveCalibrationSummary(result.report);
      onSaved?.();
      const predicted = Math.round((result.report.meanPredictedProbability ?? 0) * 100);
      const observed = Math.round((result.report.observedHitRate ?? 0) * 100);
      const calibrationGap = Math.round(result.report.reliabilityError * 100);
      setSummary([
        `${input.length} nến đóng`,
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

  return (
    <div className="rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 py-2.5 text-[10px] text-[#848e9c]">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-[#eaecef]">Xem lại 90 ngày gần đây</p>
        <div className="flex gap-1">
          {loading && (
            <button type="button" onClick={() => abortRef.current?.abort()} className="ui-pressable min-h-7 rounded-[3px] border border-[#f6465d]/40 px-2 text-[9px] text-[#f6465d]">
              Dừng
            </button>
          )}
          <button type="button" disabled={loading} onClick={() => void run()} className="ui-pressable min-h-7 rounded-[3px] border border-[#4b421f] bg-[#3d3215]/30 px-2 text-[9px] font-medium text-[#fcd535] disabled:cursor-not-allowed disabled:opacity-40">
            {loading ? `Đã tải ${loaded} nến` : "Bắt đầu xem lại"}
          </button>
        </div>
      </div>
      <p>Hệ thống dùng đoạn trước để lập kế hoạch, rồi xem kế hoạch đó đã đi thế nào ở đoạn sau.</p>
      {summary && <p className="mt-1 text-[#f0b90b]">{summary}</p>}
    </div>
  );
}
