import {
  SIDEKICK_MAX_REQUEST_BODY_BYTES,
  SIDEKICK_RATE_LIMIT_MAX_CLIENTS,
  SIDEKICK_RATE_LIMIT_MAX_REQUESTS,
  SIDEKICK_RATE_LIMIT_WINDOW_MS,
} from "./config";
import { SidekickProviderError } from "./provider";
import { isValidProviderKey } from "./provider-key-storage";

export interface SidekickEndpointInput {
  method: string;
  providerKeyHeader?: string;
  environmentKey?: string;
  clientIdentifier?: string;
  body: string;
  signal?: AbortSignal;
  providerFetch?: typeof fetch;
  /** Optional server-side stream hook; never exposed to the browser provider key path. */
  onContent?: (delta: string) => void;
  onReasoningActivity?: () => void;
}

export interface SidekickEndpointResult {
  status: number;
  body: unknown;
}

interface RateWindow {
  startedAt: number;
  count: number;
}

const rateWindows = new Map<string, RateWindow>();

function consumeRateLimit(clientIdentifier: string | undefined, now = Date.now()): boolean {
  const client = clientIdentifier?.trim().slice(0, 200);
  if (!client) return true;
  const previous = rateWindows.get(client);
  const active = previous && now - previous.startedAt < SIDEKICK_RATE_LIMIT_WINDOW_MS
    ? previous
    : { startedAt: now, count: 0 };
  active.count += 1;
  rateWindows.delete(client);
  rateWindows.set(client, active);
  while (rateWindows.size > SIDEKICK_RATE_LIMIT_MAX_CLIENTS) {
    const oldest = rateWindows.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    rateWindows.delete(oldest);
  }
  return active.count <= SIDEKICK_RATE_LIMIT_MAX_REQUESTS;
}

export type SidekickRequestGuard =
  | { ok: true; providerKey: string }
  | { ok: false; result: SidekickEndpointResult };

export function guardSidekickProviderRequest(input: SidekickEndpointInput): SidekickRequestGuard {
  if (input.method === "OPTIONS") return { ok: false, result: { status: 204, body: undefined } };
  if (input.method !== "POST") return { ok: false, result: { status: 405, body: { error: "METHOD_NOT_ALLOWED" } } };
  if (input.signal?.aborted) return { ok: false, result: { status: 499, body: { error: "REQUEST_ABORTED" } } };
  if (!consumeRateLimit(input.clientIdentifier)) return { ok: false, result: { status: 429, body: { error: "SIDEKICK_RATE_LIMITED" } } };

  const providerKey = input.providerKeyHeader?.trim() || input.environmentKey?.trim();
  if (!providerKey) return { ok: false, result: { status: 503, body: { error: "SIDEKICK_PROVIDER_NOT_CONFIGURED" } } };
  if (!isValidProviderKey(providerKey)) return { ok: false, result: { status: 400, body: { error: "INVALID_PROVIDER_KEY" } } };
  if (typeof input.body !== "string") return { ok: false, result: { status: 400, body: { error: "INVALID_REQUEST" } } };
  if (input.body.length > SIDEKICK_MAX_REQUEST_BODY_BYTES || new TextEncoder().encode(input.body).byteLength > SIDEKICK_MAX_REQUEST_BODY_BYTES) {
    return { ok: false, result: { status: 413, body: { error: "PAYLOAD_TOO_LARGE" } } };
  }
  return { ok: true, providerKey };
}

export function sidekickProviderFailure(error: unknown, signal?: AbortSignal): SidekickEndpointResult {
  if (signal?.aborted) return { status: 499, body: { error: "REQUEST_ABORTED" } };
  if (error instanceof SidekickProviderError) {
    if (error.code === "INVALID_PROVIDER_KEY") return { status: 401, body: { error: "INVALID_PROVIDER_KEY" } };
    if (error.code === "PROVIDER_RATE_LIMITED") return { status: 429, body: { error: "SIDEKICK_RATE_LIMITED" } };
    if (error.code === "MODEL_UNAVAILABLE") return { status: 502, body: { error: "SIDEKICK_MODEL_UNAVAILABLE" } };
    if (error.status === 504) return { status: 504, body: { error: "SIDEKICK_PROVIDER_TIMEOUT" } };
  }
  return { status: 502, body: { error: "SIDEKICK_PROVIDER_UNAVAILABLE" } };
}
