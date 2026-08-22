import { z } from "zod";
import type { SidekickPromptContext } from "./context-builder";
import type { SidekickModelOutput } from "./types";
import { fallbackOutput } from "./fallback";
import { allowedTemplatePlaceholders } from "./rendering";
import { validateGroundedTemplate } from "./validator";

export const SIDEKICK_QUICK_SYSTEM_PROMPT = [
  "Bạn là Sidekick và đang trả lời một câu hỏi ngắn về kế hoạch giao dịch đã có sẵn.",
  "Trả lời thẳng câu hỏi bằng tiếng Việt tự nhiên, tối đa hai câu.",
  "Chỉ dùng placeholder được cấp khi nhắc đến giá; không tự tạo số, xác suất hoặc lời hứa chắc chắn.",
  "Trả về JSON thuần đúng cấu trúc được yêu cầu.",
].join(" ");

const quickAnswerSchema = z.object({
  headlineTemplate: z.string().min(1).max(240),
  answerTemplate: z.string().min(1).max(800),
}).strict();

export interface SidekickQuickAnswer {
  headlineTemplate: string;
  answerTemplate: string;
}

type QuickIntent = "ENTRY" | "INVALIDATION" | "TARGET" | "NEXT" | "GENERAL";
const placeholderPattern = /\{\{([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)?)\}\}/g;

function intentFromQuestion(question: string): QuickIntent {
  const normalized = question.toLocaleLowerCase("vi-VN");
  if (/entry|vào lệnh|điểm vào|vùng vào|canh mua|canh bán/.test(normalized)) return "ENTRY";
  if (/mốc dừng|dừng|bỏ kịch bản|vô hiệu|sai kịch bản|cắt lỗ/.test(normalized)) return "INVALIDATION";
  if (/mục tiêu|target|chốt|đích/.test(normalized)) return "TARGET";
  if (/tiếp theo|cần chờ|làm gì|phản ứng/.test(normalized)) return "NEXT";
  return "GENERAL";
}

function targetPlaceholder(context: SidekickPromptContext): string {
  return context.candidate.targets[0] ? `target${context.candidate.targets[0].label}` : "destinationZone";
}

function requiredPlaceholders(context: SidekickPromptContext, intent: QuickIntent): readonly string[] {
  if (context.projection.status === "FAILED") return ["invalidationZone"];
  if (intent === "ENTRY") return ["entryZone", "confirmation", "invalidationZone"];
  if (intent === "INVALIDATION") return ["invalidationZone"];
  if (intent === "TARGET") return [targetPlaceholder(context)];
  if (intent === "NEXT") {
    const current = context.projection.steps.find((step) => step.progress === "CURRENT") ?? context.projection.steps[0];
    return current ? [current.zonePlaceholder] : ["entryZone"];
  }
  return ["entryZone"];
}

export function buildQuickAnswerPrompt(context: SidekickPromptContext): string {
  const intent = intentFromQuestion(context.question);
  const current = context.projection.steps.find((step) => step.progress === "CURRENT") ?? context.projection.steps[0];
  return JSON.stringify({
    mode: "FAST_GROUNDED_ANSWER",
    question: context.question,
    facts: {
      side: context.candidate.side,
      state: context.candidate.state,
      orderIntent: context.candidate.executableEntry.orderIntent,
      routeStatus: context.projection.status,
      currentStep: current ? {
        role: current.role,
        interaction: current.interaction,
        zonePlaceholder: current.zonePlaceholder,
      } : null,
    },
    rules: {
      intent,
      allowedPlaceholders: [...allowedTemplatePlaceholders(context.candidate, context.calibratedStats)],
      requiredPlaceholders: requiredPlaceholders(context, intent),
      maximumSentences: 2,
      noNumericLiterals: true,
      conditionalLanguageOnly: true,
    },
    outputShape: {
      headlineTemplate: "kết luận rất ngắn, không dùng số trực tiếp",
      answerTemplate: "trả lời trực tiếp bằng placeholder được cấp",
    },
  });
}

