import { SidekickService } from "./service";
import { InMemorySnapshotRepository } from "./snapshot-repository";
import { VietApiSidekickProvider } from "./provider";
import type { SidekickAnalyzeRequest, SidekickSnapshotBundle } from "./types";
import { DEFAULT_SIDEKICK_MODEL, isSidekickModelId } from "./model-catalog";
import { SIDEKICK_MAX_QUESTION_LENGTH } from "./config";
import {
  guardSidekickProviderRequest,
  sidekickProviderFailure,
  type SidekickEndpointInput,
  type SidekickEndpointResult,
} from "./request-policy";
import { trustedSidekickBundle } from "./trusted-bundle";

const TASKS = new Set(["BEST_LONG", "BEST_SHORT", "PROJECT_PATH", "NEAREST_ENTRY", "GLOBAL_STRONGEST", "EXPECTED_DESTINATION", "EXPLAIN_SELECTED_ENTRY", "ENTRY_STATUS", "WHAT_INVALIDATES", "CUSTOM_QUESTION"]);

export type SidekickAnalyzeInput = SidekickEndpointInput;
export type SidekickAnalyzeResult = SidekickEndpointResult;

export const SIDEKICK_ANALYZE_PATH = "/api/sidekick/analyze";

export const sidekickResponseHeaders = (sameOrigin?: string): Record<string, string> => ({
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  ...(sameOrigin ? { "Access-Control-Allow-Origin": sameOrigin } : {}),
  "Access-Control-Allow-Headers": "Content-Type, X-Sidekick-Provider-Key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  Vary: "Origin",
});

function isRequest(value: unknown): value is SidekickAnalyzeRequest & { sourceBundle?: SidekickSnapshotBundle } {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.snapshotId === "string"
    && item.snapshotId.length > 0
    && item.snapshotId.length <= 300
    && typeof item.task === "string"
    && TASKS.has(item.task)
    && (item.model === undefined || isSidekickModelId(item.model))
    && item.locale === "vi-VN"
    && (item.userQuestion === undefined || typeof item.userQuestion === "string")
    && (item.currentPrice === undefined || typeof item.currentPrice === "number" && Number.isFinite(item.currentPrice) && item.currentPrice > 0)
    && (item.selectedCandidateId === undefined || typeof item.selectedCandidateId === "string" && item.selectedCandidateId.length > 0 && item.selectedCandidateId.length <= 300)
    && (item.viewport === undefined || item.viewport === "MOBILE" || item.viewport === "DESKTOP")
    && (item.presentationMode === undefined || item.presentationMode === "HIGHLIGHT" || item.presentationMode === "TEXT_ONLY");
}

export async function handleSidekickAnalyze(input: SidekickAnalyzeInput): Promise<SidekickAnalyzeResult> {
  const guard = guardSidekickProviderRequest(input);
  if ("result" in guard) return guard.result;
  let body: unknown;
  try { body = JSON.parse(input.body); } catch { return { status: 400, body: { error: "INVALID_JSON" } }; }
  if (!isRequest(body)) return { status: 400, body: { error: "INVALID_REQUEST" } };
  if ((body.userQuestion?.length ?? 0) > SIDEKICK_MAX_QUESTION_LENGTH) return { status: 400, body: { error: "QUESTION_TOO_LONG" } };
  const normalizedQuestion = body.userQuestion?.trim();
  if (body.task === "CUSTOM_QUESTION" && !normalizedQuestion) return { status: 400, body: { error: "INVALID_REQUEST" } };
  const trustedBundle = trustedSidekickBundle(body.sourceBundle, body.snapshotId, body.currentPrice);
  if (!trustedBundle) return { status: 409, body: { error: "SNAPSHOT_NOT_AVAILABLE" } };
  const trustedRequest: SidekickAnalyzeRequest = {
    snapshotId: body.snapshotId,
    task: body.task,
    model: body.model,
    selectedCandidateId: body.selectedCandidateId,
    userQuestion: normalizedQuestion || undefined,
    currentPrice: body.currentPrice,
    locale: "vi-VN",
    viewport: body.viewport,
    presentationMode: body.presentationMode,
  };
  const repository = new InMemorySnapshotRepository();
  repository.publish(trustedBundle);
  try {
    const result = await new SidekickService(
      repository,
      new VietApiSidekickProvider(guard.providerKey, input.providerFetch ?? fetch, body.model ?? DEFAULT_SIDEKICK_MODEL),
    ).analyze(trustedRequest, input.signal);
    if (input.signal?.aborted) return { status: 499, body: { error: "REQUEST_ABORTED" } };
    return { status: result.status === "ERROR" ? 500 : 200, body: result };
  } catch (error) {
    return sidekickProviderFailure(error, input.signal);
  }
}
