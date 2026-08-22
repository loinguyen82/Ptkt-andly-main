import {
  SIDEKICK_CACHE_MAX_ENTRIES,
  SIDEKICK_CACHE_TTL_MS,
  SIDEKICK_CACHE_VERSION,
  SIDEKICK_PROMPT_VERSION,
  SIDEKICK_VALIDATOR_VERSION,
} from "./config";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class SidekickCache<T> {
  private readonly values = new Map<string, CacheEntry<T>>();

  constructor(
    private readonly maximumEntries = SIDEKICK_CACHE_MAX_ENTRIES,
    private readonly ttlMs = SIDEKICK_CACHE_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  key(parts: readonly unknown[]): string {
    return JSON.stringify([SIDEKICK_CACHE_VERSION, SIDEKICK_PROMPT_VERSION, SIDEKICK_VALIDATOR_VERSION, ...parts]);
  }

  get(key: string): T | undefined {
    const entry = this.values.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.values.delete(key);
      return undefined;
    }
    this.values.delete(key);
    this.values.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.maximumEntries <= 0 || this.ttlMs <= 0) return;
    this.values.delete(key);
    this.values.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.values.size > this.maximumEntries) {
      const oldest = this.values.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.values.delete(oldest);
    }
  }

  clear(): void {
    this.values.clear();
  }
}
