import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInAnonymously: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => { resolve = onResolve; });
  return { promise, resolve };
}

const session = {
  access_token: "access-token",
  token_type: "bearer",
  expires_in: 3_600,
  expires_at: 3_600,
  refresh_token: "refresh-token",
  user: { id: "user-1" },
};

describe("Supabase session bootstrap", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "publishable-key");
    mocks.getSession.mockReset().mockResolvedValue({ data: { session: null }, error: null });
    mocks.signInAnonymously.mockReset();
    mocks.signInWithPassword.mockReset();
    mocks.signUp.mockReset();
    mocks.signOut.mockReset();
    mocks.onAuthStateChange.mockReset().mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
    mocks.createClient.mockReset().mockReturnValue({
      auth: {
        getSession: mocks.getSession,
        onAuthStateChange: mocks.onAuthStateChange,
        signInAnonymously: mocks.signInAnonymously,
        signInWithPassword: mocks.signInWithPassword,
        signUp: mocks.signUp,
        signOut: mocks.signOut,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("shares one anonymous sign-in across concurrent consumers", async () => {
    const pendingSignIn = deferred<{ data: { session: typeof session }; error: null }>();
    mocks.signInAnonymously.mockReturnValue(pendingSignIn.promise);
    const { ensureSupabaseSession } = await import("./supabaseClient");

    const first = ensureSupabaseSession();
    const second = ensureSupabaseSession();
    await Promise.resolve();
    await Promise.resolve();
    pendingSignIn.resolve({ data: { session }, error: null });

    await expect(first).resolves.toMatchObject({ access_token: "access-token" });
    await expect(second).resolves.toMatchObject({ access_token: "access-token" });
    expect(mocks.signInAnonymously).toHaveBeenCalledTimes(1);
  });
});
