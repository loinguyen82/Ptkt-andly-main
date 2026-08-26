export const DEMO_FUTURES_LOCAL_AUTHORITY_KEY = "spidertrade-demo-futures-local-authority-v1";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function hasDemoFuturesLocalAuthority(storage?: StorageLike): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    return target.getItem(DEMO_FUTURES_LOCAL_AUTHORITY_KEY) === "STRATEGY_BOT";
  } catch {
    return false;
  }
}

export function enableDemoFuturesLocalAuthority(storage?: StorageLike): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.setItem(DEMO_FUTURES_LOCAL_AUTHORITY_KEY, "STRATEGY_BOT");
  } catch {
    // Local paper execution remains usable even when persistence is blocked.
  }
}

export function clearDemoFuturesLocalAuthority(storage?: StorageLike): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.removeItem(DEMO_FUTURES_LOCAL_AUTHORITY_KEY);
  } catch {
    // Best-effort cleanup only.
  }
}
