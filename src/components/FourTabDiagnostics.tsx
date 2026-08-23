import { buildSmartChecklist, type SmartChecklistStatus } from "@/features/analysis/smartChecklist";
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

const statusGlyph: Readonly<Record<SmartChecklistStatus, string>> = {
  PASS: "✓",
  WAIT: "·",
  BLOCK: "!",
};

const statusTone: Readonly<Record<SmartChecklistStatus, string>> = {
  PASS: "bg-[#163b32] text-[#0ecb81]",
  WAIT: "bg-[#2b3139] text-[#848e9c]",
  BLOCK: "bg-[#522931] text-[#f6465d]",
};

export default function FourTabDiagnostics({ snapshot }: Props) {
  if (!snapshot) return null;
  const coverage = snapshot.dataCoverage;
  const sourceCount = Object.keys(snapshot.engineSnapshotIds).length;
  const availableFrames = coverage?.availableTimeframes.join(", ");
  const checklist = buildSmartChecklist(snapshot);
  const checklistLabel = checklist.overall === "READY"
    ? "Đủ điều kiện hệ thống"
    : checklist.overall === "BLOCKED"
      ? "Có mục đang chặn"
      : "Đang chờ thêm xác nhận";

  return (
    <details key={snapshot.snapshotId} className="engine-update-frame rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3 py-2.5 text-[10px] text-[#848e9c]" data-engine-snapshot={snapshot.snapshotId}>
      <summary className="ui-pressable flex cursor-pointer items-center justify-between gap-2 font-medium text-[#b7bdc6]">
        <span>Tình trạng dữ liệu & checklist</span>
        <span className="text-[9px] text-[#fcd535]">{checklist.passed}/{checklist.total} · {checklistLabel}</span>
      </summary>
      <div className="ui-panel-enter mt-2 space-y-2 leading-4">
        <div className="space-y-1">
          <p>Cập nhật lúc {new Date(snapshot.asOfCloseTime).toLocaleString("vi-VN")}.</p>
          <p>{sourceCount ? `${sourceCount} nhóm dữ liệu đang hỗ trợ kế hoạch.` : "Chưa có nhóm dữ liệu hỗ trợ."}</p>
          <p>{availableFrames ? `Đang đọc các khung ${availableFrames}.` : "Đang chờ dữ liệu khung thời gian."}{coverage?.missingTimeframes.length ? ` Còn thiếu ${coverage.missingTimeframes.join(", ")}.` : ""}</p>
          <p>{scenarioStateLabels[snapshot.decisionScenario.state]}</p>
        </div>
        <div className="border-t border-[#2b3139] pt-2">
          <p className="mb-1 font-medium text-[#eaecef]">Checklist nhanh</p>
          <ul className="space-y-1.5">
            {checklist.items.map((item) => (
              <li key={item.id} className="flex items-start gap-2">
                <span aria-hidden="true" className={`mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full text-[9px] ${statusTone[item.status]}`}>{statusGlyph[item.status]}</span>
                <span><span className="text-[#b7bdc6]">{item.label}</span><span className="block text-[9px] text-[#5e6673]">{item.detail}</span></span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[9px] text-[#5e6673]">Checklist chỉ tóm tắt snapshot đã có; không thay đổi Decision Gate, confidence hay rule của engine.</p>
        </div>
      </div>
    </details>
  );
}
