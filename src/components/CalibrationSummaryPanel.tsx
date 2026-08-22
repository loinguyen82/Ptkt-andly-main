import { loadCalibrationSummaries } from "@/calibration/calibration-storage";
import { probabilityGate } from "@/calibration/confidence-calibration";

interface Props {
  symbol: string;
  timeframe: string;
  /** Advances whenever a sibling calibration run has persisted a report. */
  revision?: number;
}

export default function CalibrationSummaryPanel({ symbol, timeframe, revision: _revision = 0 }: Props) {
  // The report is persisted outside React state. Consume the revision so this
  // sibling re-reads storage immediately after a completed walk-forward run.
  void _revision;
  const reports = loadCalibrationSummaries().filter((report) => report.segment.symbol === symbol && report.segment.timeframe === timeframe);
  const latest = reports.at(-1);
  const gate = probabilityGate(latest);
  const comparison = latest && latest.sampleCount > 0
    ? ` Máy dự đoán trung bình ${Math.round((latest.meanPredictedProbability ?? 0) * 100)}%, thực tế chạm mục tiêu ${Math.round((latest.observedHitRate ?? 0) * 100)}%, lệch ${Math.round(latest.reliabilityError * 100)} điểm.`
    : "";
  return (
    <div className="rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 py-2.5 text-[10px] leading-4 text-[#848e9c]">
      <p className="font-medium text-[#eaecef]">Đối chiếu với dữ liệu cũ</p>
      <p>{latest ? `Đã xem lại ${latest.sampleCount} kết quả · ${gate.allowed ? "đủ dữ liệu để tham khảo" : "cần thêm dữ liệu để kết luận"}.${comparison}` : "Chưa chạy lần đối chiếu nào cho thị trường và khung này."}</p>
      <p>Mức độ rõ chỉ là cách mô tả tín hiệu, không phải xác suất thắng.</p>
    </div>
  );
}
