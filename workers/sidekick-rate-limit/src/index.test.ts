import { afterEach, describe, expect, it, vi } from "vitest";
import { SidekickRateLimit } from "./index";

class MemoryStorage {
  readonly values = new Map<string, unknown>();
  alarm: number | null = null;

  async get<T>(key: string): Promise<T | undefined> {
    return this.values.get(key) as T | undefined;
  }

  async put<T>(key: string, value: T): Promise<void> {
    this.values.set(key, value);
  }

  async delete(key: string | readonly string[]): Promise<void> {
    for (const item of typeof key === "string" ? [key] : key) this.values.delete(item);
  }

  async getAlarm(): Promise<number | null> {
    return this.alarm;
  }

  async setAlarm(scheduledTimeMs: number): Promise<void> {
    this.alarm = scheduledTimeMs;
  }
}

function consume(key: string): Request {
  return new Request("https://sidekick-rate-limit.internal/consume", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
}

describe("SidekickRateLimit Durable Object", () => {
  afterEach(() => vi.useRealTimers());

  it("enforces a durable per-client window and resets after expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-13T00:00:00.000Z"));
    const storage = new MemoryStorage();
    const limiter = new SidekickRateLimit({ storage });

    for (let index = 0; index < 12; index += 1) {
      expect((await limiter.fetch(consume("ip:203.0.113.10"))).status).toBe(204);
    }
    expect((await limiter.fetch(consume("ip:203.0.113.10"))).status).toBe(429);

    await vi.advanceTimersByTimeAsync(60_000);
    expect((await limiter.fetch(consume("ip:203.0.113.10"))).status).toBe(204);
  });

  it("rejects malformed and public limiter requests", async () => {
    const limiter = new SidekickRateLimit({ storage: new MemoryStorage() });
    expect((await limiter.fetch(new Request("https://sidekick-rate-limit.internal/not-consume"))).status).toBe(405);
    expect((await limiter.fetch(new Request("https://sidekick-rate-limit.internal/consume", { method: "POST", body: "not-json" }))).status).toBe(400);
  });

  it("removes expired windows when its alarm fires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-13T00:00:00.000Z"));
    const storage = new MemoryStorage();
    const limiter = new SidekickRateLimit({ storage });
    await limiter.fetch(consume("ip:203.0.113.10"));

    await vi.advanceTimersByTimeAsync(60_000);
    await limiter.alarm();

    expect(storage.values.size).toBe(0);
  });

  it("bounds durable client state instead of retaining unlimited attacker keys", async () => {
    const limiter = new SidekickRateLimit({ storage: new MemoryStorage() });
    for (let index = 0; index < 1_024; index += 1) {
      expect((await limiter.fetch(consume(`ip:198.51.100.${index}`))).status).toBe(204);
    }

    expect((await limiter.fetch(consume("ip:203.0.113.250"))).status).toBe(429);
  });
});
