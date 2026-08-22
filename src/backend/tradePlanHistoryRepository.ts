import { knownSupabaseAccessToken, restoredSupabaseAccessToken } from "./supabaseClient";
import { isTradePlanHistoryEvent, type TradePlanHistoryEvent } from "@/features/trade-plan/planViewModel";

export interface PersistedTradePlanEvent extends TradePlanHistoryEvent {
  id?: string;
  createdAt?: string;
}

async function headers(): Promise<HeadersInit> {
  const token = knownSupabaseAccessToken() ?? await restoredSupabaseAccessToken();
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

async function request<T>(path = "", init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/trade-plans${path}`, {
    ...init,
    cache: "no-store",
    headers: { ...(await headers()), ...(init.headers ?? {}) },
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const code = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string"
      ? (body as { error: string }).error
      : "PLAN_HISTORY_REQUEST_FAILED";
    throw new Error(code);
  }
  return body as T;
}

export async function listTradePlanHistory(): Promise<readonly PersistedTradePlanEvent[]> {
  const body = await request<{ events?: unknown[] }>();
  return Array.isArray(body.events)
    ? body.events.filter(isTradePlanHistoryEvent) as PersistedTradePlanEvent[]
    : [];
}

export async function recordTradePlanHistory(event: TradePlanHistoryEvent): Promise<PersistedTradePlanEvent> {
  const body = await request<{ event: unknown }>("", { method: "POST", body: JSON.stringify({ event }) });
  if (!isTradePlanHistoryEvent(body.event)) throw new Error("INVALID_PLAN_HISTORY_RESPONSE");
  return body.event;
}
