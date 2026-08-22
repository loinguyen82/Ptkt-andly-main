import { currentSupabaseSession, signInSupabaseAnonymously } from "./supabaseClient";

async function authorization(): Promise<Record<string, string> | null> {
  let session = await currentSupabaseSession();
  if (!session) {
    try { session = await signInSupabaseAnonymously(); } catch { return null; }
  }
  return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : null;
}

export async function saveSidekickCredential(providerKey: string): Promise<"SAVED" | "AUTH_REQUIRED" | "BACKEND_NOT_READY"> {
  if (import.meta.env.MODE === "test") return "AUTH_REQUIRED";
  const auth = await authorization(); if (!auth) return "AUTH_REQUIRED";
  const response = await fetch("/api/sidekick/credential", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ providerKey }) });
  if (response.ok) return "SAVED";
  return response.status === 401 ? "AUTH_REQUIRED" : "BACKEND_NOT_READY";
}

export async function sidekickCredentialConfigured(): Promise<boolean> {
  const auth = await authorization(); if (!auth) return false;
  const response = await fetch("/api/sidekick/credential", { headers: auth });
  const body = await response.json().catch(() => undefined) as { configured?: unknown } | undefined;
  return response.ok && body?.configured === true;
}

export async function deleteSidekickCredential(): Promise<void> {
  const auth = await authorization(); if (!auth) return;
  await fetch("/api/sidekick/credential", { method: "DELETE", headers: auth });
}
