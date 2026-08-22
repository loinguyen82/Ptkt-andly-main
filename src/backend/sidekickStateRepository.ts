import { currentSupabaseSession } from "./supabaseClient";
import { DEFAULT_SIDEKICK_MODEL, isSidekickModelId, type SidekickModelId } from "@/sidekick/model-catalog";

const MAX_MESSAGES = 40;

export interface PersistedSidekickMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  source?: "AI" | "ENGINE";
  model?: SidekickModelId;
  createdAt: number;
}

export interface SidekickCloudState {
  model: SidekickModelId;
  messages: PersistedSidekickMessage[];
}

async function accessToken(): Promise<string | null> {
  const session = await currentSupabaseSession();
  return session?.access_token ?? null;
}

function stateFrom(value: unknown): SidekickCloudState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!isSidekickModelId(record.model) || !Array.isArray(record.messages)) return null;
  const messages = record.messages.flatMap((item): PersistedSidekickMessage[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const message = item as Record<string, unknown>;
    if (typeof message.id !== "string" || !message.id || (message.role !== "user" && message.role !== "assistant")
      || typeof message.content !== "string" || !message.content
      || typeof message.createdAt !== "number" || !Number.isSafeInteger(message.createdAt)) return [];
    return [{
      id: message.id,
      role: message.role,
      content: message.content,
      source: message.source === "AI" || message.source === "ENGINE" ? message.source : undefined,
      model: isSidekickModelId(message.model) ? message.model : undefined,
      createdAt: message.createdAt,
    }];
  });
  return { model: record.model, messages: messages.slice(-MAX_MESSAGES) };
}

export async function loadSidekickCloudState(marketFingerprint: string): Promise<SidekickCloudState | null> {
  const token = await accessToken();
  if (!token) return null;
  const response = await fetch(`/api/sidekick/state?marketFingerprint=${encodeURIComponent(marketFingerprint)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => undefined) as { state?: unknown } | undefined;
  return stateFrom(body?.state);
}

export async function saveSidekickCloudState(input: {
  marketFingerprint: string;
  model: SidekickModelId;
  messages: readonly PersistedSidekickMessage[];
}): Promise<void> {
  const token = await accessToken();
  if (!token) return;
  const response = await fetch("/api/sidekick/state", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, messages: input.messages.slice(-MAX_MESSAGES) }),
  });
  if (!response.ok) throw new Error("SIDEKICK_STATE_SYNC_FAILED");
}

export const EMPTY_SIDEKICK_CLOUD_STATE: SidekickCloudState = { model: DEFAULT_SIDEKICK_MODEL, messages: [] };