export function validateQuickAnswer(raw: unknown, context: SidekickPromptContext): SidekickQuickAnswer {
  const parsed = quickAnswerSchema.parse(raw);
  const { headlineTemplate, answerTemplate } = parsed;
  if (typeof headlineTemplate !== "string" || typeof answerTemplate !== "string") {
    throw new Error("Quick answer is missing required templates");
  }
  const answer: SidekickQuickAnswer = { headlineTemplate, answerTemplate };
  const allowed = allowedTemplatePlaceholders(context.candidate, context.calibratedStats);
  validateGroundedTemplate(answer.headlineTemplate, allowed);
  validateGroundedTemplate(answer.answerTemplate, allowed);
  const used = [...`${answer.headlineTemplate} ${answer.answerTemplate}`.matchAll(placeholderPattern)].map((match) => match[1]);
  const required = requiredPlaceholders(context, intentFromQuestion(context.question));
  if (required.some((placeholder) => !used.includes(placeholder))) throw new Error("Quick answer is missing a required price fact");
  const sentences = answer.answerTemplate.split(/[.!?]+(?:\s|$)/u).map((sentence) => sentence.trim()).filter(Boolean);
  if (sentences.length > 2) throw new Error("Quick answer exceeds the two-sentence limit");
  return answer;
}

export function fallbackQuickAnswer(context: SidekickPromptContext): SidekickQuickAnswer {
  if (context.projection.status === "FAILED") return {
    headlineTemplate: "Không còn entry hợp lệ cho kịch bản này",
    answerTemplate: "Mốc bảo vệ {{invalidationZone}} đã không giữ được; chưa nên vào lệnh và cần chờ engine tạo kịch bản mới.",
  };
  const intent = intentFromQuestion(context.question);
  if (intent === "ENTRY") return {
    headlineTemplate: "Vùng entry tham chiếu là {{entryZone}}",
    answerTemplate: "Chỉ cân nhắc sau khi {{confirmation}}; nên bỏ kịch bản nếu giá đi qua {{invalidationZone}} theo hướng bất lợi.",
  };
  if (intent === "INVALIDATION") return {
    headlineTemplate: "Mốc dừng nằm tại {{invalidationZone}}",
    answerTemplate: "Nếu vùng {{invalidationZone}} không giữ được theo điều kiện của kế hoạch thì nên bỏ kịch bản này.",
  };
  if (intent === "TARGET") {
    const target = targetPlaceholder(context);
    return {
      headlineTemplate: `Mục tiêu gần đang ở {{${target}}}`,
      answerTemplate: `Chỉ theo dõi vùng {{${target}}} nếu các bước xác nhận trước đó vẫn còn giữ được.`,
    };
  }
  if (intent === "NEXT") {
    const current = context.projection.steps.find((step) => step.progress === "CURRENT") ?? context.projection.steps[0];
    const placeholder = current?.zonePlaceholder ?? "entryZone";
    return {
      headlineTemplate: `Bước cần chờ nằm tại {{${placeholder}}}`,
      answerTemplate: `Ưu tiên quan sát phản ứng ở {{${placeholder}}}; chưa nên đuổi theo khi bước này chưa hoàn tất.`,
    };
  }
  return {
    headlineTemplate: "Kịch bản vẫn cần thêm xác nhận",
    answerTemplate: "Vùng đang được theo dõi là {{entryZone}}; chỉ cân nhắc khi phản ứng giá phù hợp với điều kiện của kế hoạch.",
  };
}

export function mergeQuickAnswer(
  context: SidekickPromptContext,
  marketFingerprint: string,
  answer: SidekickQuickAnswer,
): SidekickModelOutput {
  return {
    ...fallbackOutput(context.candidate, context.projection, marketFingerprint),
    headlineTemplate: answer.headlineTemplate,
    openingTemplate: answer.answerTemplate,
  };
}
