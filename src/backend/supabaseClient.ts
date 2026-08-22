import { createClient, type Session } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/u, "") ?? "";
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

export const supabaseConfigured = Boolean(url && publishableKey);

/**
 * The publishable key is intentionally used here: it is safe in a browser and
 * Postgres RLS still requires the user's Auth JWT for every private row/RPC.
 */
export const supabase = supabaseConfigured
  ? createClient(url, publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })
  : null;

let cachedAccessToken: string | null = null;
let cachedSession: Session | null = null;
let initialSessionPromise: Promise<Session | null> = Promise.resolve(null);
let ensureSessionPromise: Promise<Session | null> | undefined;

function cacheSession(session: Session | null): Session | null {
  cachedSession = session;
  cachedAccessToken = session?.access_token ?? null;
  return session;
}

if (supabase) {
  initialSessionPromise = supabase.auth.getSession().then((result) => {
    return cacheSession(result.data.session ?? null);
  }).catch(() => cacheSession(null));
  supabase.auth.onAuthStateChange((_event, session) => { cacheSession(session); });
}

export function knownSupabaseAccessToken(): string | null {
  return cachedAccessToken;
}

/** Waits for restoration of an existing persisted session without creating a new anonymous identity. */
export async function restoredSupabaseAccessToken(): Promise<string | null> {
  if (cachedAccessToken) return cachedAccessToken;
  const session = await initialSessionPromise;
  return session?.access_token ?? null;
}

export function supabaseProjectUrl(): string | undefined {
  return supabaseConfigured ? url : undefined;
}

export async function currentSupabaseSession(): Promise<Session | null> {
  if (!supabase) return null;
  const result = await supabase.auth.getSession();
  return cacheSession(result.error ? null : result.data.session);
}

export async function signInSupabaseEmail(email: string, password: string): Promise<Session> {
  if (!supabase) throw new Error("SUPABASE_NOT_CONFIGURED");
  const result = await supabase.auth.signInWithPassword({ email, password });
  if (result.error || !result.data.session) throw result.error ?? new Error("SUPABASE_AUTH_FAILED");
  return cacheSession(result.data.session)!;
}

export async function signUpSupabaseEmail(email: string, password: string): Promise<Session | null> {
  if (!supabase) throw new Error("SUPABASE_NOT_CONFIGURED");
  const result = await supabase.auth.signUp({ email, password });
  if (result.error) throw result.error;
  return cacheSession(result.data.session);
}

/** Requires Anonymous Auth to be enabled in Supabase Auth settings. */
export async function signInSupabaseAnonymously(): Promise<Session> {
  if (!supabase) throw new Error("SUPABASE_NOT_CONFIGURED");
  const result = await supabase.auth.signInAnonymously();
  if (result.error || !result.data.session) throw result.error ?? new Error("SUPABASE_ANONYMOUS_AUTH_DISABLED");
  return cacheSession(result.data.session)!;
}

export async function ensureSupabaseSession(): Promise<Session | null> {
  if (!supabase) return null;
  if (cachedSession) return cachedSession;
  if (ensureSessionPromise) return ensureSessionPromise;
  ensureSessionPromise = (async () => {
    const restored = await initialSessionPromise;
    if (restored) return restored;
    const current = await currentSupabaseSession();
    if (current) return current;
    try { return await signInSupabaseAnonymously(); } catch { return null; }
  })().finally(() => { ensureSessionPromise = undefined; });
  return ensureSessionPromise;
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  const result = await supabase.auth.signOut();
  if (result.error) throw result.error;
  cacheSession(null);
}
