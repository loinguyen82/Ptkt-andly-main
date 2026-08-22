import { SIDEKICK_MAX_REPAIR_ATTEMPTS, SIDEKICK_QUICK_ANSWER_TIMEOUT_MS } from "./config";
import { SidekickCache } from "./cache";
import { selectCandidate } from "./candidate-selector";
import { buildSidekickContext } from "./context-builder";
import { SIDEKICK_SYSTEM_PROMPT, buildPrompt } from "./prompt";
import { SidekickProviderError } from "./provider";
import { validateModelOutput } from "./validator";
import { fallbackOutput } from "./fallback";
import { buildFacts, renderNarrative } from "./rendering";
import { buildChartOperations } from "./chart-presentation";
import { buildMarketIdentity, buildPricePathProjection } from "./price-path";
import {
  SIDEKICK_QUICK_SYSTEM_PROMPT,
  buildQuickAnswerPrompt,
  fallbackQuickAnswer,
  mergeQuickAnswer,
  validateQuickAnswer,
} from "./quick-answer";
import type {
  SidekickAnalyzeRequest,
  SidekickAnalyzeResponse,
  SidekickFacts,
  SidekickModelOutput,
  SidekickProvider,
  SnapshotRepository,
} from "./types";

const requestId = () => globalThis.crypto?.randomUUID?.() ?? `sidekick-${Date.now()}`;
const throwIfAborted = (signal?: AbortSignal) => {
  if (!signal?.aborted) return;
  throw signal.reason ?? new DOMException("Sidekick request was aborted", "AbortError");
};
const emptyFacts: SidekickFacts = {
  statusLabel: "ĐIỂM_CHỜ",
  entryLabel: "",
  sourceLabel: "",
  expectedDestinationLabel: "",
  targetLabels: [],
  invalidationLabel: "",
  qualityLabel: "",
  stale: false,
};

