import type { SidekickActionPreview, SidekickActionStatus, SidekickChatRequest, SidekickRunRecord, SidekickStructuredResponse, SidekickToolCallRecord } from "../../../src/sidekick-platform";
import type { SidekickAiEnv } from "./runtime";

function config(env: SidekickAiEnv): { url: string; key: string } | null {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  return url && key ? { url, key } : null;
}

async function rpcResult(env: SidekickAiEnv, name: string, payload: Record<string, unknown>): Promise<unknown> {
  const c = config(env);
  if (!c) return undefined;
  const headers = new Headers({ apikey: c.key, "Content-Type": "application/json", Accept: "application/json" });
  if (!c.key.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${c.key}`);
  const response = await fetch(`${c.url}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(payload) });
  if (!response.ok) throw new Error(`SUPABASE_${response.status}`);
  const text = await response.text();
  if (!text.trim()) return undefined;
  try { return JSON.parse(text) as unknown; } catch { return undefined; }
}

async function rpc(env: SidekickAiEnv, name: string, payload: Record<string, unknown>): Promise<void> {
  await rpcResult(env, name, payload);
}

function identifiers(request: SidekickChatRequest) {
  const chart = request.context.chartContext;
  return {
    workspaceKey: request.context.workspaceId.slice(0, 160),
    conversationKey: (request.conversationId ?? `${request.context.workspaceId}:${request.context.conversationScope}:${request.context.selectedSymbol ?? chart?.symbol ?? "market"}:${request.context.selectedTimeframe ?? chart?.timeframe ?? "default"}`).slice(0, 160),
    scope: request.context.conversationScope,
    symbol: request.context.selectedSymbol ?? chart?.symbol ?? null,
    timeframe: request.context.selectedTimeframe ?? chart?.timeframe ?? null,
  };
}

export async function persistAiRun(env: SidekickAiEnv, userId: string, request: SidekickChatRequest, run: SidekickRunRecord): Promise<void> {
  if (userId === "local-development") return;
  const ids = identifiers(request);
  await rpc(env, "sidekick_upsert_ai_run", {
    p_user_id: userId,
    p_workspace_key: ids.workspaceKey,
    p_conversation_key: ids.conversationKey,
    p_scope: ids.scope,
    p_chart_symbol: ids.symbol,
    p_chart_timeframe: ids.timeframe,
    p_run_id: run.id,
    p_agent: run.agent,
    p_status: run.status,
    p_model: run.model,
    p_response: run.response ?? null,
    p_error_code: run.errorCode ?? null,
  });
}

export async function persistAiMessages(env: SidekickAiEnv, userId: string, request: SidekickChatRequest, response: SidekickStructuredResponse): Promise<void> {
  if (userId === "local-development") return;
  const ids = identifiers(request);
  await Promise.all([
    rpc(env, "sidekick_append_ai_message", {
      p_user_id: userId,
      p_workspace_key: ids.workspaceKey,
      p_conversation_key: ids.conversationKey,
      p_scope: ids.scope,
      p_chart_symbol: ids.symbol,
      p_chart_timeframe: ids.timeframe,
      p_message_id: `msg_${crypto.randomUUID()}`,
      p_role: "user",
      p_content: request.message,
      p_context: request.context,
      p_structured_response: null,
    }),
    rpc(env, "sidekick_append_ai_message", {
      p_user_id: userId,
      p_workspace_key: ids.workspaceKey,
      p_conversation_key: ids.conversationKey,
      p_scope: ids.scope,
      p_chart_symbol: ids.symbol,
      p_chart_timeframe: ids.timeframe,
      p_message_id: `msg_${crypto.randomUUID()}`,
      p_role: "assistant",
      p_content: response.summary,
      p_context: request.context,
      p_structured_response: response,
    }),
  ]);
}

export async function persistAiToolCall(env: SidekickAiEnv, userId: string, toolCall: SidekickToolCallRecord): Promise<void> {
  if (userId === "local-development") return;
  await rpc(env, "sidekick_append_ai_tool_call", {
    p_user_id: userId,
    p_run_id: toolCall.runId,
    p_call_id: toolCall.id,
    p_tool_name: toolCall.tool,
    p_permission: toolCall.permission,
    p_arguments: toolCall.arguments,
    p_result: toolCall.result ?? null,
    p_status: toolCall.status,
    p_latency_ms: toolCall.latencyMs ?? null,
  });
}

export async function persistAiActionPreview(env: SidekickAiEnv, userId: string, runId: string, action: SidekickActionPreview): Promise<void> {
  if (userId === "local-development") return;
  await rpc(env, "sidekick_upsert_ai_action_preview", {
    p_user_id: userId,
    p_run_id: runId,
    p_action_id: action.id,
    p_action_type: action.type,
    p_permission: action.permission,
    p_payload: action.payload,
    p_evidence_ids: action.evidenceIds,
    p_expires_at: new Date(action.expiresAt).toISOString(),
  });
}

export async function persistAiActionDecision(env: SidekickAiEnv, userId: string, actionId: string, status: SidekickActionStatus): Promise<void> {
  if (userId === "local-development") return;
  await rpc(env, "sidekick_decide_ai_action", {
    p_user_id: userId,
    p_action_id: actionId,
    p_status: status,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function persistedAction(value: unknown): { runId: string; action: SidekickActionPreview; status: SidekickActionStatus } | null {
  if (!isRecord(value) || typeof value.runId !== "string" || !isRecord(value.action) || typeof value.status !== "string") return null;
  const raw = value.action;
  const status = value.status as SidekickActionStatus;
  if (!["PENDING", "CONFIRMED", "REJECTED", "EXPIRED"].includes(status)) return null;
  if (typeof raw.id !== "string" || typeof raw.type !== "string" || (raw.permission !== "SAFE_WRITE" && raw.permission !== "DEMO_WRITE") || !isRecord(raw.payload) || !Array.isArray(raw.evidenceIds) || typeof raw.expiresAt !== "number" || raw.requiresConfirmation !== true) return null;
  return {
    runId: value.runId,
    status,
    action: {
      id: raw.id,
      type: raw.type as SidekickActionPreview["type"],
      permission: raw.permission,
      payload: raw.payload,
      evidenceIds: raw.evidenceIds.filter((item): item is string => typeof item === "string").slice(0, 64),
      expiresAt: raw.expiresAt,
      requiresConfirmation: true,
    },
  };
}

export async function getPersistedAiActionPreview(env: SidekickAiEnv, userId: string, runId: string, actionId: string): Promise<{ runId: string; action: SidekickActionPreview; status: SidekickActionStatus } | null> {
  if (userId === "local-development") return null;
  const value = await rpcResult(env, "sidekick_get_ai_action_preview", { p_user_id: userId, p_run_id: runId, p_action_id: actionId });
  return persistedAction(value);
}

export async function decidePersistedAiAction(env: SidekickAiEnv, userId: string, actionId: string, decision: "CONFIRM" | "REJECT"): Promise<SidekickActionStatus | null> {
  if (userId === "local-development") return null;
  const value = await rpcResult(env, "sidekick_decide_ai_action", {
    p_user_id: userId,
    p_action_id: actionId,
    p_status: decision === "CONFIRM" ? "CONFIRMED" : "REJECTED",
  });
  if (!isRecord(value) || typeof value.status !== "string") return null;
  return ["PENDING", "CONFIRMED", "REJECTED", "EXPIRED"].includes(value.status) ? value.status as SidekickActionStatus : null;
}
