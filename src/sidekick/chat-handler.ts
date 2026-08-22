import {
  buildSidekickConversationSystemPrompt,
  buildSidekickMarketConversationSystemPrompt,
  buildSidekickWorkspaceConversationSystemPrompt,
} from "./conversation";
import { selectCandidate } from "./candidate-selector";
import {
  SIDEKICK_CHAT_MAX_ASSISTANT_CHARACTERS,
  SIDEKICK_CHAT_MAX_TOTAL_CHARACTERS,
  SIDEKICK_CHAT_MAX_TURNS,
  SIDEKICK_CHAT_MAX_USER_CHARACTERS,
} from "./config";
import { DEFAULT_SIDEKICK_MODEL, isSidekickModelId, type SidekickModelId } from "./model-catalog";
import { buildMarketIdentity, buildPricePathProjection } from "./price-path";
import { SidekickProviderError, VietApiSidekickProvider, type SidekickChatTurn } from "./provider";
import {
  guardSidekickProviderRequest,
  sidekickProviderFailure,
  type SidekickEndpointInput,
  type SidekickEndpointResult,
} from "./request-policy";
import { trustedSidekickBundle } from "./trusted-bundle";
import { fetchSidekickNews, type SidekickNewsItem } from "./news";
import { normalizeSidekickWorkspaceContext, sidekickWorkspaceFingerprint } from "./workspace-context";

export interface SidekickChatResponse {
  status: "SUCCESS";
  model: SidekickModelId;
  snapshotId: string;
  marketFingerprint: string;
  projectionId: string | null;
  content: string;
  reasoningObserved: boolean;
}

