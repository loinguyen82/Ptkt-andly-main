import { currentSupabaseSession } from "./supabaseClient";

export interface PersistEngineSnapshotInput {
  engineId: string;
  engineVersion: string;
  symbol: string;
  timeframe: string;
  snapshotId: string;
  asOfCloseTime: number;
  inputFingerprint?: string;
  payload: unknown;
}

export async function persistEngineSnapshot(input: PersistEngineSnapshotInput): Promise<unknown> {
  const session = await currentSupabaseSession();
  if (!session?.access_token) throw new Error("SUPABASE_AUTH_REQUIRED");
  const response = await fetch("/api/engines/snapshot", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  const result = await response.json().catch(() => undefined) as { error?: string; snapshot?: unknown } | undefined;
  if (!response.ok) throw new Error(result?.error ?? "ENGINE_BACKEND_FAILED");
  return result?.snapshot;
}
