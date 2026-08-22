const RATE_LIMIT_MAX_REQUESTS = 12;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_TRACKED_CLIENTS = 1_024;
const STORAGE_PREFIX = "client:";
const CLIENT_INDEX_KEY = "meta:clients";

interface RateWindow {
  startedAt: number;
  count: number;
}

type ClientIndex = Record<string, number>;

interface DurableStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string | readonly string[]): Promise<void>;
  getAlarm(): Promise<number | null>;
  setAlarm(scheduledTimeMs: number): Promise<void>;
}

interface DurableState {
  storage: DurableStorage;
}

function storageKey(clientKey: string): string {
  return `${STORAGE_PREFIX}${clientKey}`;
}

function parseClientKey(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 200
    ? value.trim()
    : undefined;
}

function isActiveWindow(window: RateWindow | undefined, now: number): window is RateWindow {
  return Boolean(window)
    && Number.isFinite(window.startedAt)
    && Number.isInteger(window.count)
    && window.count >= 0
    && now - window.startedAt < RATE_LIMIT_WINDOW_MS;
}

function activeClientIndex(value: unknown, now: number): ClientIndex {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key, startedAt]) => key.startsWith(STORAGE_PREFIX)
      && typeof startedAt === "number"
      && Number.isFinite(startedAt)
      && now - startedAt < RATE_LIMIT_WINDOW_MS));
}

/**
 * A single named Durable Object provides strongly consistent per-client
 * counting across Pages Function isolates and locations. It is intentionally
 * not exposed by the Worker fetch handler; Pages reaches it through a DO
 * binding only.
 */
export class SidekickRateLimit {
  constructor(private readonly state: DurableState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/consume") {
      return new Response(null, { status: 405 });
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return new Response(null, { status: 400 });
    }
    const key = payload !== null && typeof payload === "object"
      ? parseClientKey((payload as Record<string, unknown>).key)
      : undefined;
    if (!key) return new Response(null, { status: 400 });

    const now = Date.now();
    const keyForStorage = storageKey(key);
    const storedIndex = await this.state.storage.get<ClientIndex>(CLIENT_INDEX_KEY);
    const clients = activeClientIndex(storedIndex, now);
    const expired = Object.keys(storedIndex ?? {}).filter((item) => !(item in clients));
    const previous = await this.state.storage.get<RateWindow>(keyForStorage);
    const active = isActiveWindow(previous, now)
      ? previous
      : { startedAt: now, count: 0 };
    if (!(keyForStorage in clients) && Object.keys(clients).length >= MAX_TRACKED_CLIENTS) {
      if (expired.length) {
        await this.state.storage.delete(expired);
        await this.state.storage.put(CLIENT_INDEX_KEY, clients);
      }
      return new Response(null, { status: 429 });
    }
    active.count += 1;
    clients[keyForStorage] = active.startedAt;
    if (expired.length) await this.state.storage.delete(expired);
    await this.state.storage.put(keyForStorage, active);
    await this.state.storage.put(CLIENT_INDEX_KEY, clients);

    const nextAlarm = active.startedAt + RATE_LIMIT_WINDOW_MS;
    const currentAlarm = await this.state.storage.getAlarm();
    if (currentAlarm === null || nextAlarm < currentAlarm) {
      await this.state.storage.setAlarm(nextAlarm);
    }
    return new Response(null, { status: active.count <= RATE_LIMIT_MAX_REQUESTS ? 204 : 429 });
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    const storedIndex = await this.state.storage.get<ClientIndex>(CLIENT_INDEX_KEY);
    const clients = activeClientIndex(storedIndex, now);
    const expired = Object.keys(storedIndex ?? {}).filter((key) => !(key in clients));
    let nextAlarm: number | undefined;
    for (const startedAt of Object.values(clients)) {
      const expiry = startedAt + RATE_LIMIT_WINDOW_MS;
      nextAlarm = nextAlarm === undefined ? expiry : Math.min(nextAlarm, expiry);
    }
    if (expired.length) await this.state.storage.delete(expired);
    if (Object.keys(clients).length === 0 && storedIndex !== undefined) {
      await this.state.storage.delete(CLIENT_INDEX_KEY);
    } else if (expired.length || JSON.stringify(storedIndex ?? {}) !== JSON.stringify(clients)) {
      await this.state.storage.put(CLIENT_INDEX_KEY, clients);
    }
    if (nextAlarm !== undefined) await this.state.storage.setAlarm(nextAlarm);
  }
}

export default {
  fetch(): Response {
    // The limiter has no public HTTP surface. Pages Functions reach its named
    // Durable Object through the private service binding.
    return new Response("Not found", { status: 404 });
  },
};