interface SidekickChatRequest {
  snapshotId: string;
  model?: SidekickModelId;
  selectedCandidateId?: string;
  currentPrice: number;
  pricePrecision?: number;
  locale: "vi-VN";
  messages: readonly SidekickChatTurn[];
  sourceBundle?: unknown;
  workspace?: unknown;
  /** Server-fetched and validated; never trust browser-provided news. */
  news?: readonly SidekickNewsItem[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function plainTextAssistantContent(value: string): string {
  return value
    .replace(/^#{1,6}\s+/gmu, "")
    .replace(/\*\*([^*\n]+)\*\*/gu, "$1")
    .replace(/__([^_\n]+)__/gu, "$1")
    .trim();
}

function validTurns(value: unknown): value is readonly SidekickChatTurn[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > SIDEKICK_CHAT_MAX_TURNS) return false;
  let expectedRole: SidekickChatTurn["role"] = "user";
  let totalCharacters = 0;
  for (const turn of value) {
    if (!isRecord(turn) || turn.role !== expectedRole || typeof turn.content !== "string") return false;
    const content = turn.content.trim();
    const maximum = turn.role === "user" ? SIDEKICK_CHAT_MAX_USER_CHARACTERS : SIDEKICK_CHAT_MAX_ASSISTANT_CHARACTERS;
    if (!content || turn.content.length > maximum) return false;
    totalCharacters += turn.content.length;
    expectedRole = expectedRole === "user" ? "assistant" : "user";
  }
  return value.at(-1)?.role === "user" && totalCharacters <= SIDEKICK_CHAT_MAX_TOTAL_CHARACTERS;
}

function isChatRequest(value: unknown): value is SidekickChatRequest {
  if (!isRecord(value)) return false;
  return typeof value.snapshotId === "string"
    && value.snapshotId.length > 0
    && value.snapshotId.length <= 300
    && (value.model === undefined || isSidekickModelId(value.model))
    && (value.selectedCandidateId === undefined || typeof value.selectedCandidateId === "string"
      && value.selectedCandidateId.length > 0
      && value.selectedCandidateId.length <= 300)
    && typeof value.currentPrice === "number"
    && Number.isFinite(value.currentPrice)
    && value.currentPrice > 0
    && (value.pricePrecision === undefined || typeof value.pricePrecision === "number" && Number.isInteger(value.pricePrecision) && value.pricePrecision >= 0 && value.pricePrecision <= 18)
    && value.locale === "vi-VN"
    && validTurns(value.messages)
    && (value.sourceBundle !== undefined || value.workspace !== undefined)
    && (value.news === undefined || Array.isArray(value.news) && value.news.length <= 8 && value.news.every((item) => isRecord(item)
      && typeof item.title === "string" && item.title.length <= 300
      && typeof item.source === "string" && item.source.length <= 120
      && typeof item.url === "string" && /^https:\/\//iu.test(item.url)
      && (item.publishedAt === undefined || typeof item.publishedAt === "string")));
}

export async function handleSidekickChat(input: SidekickEndpointInput): Promise<SidekickEndpointResult> {
  const guard = guardSidekickProviderRequest(input);
  if ("result" in guard) return guard.result;

  let parsed: unknown;
  try {
    parsed = JSON.parse(input.body);
  } catch {
    return { status: 400, body: { error: "INVALID_JSON" } };
  }
  if (!isChatRequest(parsed)) return { status: 400, body: { error: "INVALID_REQUEST" } };

  const bundle = parsed.sourceBundle === undefined
    ? null
    : trustedSidekickBundle(parsed.sourceBundle, parsed.snapshotId, parsed.currentPrice);
  if (parsed.sourceBundle !== undefined && !bundle) return { status: 409, body: { error: "SNAPSHOT_NOT_AVAILABLE" } };
  const workspace = normalizeSidekickWorkspaceContext(parsed.workspace);
  if (!bundle && !workspace) return { status: 400, body: { error: "INVALID_WORKSPACE_CONTEXT" } };
  const candidate = parsed.selectedCandidateId
    ? bundle ? selectCandidate(bundle.candidates, "CUSTOM_QUESTION", parsed.currentPrice, parsed.selectedCandidateId) : undefined
    : undefined;
  if (parsed.selectedCandidateId && bundle && !candidate) return { status: 422, body: { error: "NO_VALID_SETUP" } };

  const market = bundle ? buildMarketIdentity(bundle.snapshot) : null;
  const projection = candidate ? buildPricePathProjection(candidate, parsed.currentPrice) : null;
  const model = parsed.model ?? DEFAULT_SIDEKICK_MODEL;
  const messages = parsed.messages.map((turn) => ({ role: turn.role, content: turn.content.trim() }));
  const effectiveWorkspace = workspace ?? {
    version: 1 as const,
    contextId: parsed.snapshotId,
    market: {
      symbol: market?.symbol ?? "UNKNOWN",
      timeframe: market?.timeframe ?? "UNKNOWN",
      currentPrice: parsed.currentPrice,
      asOfCloseTime: market?.asOfCloseTime,
      pricePrecision: parsed.pricePrecision,
    },
    candles: { primary: { timeframe: market?.timeframe ?? "UNKNOWN", candles: [{
      openTime: Math.max(0, (market?.asOfCloseTime ?? Date.now()) - 1),
      closeTime: market?.asOfCloseTime ?? Date.now(),
      open: parsed.currentPrice,
      high: parsed.currentPrice,
      low: parsed.currentPrice,
      close: parsed.currentPrice,
      volume: 0,
      closed: true,
    }] } },
    ...(bundle ? {
      engine: {
        direction: bundle.snapshot.directionStructure.direction,
        scenarioState: bundle.snapshot.decisionScenario.state,
        scenarioDirection: bundle.snapshot.decisionScenario.direction,
        confidence: bundle.snapshot.decisionScenario.confidence.toUpperCase(),
      },
    } : {}),
  };
  const latestQuestion = messages.at(-1)?.content ?? "";
  const prompt = workspace
    ? buildSidekickWorkspaceConversationSystemPrompt({
      workspace,
      news: parsed.news ?? await fetchSidekickNews(latestQuestion, workspace.market.symbol, undefined, input.signal),
    })
    : candidate && projection
      ? buildSidekickConversationSystemPrompt({
        market,
        candidate,
        projection,
        currentPrice: parsed.currentPrice,
        pricePrecision: parsed.pricePrecision,
        reactionLevels: bundle?.reactionLevels ?? [],
        userQuestion: latestQuestion,
      })
      : buildSidekickMarketConversationSystemPrompt({
        market: market!,
        snapshot: bundle!.snapshot,
        currentPrice: parsed.currentPrice,
        pricePrecision: parsed.pricePrecision,
      });
  try {
    let usedModel = model;
    let result;
    try {
      result = await new VietApiSidekickProvider(guard.providerKey, input.providerFetch ?? fetch, model).streamChat(
        prompt, messages, { onContent: (delta) => input.onContent?.(delta), onReasoningActivity: () => input.onReasoningActivity?.() }, input.signal,
      );
    } catch (error) {
      // Some VietAPI routes report a missing model entitlement as 401. Probe
      // the inexpensive default route before telling the user their key is bad.
      const retryWithDefault = model !== DEFAULT_SIDEKICK_MODEL
        && error instanceof SidekickProviderError
        && (error.code === "INVALID_PROVIDER_KEY" || error.code === "MODEL_UNAVAILABLE");
      if (!retryWithDefault) throw error;
      try {
        result = await new VietApiSidekickProvider(guard.providerKey, input.providerFetch ?? fetch, DEFAULT_SIDEKICK_MODEL).streamChat(
          prompt, messages, { onContent: (delta) => input.onContent?.(delta), onReasoningActivity: () => input.onReasoningActivity?.() }, input.signal,
        );
        usedModel = DEFAULT_SIDEKICK_MODEL;
      } catch (fallbackError) {
        if (fallbackError instanceof SidekickProviderError && fallbackError.code === "INVALID_PROVIDER_KEY") throw fallbackError;
        throw error;
      }
    }
    if (input.signal?.aborted) return { status: 499, body: { error: "REQUEST_ABORTED" } };
    const normalizedContent = plainTextAssistantContent(result.content);
    const content = normalizedContent.length > SIDEKICK_CHAT_MAX_ASSISTANT_CHARACTERS
      ? `${normalizedContent.slice(0, SIDEKICK_CHAT_MAX_ASSISTANT_CHARACTERS - 1).trimEnd()}…`
      : normalizedContent;
    const response: SidekickChatResponse = {
      status: "SUCCESS",
      model: usedModel,
      snapshotId: parsed.snapshotId,
      marketFingerprint: market?.fingerprint ?? sidekickWorkspaceFingerprint(effectiveWorkspace),
      projectionId: projection?.projectionId ?? null,
      content,
      reasoningObserved: result.reasoningObserved,
    };
    return { status: 200, body: response };
  } catch (error) {
    return sidekickProviderFailure(error, input.signal);
  }
}