async function completeQuickAnswer(provider: SidekickProvider, prompt: string, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, SIDEKICK_QUICK_ANSWER_TIMEOUT_MS);
  try {
    return await provider.complete(SIDEKICK_QUICK_SYSTEM_PROMPT, prompt, controller.signal);
  } catch (error) {
    if (timedOut) throw new Error("VietAPI phản hồi quá chậm; Sidekick đã dùng câu trả lời nhanh từ engine");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

export class SidekickService {
  private readonly cache = new SidekickCache<SidekickAnalyzeResponse>();

  constructor(private readonly repository: SnapshotRepository, private readonly provider: SidekickProvider) {}

  async analyze(request: SidekickAnalyzeRequest, signal?: AbortSignal): Promise<SidekickAnalyzeResponse> {
    throwIfAborted(signal);
    const id = requestId();
    const bundle = await this.repository.getBundle(request.snapshotId);
    throwIfAborted(signal);
    if (!bundle) {
      return { requestId: id, snapshotId: request.snapshotId, marketFingerprint: `market:missing:${request.snapshotId}`, model: this.provider.model, status: "ERROR", facts: emptyFacts, chartOperations: [], warnings: ["Snapshot not found"] };
    }
    const market = buildMarketIdentity(bundle.snapshot);

    const checkpoint = bundle.snapshot.priceMap.checkpoint?.zone;
    const fallbackPrice = checkpoint
      ? (checkpoint.low + checkpoint.high) / 2
      : bundle.candidates[0]?.executableEntry.displayPrice ?? 0;
    const livePrice = request.currentPrice && Number.isFinite(request.currentPrice) && request.currentPrice > 0
      ? request.currentPrice
      : undefined;
    const selectionPrice = livePrice ?? fallbackPrice;
    const candidate = selectCandidate(bundle.candidates, request.task, selectionPrice, request.selectedCandidateId);
    if (!candidate) {
      return { requestId: id, snapshotId: request.snapshotId, marketFingerprint: market.fingerprint, model: this.provider.model, status: "NO_VALID_SETUP", facts: emptyFacts, chartOperations: [], warnings: ["No valid setup"] };
    }
    // If no live price is supplied, anchor the selected route to its own entry.
    // Using the primary checkpoint here would misclassify an alternative route.
    const observedPrice = livePrice ?? candidate.executableEntry.displayPrice;
    const projection = buildPricePathProjection(candidate, observedPrice > 0 ? observedPrice : undefined);
    if (!await this.repository.isCurrent(request.snapshotId, candidate.id, candidate.stateVersion)) {
      return { requestId: id, snapshotId: request.snapshotId, marketFingerprint: market.fingerprint, projectionId: projection.projectionId, model: this.provider.model, status: "STALE", facts: buildFacts(candidate, true), pricePath: projection, chartOperations: [], warnings: ["Snapshot became stale"] };
    }

    const context = buildSidekickContext(bundle, candidate, projection, request.userQuestion);
    const key = this.cache.key([
      request.snapshotId,
      request.task,
      request.selectedCandidateId ?? null,
      context.question,
      request.viewport ?? null,
      request.presentationMode ?? null,
      candidate.id,
      candidate.stateVersion,
      market.fingerprint,
      projection.projectionId,
      bundle.calibrationFingerprint,
      this.provider.model,
    ]);
    const cached = this.cache.get(key);
    if (cached) return { ...cached, requestId: id };

    let output: SidekickModelOutput | undefined;
    let warnings: string[] = [];
    const isQuickQuestion = request.task === "CUSTOM_QUESTION" && Boolean(context.question);
    try {
      if (isQuickQuestion) {
        const raw = await completeQuickAnswer(this.provider, buildQuickAnswerPrompt(context), signal);
        output = mergeQuickAnswer(context, market.fingerprint, validateQuickAnswer(raw, context));
      } else {
        let repairMessage = "";
        for (let attempt = 0; attempt <= SIDEKICK_MAX_REPAIR_ATTEMPTS; attempt += 1) {
          try {
            const raw = await this.provider.complete(SIDEKICK_SYSTEM_PROMPT, buildPrompt(context, repairMessage), signal);
            output = validateModelOutput(raw, context);
            break;
          } catch (error) {
            throwIfAborted(signal);
            if (error instanceof SidekickProviderError) throw error;
            repairMessage = error instanceof Error ? error.message : "Invalid output";
            if (attempt === SIDEKICK_MAX_REPAIR_ATTEMPTS) throw error;
          }
        }
      }
    } catch (error) {
      throwIfAborted(signal);
      if (error instanceof SidekickProviderError && error.code === "INVALID_PROVIDER_KEY") throw error;
      warnings = [error instanceof Error ? error.message : "Provider failed"];
      output = isQuickQuestion
        ? mergeQuickAnswer(context, market.fingerprint, fallbackQuickAnswer(context))
        : fallbackOutput(candidate, projection, market.fingerprint);
    }

    if (!output) output = fallbackOutput(candidate, projection, market.fingerprint);
    if (!await this.repository.isCurrent(request.snapshotId, candidate.id, candidate.stateVersion)) {
      return { requestId: id, snapshotId: request.snapshotId, marketFingerprint: market.fingerprint, projectionId: projection.projectionId, model: this.provider.model, status: "STALE", facts: buildFacts(candidate, true), pricePath: projection, chartOperations: [], warnings: ["Snapshot became stale"] };
    }

    const visibleIds = bundle.visibleChartObjectIds instanceof Set ? bundle.visibleChartObjectIds : undefined;
    const response: SidekickAnalyzeResponse = {
      requestId: id,
      snapshotId: request.snapshotId,
      marketFingerprint: market.fingerprint,
      projectionId: projection.projectionId,
      model: this.provider.model,
      status: warnings.length ? "FALLBACK" : "SUCCESS",
      facts: buildFacts(candidate),
      renderedNarrative: renderNarrative(output, candidate, projection, bundle.calibratedStats),
      machineOutput: output,
      pricePath: projection,
      chartOperations: buildChartOperations(candidate, {
        viewport: request.viewport,
        presentationMode: request.presentationMode,
        visibleIds,
        projection,
      }),
      warnings,
    };
    if (response.status === "SUCCESS") this.cache.set(key, response);
    return response;
  }
}
