import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";

interface Props {
  snapshot: FourTabAnalysisSnapshot | null;
}

const scenarioStateLabels: Readonly<Record<FourTabAnalysisSnapshot["decisionScenario"]["state"], string>> = {
  WAIT: "Đang chờ dữ liệu rõ hơn",
  WATCH: "Đang chờ tín hiệu rõ hơn",
  FORMING: "Giá đang vượt vùng nhưng chưa đủ xác nhận",
  CONFIRMED: "Giá đã vượt vùng; đang chờ quay lại kiểm tra",
  RETESTING: "Giá đang kiểm tra lại vùng; chưa xác nhận phản ứng",
  REACTION_CONFIRMED: "Phản ứng tại vùng vào đã được xác nhận",
  WEAKENING: "Kế hoạch đang yếu đi",
  INVALIDATED: "Kế hoạch trước không còn đúng",
  NO_TRADE: "Chưa có kế hoạch đủ rõ",
};

export default function FourTabDiagnostics({ snapshot }: Props) {
  if (!snapshot) return null;
  const coverage = snapshot.dataCoverage;
  const sourceCount = Object.keys(snapshot.engineSnapshotIds).length;
  const availableFrames = coverage?.availableTimeframes.join(", ");

  return (
    <details key={snapshot.snapshotId} className="engine-update-frame rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 py-2.5 text-[10px] text-[#848e9c]" data-engine-snapshot={snapshot.snapshotId}>
      <summary className="ui-pressable cursor-pointer font-medium text-[#b7bdc6]">Tình trạng dữ liệu</summary>
      <div className="ui-panel-enter mt-2 space-y-1 leading-4">
        <p>Cập nhật lúc {new Date(snapshot.asOfCloseTime).toLocaleString("vi-VN")}.</p>
        <p>{sourceCount ? `${sourceCount} nhóm dữ liệu đang hỗ trợ kế hoạch.` : "Chưa có nhóm dữ liệu hỗ trợ."}</p>
        <p>{availableFrames ? `Đang đọc các khung ${availableFrames}.` : "Đang chờ dữ liệu khung thời gian."}{coverage?.missingTimeframes.length ? ` Còn thiếu ${coverage.missingTimeframes.join(", ")}.` : ""}</p>
        <p>{scenarioStateLabels[snapshot.decisionScenario.state]}</p>
      </div>
    </details>
  );
}
