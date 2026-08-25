import { knownSupabaseAccessToken, restoredSupabaseAccessToken } from "./supabaseClient";
import type { AlertRule } from "@/sidekick-platform/dsl";

export interface PersistentAlert {
  id: string;
  name: string;
  definition: AlertRule;
  status: "ACTIVE" | "PAUSED" | "EXPIRED" | "DELETED";
  expires_at: string;
  created_at?: string;
  updated_at?: string;
}

async function headers(): Promise<HeadersInit> {
  const token = knownSupabaseAccessToken() ?? await restoredSupabaseAccessToken();
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

async function request<T>(init: RequestInit = {}): Promise<T> {
  const response = await fetch("/api/alerts", { ...init, cache: "no-store", headers: { ...(await headers()), ...(init.headers ?? {}) } });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : "ALERT_REQUEST_FAILED");
  return body as T;
}

export async function listPersistentAlerts(): Promise<readonly PersistentAlert[]> {
  const body = await request<{ alerts?: unknown[] }>();
  return Array.isArray(body.alerts) ? body.alerts as PersistentAlert[] : [];
}

export async function createPersistentAlert(definition: AlertRule, name?: string, expiresAt?: string): Promise<PersistentAlert> {
  const body = await request<{ alert: PersistentAlert }>({
    method: "POST",
    body: JSON.stringify({ definition, ...(name ? { name } : {}), ...(expiresAt ? { expiresAt } : {}) }),
  });
  return body.alert;
}

export async function updatePersistentAlert(id: string, patch: { status?: "ACTIVE" | "PAUSED" | "DELETED"; definition?: AlertRule; name?: string }): Promise<PersistentAlert> {
  const body = await request<{ alert: PersistentAlert }>({ method: "PATCH", body: JSON.stringify({ id, ...patch }) });
  return body.alert;
}

export async function deletePersistentAlert(id: string): Promise<void> {
  await request({ method: "DELETE", body: JSON.stringify({ id }) });
}
