export const SIDEKICK_MODEL_OPTIONS = [
  { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash", group: "Tiết kiệm", description: "Ưu tiên tốc độ phản hồi." },
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", group: "Tiết kiệm", description: "Ưu tiên phân tích sâu hơn." },
  { id: "glm-5.1", label: "GLM 5.1", group: "Tiết kiệm", description: "Lựa chọn tiết kiệm cho phân tích tổng quát." },
  { id: "glm-5.2", label: "GLM 5.2", group: "Tiết kiệm", description: "Phiên bản GLM mới hơn cho tác vụ lập luận." },
  { id: "kimi-k2.6", label: "Kimi K2.6", group: "Tiết kiệm", description: "Phù hợp diễn giải dài; có thể phản hồi chậm." },
  { id: "kimi-2.7", label: "Kimi 2.7", group: "Tiết kiệm", description: "Lập luận kỹ; ưu tiên khi không cần phản hồi nhanh." },
  { id: "gpt-5.5", label: "GPT 5.5", group: "TOP", description: "Model GPT tổng quát trong lane TOP của VietAPI." },
  { id: "gpt-5.5-high", label: "GPT 5.5 High", group: "TOP", description: "GPT 5.5 với mức suy luận cao." },
  { id: "gpt-5.5-xhigh", label: "GPT 5.5 XHigh", group: "TOP", description: "GPT 5.5 với mức suy luận cao nhất." },
  { id: "gpt-5.6-sol", label: "GPT 5.6 Sol", group: "TOP", description: "Biến thể GPT 5.6 trong lane TOP của VietAPI." },
  { id: "gpt-5.6-terra", label: "GPT 5.6 Terra", group: "TOP", description: "Cân bằng chất lượng và chi phí." },
  { id: "gpt-5.6-luna", label: "GPT 5.6 Luna", group: "TOP", description: "Biến thể GPT 5.6 trong lane TOP của VietAPI." },
  { id: "claude-sonnet-5", label: "Claude Sonnet 5", group: "TOP", description: "Diễn giải tự nhiên, có cấu trúc." },
  { id: "claude-opus-4.6", label: "Claude Opus 4.6", group: "TOP", description: "Model Claude Opus do VietAPI định tuyến." },
  { id: "claude-opus-4.7", label: "Claude Opus 4.7", group: "TOP", description: "Model Claude Opus do VietAPI định tuyến." },
  { id: "claude-opus-4.8", label: "Claude Opus 4.8", group: "TOP", description: "Model Claude Opus do VietAPI định tuyến." },
  { id: "claude-opus-5", label: "Claude Opus 5", group: "TOP", description: "Dùng cho câu hỏi cần suy luận sâu." },
  { id: "claude-opus-4.6-thinking", label: "Claude Opus 4.6 Thinking", group: "TOP", description: "Claude Opus với chế độ thinking." },
  { id: "claude-opus-4.7-thinking", label: "Claude Opus 4.7 Thinking", group: "TOP", description: "Claude Opus với chế độ thinking." },
  { id: "claude-opus-4.8-thinking", label: "Claude Opus 4.8 Thinking", group: "TOP", description: "Claude Opus với chế độ thinking." },
  { id: "claude-opus-5-thinking", label: "Claude Opus 5 Thinking", group: "TOP", description: "Claude Opus 5 với chế độ thinking." },
] as const;

export type SidekickModelId = typeof SIDEKICK_MODEL_OPTIONS[number]["id"];

export const DEFAULT_SIDEKICK_MODEL: SidekickModelId = "deepseek-v4-flash";
export const SIDEKICK_MODEL_STORAGE_KEY = "spidertrend-sidekick-model-v2";

const supportedModels = new Set<string>(SIDEKICK_MODEL_OPTIONS.map((option) => option.id));

export function isSidekickModelId(value: unknown): value is SidekickModelId {
  return typeof value === "string" && supportedModels.has(value);
}

export function sidekickModelOption(model: unknown) {
  return SIDEKICK_MODEL_OPTIONS.find((option) => option.id === model)
    ?? SIDEKICK_MODEL_OPTIONS.find((option) => option.id === DEFAULT_SIDEKICK_MODEL)!;
}

export function loadSidekickModel(): SidekickModelId {
  try {
    const value = localStorage.getItem(SIDEKICK_MODEL_STORAGE_KEY);
    return isSidekickModelId(value) ? value : DEFAULT_SIDEKICK_MODEL;
  } catch {
    return DEFAULT_SIDEKICK_MODEL;
  }
}

export function saveSidekickModel(model: SidekickModelId): void {
  try {
    if (isSidekickModelId(model)) localStorage.setItem(SIDEKICK_MODEL_STORAGE_KEY, model);
  } catch {
    // Persistence is best-effort; the API key itself is never stored here.
  }
}
