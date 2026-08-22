import type { EntryProjectionCandidate, SidekickModelOutput, SidekickPricePathProjection } from "./types";
import { buildFacts, renderNarrative } from "./rendering";
import { targetDisplayLabel } from "../presentation/everyday-language";
import { buildPricePathProjection, deterministicDecision, projectionZoneIds } from "./price-path";

const qualityLabels: Record<EntryProjectionCandidate["setupQuality"]["label"], string> = {
  "YẾU": "chưa rõ",
  "TRUNG_BÌNH": "cần chờ thêm",
  "KHÁ": "khá rõ",
  "TỐT": "rõ",
  "RẤT_TỐT": "rất rõ",
};

export function fallbackOutput(
  candidate: EntryProjectionCandidate,
  projection: SidekickPricePathProjection,
  marketFingerprint: string,
): SidekickModelOutput {
  return {
    schemaVersion: "5",
    marketFingerprint,
    projectionId: projection.projectionId,
    snapshotId: candidate.snapshotId,
    decision: deterministicDecision(candidate, projection),
    selectedCandidateId: candidate.id,
    status: buildFacts(candidate).statusLabel,
    headlineTemplate: "Chưa cần vội",
    openingTemplate: "Sidekick đang đọc dữ liệu hiện có và chỉ nêu những vùng đã xuất hiện trên biểu đồ.",
    scenarioLabel: "Điều đang theo dõi",
    scenarioExplanationTemplate: "Hãy chờ giá cho phản ứng rõ hơn trước khi quyết định.",
    reasonItems: [],
    contradictionItems: [],
    expectedPathTemplate: projection.summary,
    pathStepItems: projection.steps.map((step) => ({
      stepId: step.id,
      textTemplate: step.role === "ENTRY_CONFIRMATION"
        ? `Tại {{${step.zonePlaceholder}}}: chờ {{confirmation}}. Chạm vùng chưa có nghĩa là đã bật lại.`
        : `{{${step.zonePlaceholder}}}: ${step.instruction}`,
    })),
    entryTemplate: "Vùng đáng chú ý là {{entryZone}}.",
    confirmationTemplate: "Chờ nến đóng cho thấy vùng vẫn giữ được theo hướng đang theo dõi.",
    targetTemplates: projection.steps
      .filter((step) => step.role === "TARGET")
      .map((step) => {
        const target = candidate.targets.find((item) => item.zoneId === step.zoneId);
        return `${targetDisplayLabel(target?.label ?? "X")} {{${step.zonePlaceholder}}} đang được đánh dấu trên biểu đồ.`;
      }),
    invalidationTemplate: "Nên bỏ kịch bản nếu giá vượt vùng {{invalidationZone}} theo hướng bất lợi.",
    qualityTemplate: `Mức độ rõ ràng hiện tại: ${qualityLabels[candidate.setupQuality.label]}.`,
    finalConclusionTemplate: "Ưu tiên chờ tín hiệu rõ và luôn tự giới hạn mức thua lỗ có thể chấp nhận.",
    referencedEvidenceIds: [],
    referencedPriceZoneIds: projectionZoneIds(projection),
    referencedChartObjectIds: [],
  };
}

export const fallbackNarrative = (
  candidate: EntryProjectionCandidate,
  currentPrice = candidate.executableEntry.displayPrice,
  marketFingerprint = `market:${candidate.snapshotId}`,
) => {
  const projection = buildPricePathProjection(candidate, currentPrice);
  return renderNarrative(fallbackOutput(candidate, projection, marketFingerprint), candidate, projection);
};
