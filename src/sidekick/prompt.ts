import type { SidekickPromptContext } from "./context-builder";
import { allowedTemplatePlaceholders, buildFacts } from "./rendering";
import { deterministicDecision, projectionZoneIds } from "./price-path";

export const SIDEKICK_SYSTEM_PROMPT = [
  "Bạn là Sidekick, một người đồng hành giúp người dùng đọc biểu đồ dễ hiểu.",
  "Chỉ dùng dữ kiện và placeholder được cung cấp; không tự tạo giá, xác suất hoặc thống kê.",
  "Viết tiếng Việt tự nhiên, câu ngắn, giống cách một người bình thường giải thích cho bạn mình.",
  "Tránh mã trạng thái, công thức, từ tiếng Anh và thuật ngữ kỹ thuật không cần thiết.",
  "Nếu buộc phải dùng thuật ngữ giao dịch, hãy giải thích ngay bằng từ đơn giản.",
  "Không khẳng định chắc chắn và không hứa hẹn lợi nhuận.",
  "Chạm vùng không có nghĩa là giá đã bật lại; chỉ nói có thể cân nhắc vào sau khi bước xác nhận được hoàn tất.",
  "Nếu người dùng hỏi entry tối ưu, hãy gọi đó là vùng entry tham chiếu có điều kiện, dùng đúng {{entryZone}}, nêu điều kiện xác nhận và mốc dừng; không gọi đó là mức giá chắc chắn.",
  "Nếu có câu hỏi riêng, phải trả lời trực tiếp câu hỏi đó ngay trong headlineTemplate và openingTemplate trước khi giải thích lộ trình.",
  "Không đổi thứ tự, thêm vùng hoặc bỏ bước trong đường giá đã được cung cấp.",
  "Trả về JSON thuần theo đúng cấu trúc được yêu cầu.",
].join(" ");

export function buildPrompt(context: SidekickPromptContext, repair?: string) {
  return JSON.stringify({
    schemaVersion: "5",
    instruction: [
      "Dùng đúng placeholder được cấp cho mọi con số; không tự tạo placeholder khác.",
      "Chỉ tham chiếu ID trong allowlist.",
      "Mở đầu bằng kết luận ngắn: nên chờ, đang đáng chú ý, hoặc chưa đủ rõ.",
      "Sau đó nói lần lượt: điều đang xảy ra, vùng cần chú ý, điều cần chờ và lúc nên bỏ kịch bản.",
      "Luôn dùng cách nói 'nếu... thì giá có thể...'; không viết 'giá sẽ'.",
      "Không ước lượng số nến hoặc thời điểm chạm vì lộ trình không chứa dự báo thời gian.",
      "pathStepItems phải có đủ stepId, đúng thứ tự như projectedPath và mỗi bước phải dùng placeholder vùng được cấp cho chính bước đó.",
      "Không dùng các cụm như engine facts, snapshot, risk/reward, confidence score, confluence hoặc invalidation; hãy đổi sang từ đời thường.",
      "Nếu question có nội dung, headlineTemplate và openingTemplate phải trả lời thẳng câu hỏi đó. Với câu hỏi về entry tối ưu, entryTemplate phải nêu {{entryZone}}, confirmationTemplate phải nêu điều kiện cần chờ và invalidationTemplate phải nêu {{invalidationZone}}.",
    ].join(" "),
    question: context.question,
    market: context.market,
    facts: {
      candidateId: context.candidate.id,
      side: context.candidate.side,
      state: context.candidate.state,
      scenarioType: context.candidate.scenarioType,
      orderIntent: context.candidate.executableEntry.orderIntent,
      entryMode: context.projection.entryMode,
      projectionStatus: context.projection.status,
    },
    projectedPath: {
      projectionId: context.projection.projectionId,
      relation: context.projection.relation,
      steps: context.projection.steps.map((step) => ({
        stepId: step.id,
        role: step.role,
        interaction: step.interaction,
        zoneId: step.zoneId,
        zonePlaceholder: step.zonePlaceholder,
        progress: step.progress,
      })),
      failure: {
        stepId: context.projection.failure.id,
        zoneId: context.projection.failure.zoneId,
        zonePlaceholder: context.projection.failure.zonePlaceholder,
      },
    },
    allowlists: {
      evidence: context.allowedEvidenceIds,
      zones: context.allowedZoneIds,
      chartObjects: context.allowedChartObjectIds,
      placeholders: [...allowedTemplatePlaceholders(context.candidate, context.calibratedStats)],
    },
    outputShape: {
      schemaVersion: "5",
      marketFingerprint: context.market.fingerprint,
      projectionId: context.projection.projectionId,
      snapshotId: context.candidate.snapshotId,
      decision: deterministicDecision(context.candidate, context.projection),
      selectedCandidateId: context.candidate.id,
      status: buildFacts(context.candidate).statusLabel,
      headlineTemplate: "string template",
      openingTemplate: "string template",
      scenarioLabel: "string without numbers",
      scenarioExplanationTemplate: "string template",
      reasonItems: context.candidate.supportingEvidenceIds.slice(0, 6).map((evidenceId) => ({ evidenceId, textTemplate: "string template without invented values" })),
      contradictionItems: context.candidate.contradictingEvidenceIds.slice(0, 6).map((evidenceId) => ({ evidenceId, textTemplate: "string template without invented values" })),
      expectedPathTemplate: "conditional summary without invented values",
      pathStepItems: context.projection.steps.map((step) => ({ stepId: step.id, textTemplate: `must include {{${step.zonePlaceholder}}}` })),
      entryTemplate: "must use {{entryZone}}",
      confirmationTemplate: "may use {{confirmation}}",
      targetTemplates: context.projection.steps
        .filter((step) => step.role === "TARGET")
        .map((step) => `template using only {{${step.zonePlaceholder}}}`),
      invalidationTemplate: "must use {{invalidationZone}}",
      qualityTemplate: "may use {{quality}}",
      finalConclusionTemplate: "conditional conclusion",
      referencedEvidenceIds: context.allowedEvidenceIds,
      referencedPriceZoneIds: projectionZoneIds(context.projection),
      referencedChartObjectIds: [],
    },
    calibrationFingerprint: context.calibrationFingerprint,
    calibratedStats: context.calibratedStats ?? null,
    repair: repair ?? null,
  });
}
