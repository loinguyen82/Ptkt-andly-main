import { describe, expect, it } from "vitest";
import {
  clearDemoFuturesLocalAuthority,
  DEMO_FUTURES_LOCAL_AUTHORITY_KEY,
  enableDemoFuturesLocalAuthority,
  hasDemoFuturesLocalAuthority,
} from "./demoFuturesAuthority";

class MemoryStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

describe("demo Futures local authority", () => {
  it("persists Strategy Bot authority across reload-style reads and clears explicitly", () => {
    const storage = new MemoryStorage();
    expect(hasDemoFuturesLocalAuthority(storage)).toBe(false);

    enableDemoFuturesLocalAuthority(storage);
    expect(storage.getItem(DEMO_FUTURES_LOCAL_AUTHORITY_KEY)).toBe("STRATEGY_BOT");
    expect(hasDemoFuturesLocalAuthority(storage)).toBe(true);

    clearDemoFuturesLocalAuthority(storage);
    expect(hasDemoFuturesLocalAuthority(storage)).toBe(false);
  });

  it("does not accept unrelated authority values", () => {
    const storage = new MemoryStorage();
    storage.setItem(DEMO_FUTURES_LOCAL_AUTHORITY_KEY, "CLOUD");
    expect(hasDemoFuturesLocalAuthority(storage)).toBe(false);
  });
});
