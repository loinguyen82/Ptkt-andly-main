import {
  cancelDemoOrder,
  closeDemoPosition,
  createDemoFuturesAccount,
  isDemoFuturesAccount,
  placeDemoOrder,
  processDemoMarketTick,
  type DemoCloseReason,
  type DemoFuturesAccount,
  type PlaceDemoOrderInput,
} from "../../../src/features/futures-demo/demoFuturesEngine";

const MAX_BODY_BYTES = 256 * 1024;
const SYMBOL_PATTERN = /^[A-Z0-9_]{2,40}$/u;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{8,160}$/u;

export interface DemoPagesContext {
  request: Request;
  params: { path?: string | string[] };
  env: {
    SUPABASE_URL?: string;
    SUPABASE_SECRET_KEY?: string;
    SUPABASE_SERVICE_ROLE_KEY?: string;
  };
}

interface AccountRow {
  id: string;
  user_id: string;
  state: unknown;
  state_version: number;
  created_at: string;
  updated_at: string;
}

class DemoApiError extends Error {
  public constructor(public readonly status: number, public readonly code: string, message = code) {
    super(message);
  }
}

function json(body: unknown, status = 200, origin?: string): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Origin",
  });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, content-type, idempotency-key");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function sameOrigin(request: Request): string | undefined {
  const origin = request.headers.get("origin");
  if (!origin) return undefined;
  return origin === new URL(request.url).origin ? origin : undefined;
}

function requestPath(context: DemoPagesContext): string {
  const raw = context.params.path;
  const parts = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return parts.map((part) => part.trim().toLowerCase()).filter(Boolean).join("/");
}

function requireConfig(env: DemoPagesContext["env"]): { url: string; key: string } {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/u.test(url) || !key) {
    throw new DemoApiError(503, "SUPABASE_NOT_CONFIGURED");
  }
  return { url, key };
}

function bearerToken(request: Request): string {
  const value = request.headers.get("authorization")?.trim() ?? "";
  const match = /^Bearer\s+([^\s]+)$/iu.exec(value);
  if (!match?.[1] || match[1].length > 8_000) throw new DemoApiError(401, "AUTH_REQUIRED");
  return match[1];
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") throw new DemoApiError(415, "UNSUPPORTED_MEDIA_TYPE");
  const declared = request.headers.get("content-length");
  if (declared && /^\d+$/u.test(declared) && Number(declared) > MAX_BODY_BYTES) {
    throw new DemoApiError(413, "PAYLOAD_TOO_LARGE");
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new DemoApiError(413, "PAYLOAD_TOO_LARGE");
  if (!text.trim()) throw new DemoApiError(400, "INVALID_JSON");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new DemoApiError(400, "INVALID_JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new DemoApiError(400, "INVALID_JSON");
  return parsed as Record<string, unknown>;
}

function stringValue(value: unknown, code: string): string {
  if (typeof value !== "string" || !value.trim()) throw new DemoApiError(400, code);
  return value.trim();
}

function normalizedSymbol(value: unknown): string {
  const symbol = stringValue(value, "INVALID_SYMBOL").toUpperCase();
  if (!SYMBOL_PATTERN.test(symbol)) throw new DemoApiError(400, "INVALID_SYMBOL");
  return symbol;
}

function positiveNumber(value: unknown, code: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new DemoApiError(400, code);
  return value;
}

function optionalPositiveNumber(value: unknown, code: string): number | undefined {
  if (value === undefined) return undefined;
  return positiveNumber(value, code);
}

function orderSide(value: unknown): PlaceDemoOrderInput["side"] {
  if (value !== "LONG" && value !== "SHORT") throw new DemoApiError(400, "INVALID_ORDER_SIDE");
  return value;
}

function orderType(value: unknown): PlaceDemoOrderInput["type"] {
  if (value !== "MARKET" && value !== "LIMIT" && value !== "STOP" && value !== "STOP_MARKET" && value !== "TAKE_PROFIT" && value !== "TAKE_PROFIT_MARKET") throw new DemoApiError(400, "INVALID_ORDER_TYPE");
  return value;
}

function timeInForce(value: unknown): PlaceDemoOrderInput["timeInForce"] {
  if (value === undefined) return undefined;
  if (value !== "GTC" && value !== "IOC" && value !== "FOK" && value !== "GTX") throw new DemoApiError(400, "INVALID_TIME_IN_FORCE");
  return value;
}

function workingType(value: unknown): PlaceDemoOrderInput["workingType"] {
  if (value === undefined) return undefined;
  if (value !== "MARK_PRICE" && value !== "CONTRACT_PRICE") throw new DemoApiError(400, "INVALID_WORKING_TYPE");
  return value;
}

function optionalBoolean(value: unknown, code: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new DemoApiError(400, code);
  return value;
}

function marginMode(value: unknown): PlaceDemoOrderInput["marginMode"] {
  if (value !== "CROSS" && value !== "ISOLATED") throw new DemoApiError(400, "INVALID_MARGIN_MODE");
  return value;
}

function closeReason(value: unknown): DemoCloseReason {
  if (value === undefined) return "MANUAL";
  if (value !== "MANUAL" && value !== "TAKE_PROFIT" && value !== "STOP_LOSS" && value !== "LIQUIDATION") {
    throw new DemoApiError(400, "INVALID_CLOSE_REASON");
  }
  return value;
}

function idempotencyKey(request: Request, body?: Record<string, unknown>): string {
  const value = request.headers.get("idempotency-key")?.trim() ?? (typeof body?.idempotencyKey === "string" ? body.idempotencyKey.trim() : "");
  if (!IDEMPOTENCY_PATTERN.test(value)) throw new DemoApiError(400, "INVALID_IDEMPOTENCY_KEY");
  return value;
}

function accountFromRow(row: AccountRow): { account: DemoFuturesAccount; version: number; accountId: string } {
  if (!isDemoFuturesAccount(row.state) || !Number.isSafeInteger(row.state_version) || row.state_version < 0) {
    throw new DemoApiError(500, "INVALID_STORED_DEMO_STATE");
  }
  return { account: row.state, version: row.state_version, accountId: row.id };
}

async function supabaseRequest(
  config: { url: string; key: string },
  accessToken: string | undefined,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set("apikey", config.key);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("Accept", "application/json");
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`${config.url}${path}`, { ...init, headers });
  const text = await response.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  if (!response.ok) {
    const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const upstreamCode = typeof record.code === "string" ? record.code : undefined;
    if (upstreamCode === "40001" || record.message === "DEMO_VERSION_CONFLICT") throw new DemoApiError(409, "DEMO_VERSION_CONFLICT");
    if (response.status === 401) throw new DemoApiError(401, "AUTH_INVALID");
    throw new DemoApiError(502, "SUPABASE_REQUEST_FAILED");
  }
  return body;
}

async function authenticatedUser(config: { url: string; key: string }, token: string): Promise<string> {
  const body = await supabaseRequest(config, token, "/auth/v1/user");
  const id = body && typeof body === "object" && typeof (body as { id?: unknown }).id === "string"
    ? (body as { id: string }).id
    : undefined;
  if (!id) throw new DemoApiError(401, "AUTH_INVALID");
  return id;
}

async function rpc<T>(config: { url: string; key: string }, name: string, payload: Record<string, unknown>): Promise<T> {
  // RPC execution is server-only. The user's JWT is verified through
  // /auth/v1/user first; the server key is used only for the privileged RPC
  // call, with the verified user id passed as an explicit argument. New
  // sb_secret keys stay in `apikey` only; legacy service_role JWTs also use
  // Authorization for PostgREST role selection (handled just below).
  const serverAuthorization = config.key.startsWith("sb_secret_") ? undefined : config.key;
  const body = await supabaseRequest(config, serverAuthorization, `/rest/v1/rpc/${name}`, {
    method: "POST",
    body: JSON.stringify(payload),
    headers: { Prefer: "return=representation" },
  });
  if (!Array.isArray(body) || !body[0]) throw new DemoApiError(502, "SUPABASE_INVALID_RESPONSE");
  return body[0] as T;
}

async function loadAccount(config: { url: string; key: string }, userId: string): Promise<AccountRow> {
  return rpc<AccountRow>(config, "demo_get_or_create_account", { p_user_id: userId });
}

async function commitState(
  config: { url: string; key: string },
  userId: string,
  state: DemoFuturesAccount,
  expectedVersion: number,
  eventType: "ORDER" | "CANCEL" | "CLOSE" | "TICK" | "RESET",
  key: string,
  payload: Record<string, unknown>,
): Promise<AccountRow> {
  return rpc<AccountRow>(config, "demo_commit_state", {
    p_user_id: userId,
    p_state: state,
    p_expected_version: expectedVersion,
    p_event_type: eventType,
    p_idempotency_key: key,
    p_payload: payload,
  });
}

interface BinanceMarketSnapshot {
  markPrice: number;
  indexPrice?: number;
  lastFundingRate?: number;
  nextFundingTime?: number;
}

async function marketSnapshot(symbol: string): Promise<BinanceMarketSnapshot> {
  let response: Response | undefined;
  try {
    response = await fetch(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${encodeURIComponent(symbol)}`);
  } catch {
    response = undefined;
  }
  if (!response?.ok) {
    try {
      response = await fetch(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${encodeURIComponent(symbol)}`);
    } catch {
      throw new DemoApiError(502, "MARK_PRICE_UNAVAILABLE");
    }
    if (!response.ok) throw new DemoApiError(502, "MARK_PRICE_UNAVAILABLE");
    const fallback = await response.json() as { price?: unknown };
    const fallbackPrice = typeof fallback.price === "string" ? Number(fallback.price) : fallback.price;
    if (typeof fallbackPrice !== "number" || !Number.isFinite(fallbackPrice) || fallbackPrice <= 0) throw new DemoApiError(502, "MARK_PRICE_INVALID");
    return { markPrice: fallbackPrice };
  }
  const body = await response.json() as { markPrice?: unknown; indexPrice?: unknown; lastFundingRate?: unknown; nextFundingTime?: unknown };
  const price = typeof body.markPrice === "string" ? Number(body.markPrice) : body.markPrice;
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) throw new DemoApiError(502, "MARK_PRICE_INVALID");
  const indexPrice = typeof body.indexPrice === "string" ? Number(body.indexPrice) : body.indexPrice;
  const lastFundingRate = typeof body.lastFundingRate === "string" ? Number(body.lastFundingRate) : body.lastFundingRate;
  const nextFundingTime = typeof body.nextFundingTime === "string" ? Number(body.nextFundingTime) : body.nextFundingTime;
  return {
    markPrice: price,
    ...(typeof indexPrice === "number" && Number.isFinite(indexPrice) && indexPrice > 0 ? { indexPrice } : {}),
    ...(typeof lastFundingRate === "number" && Number.isFinite(lastFundingRate) ? { lastFundingRate } : {}),
    ...(typeof nextFundingTime === "number" && Number.isSafeInteger(nextFundingTime) ? { nextFundingTime } : {}),
  };
}

function responseAccount(row: AccountRow, extra: Record<string, unknown> = {}) {
  const parsed = accountFromRow(row);
  return { ...extra, account: parsed.account, version: parsed.version, accountId: parsed.accountId, updatedAt: row.updated_at };
}

export async function handleDemoRequest(context: DemoPagesContext): Promise<Response> {
  const origin = sameOrigin(context.request);
  if (context.request.headers.get("origin") && !origin) return json({ error: "CROSS_ORIGIN_REQUEST_DENIED" }, 403);
  if (context.request.method === "OPTIONS") return json({ ok: true }, 204, origin);

  try {
    if (context.request.method !== "GET" && context.request.method !== "POST") throw new DemoApiError(405, "METHOD_NOT_ALLOWED");
    const config = requireConfig(context.env);
    const token = bearerToken(context.request);
    const userId = await authenticatedUser(config, token);
    const path = requestPath(context);

    if (context.request.method === "GET" && path === "account") {
      const row = await loadAccount(config, userId);
      return json(responseAccount(row), 200, origin);
    }
    if (context.request.method !== "POST") throw new DemoApiError(405, "METHOD_NOT_ALLOWED");
    const body = await readJson(context.request);
    const currentRow = await loadAccount(config, userId);
    const current = accountFromRow(currentRow);
    const key = idempotencyKey(context.request, body);
    const now = Date.now();

    if (path === "sync") {
      if (current.version !== 0) throw new DemoApiError(409, "DEMO_SYNC_NOT_NEEDED");
      if (!Number.isSafeInteger(body.expectedVersion) || (body.expectedVersion as number) < 0) {
        throw new DemoApiError(400, "INVALID_EXPECTED_VERSION");
      }
      if (!isDemoFuturesAccount(body.state)) throw new DemoApiError(400, "INVALID_DEMO_STATE");
      const row = await commitState(config, userId, body.state, body.expectedVersion as number, "ORDER", key, { action: "LOCAL_MIGRATION" });
      return json(responseAccount(row, { migrated: true }), 200, origin);
    }

    if (path === "order") {
      const symbol = normalizedSymbol(body.symbol);
      const side = orderSide(body.side);
      const type = orderType(body.type);
      const mode = marginMode(body.marginMode);
      if (!Number.isSafeInteger(body.leverage) || (body.leverage as number) < 1 || (body.leverage as number) > 125) {
        throw new DemoApiError(400, "INVALID_LEVERAGE");
      }
      const margin = positiveNumber(body.margin, "INVALID_MARGIN");
      const orderPrice = optionalPositiveNumber(body.orderPrice, "INVALID_ORDER_PRICE");
      const stopPrice = optionalPositiveNumber(body.stopPrice, "INVALID_STOP_PRICE");
      const tif = timeInForce(body.timeInForce);
      const triggerWorkingType = workingType(body.workingType);
      const reduceOnly = optionalBoolean(body.reduceOnly, "INVALID_REDUCE_ONLY");
      const snapshot = await marketSnapshot(symbol);
      const takeProfit = optionalPositiveNumber(body.takeProfit, "INVALID_TAKE_PROFIT");
      const stopLoss = optionalPositiveNumber(body.stopLoss, "INVALID_STOP_LOSS");
      const input: PlaceDemoOrderInput = {
        symbol,
        side,
        type,
        marginMode: mode,
        leverage: body.leverage as number,
        margin,
        markPrice: snapshot.markPrice,
        orderPrice,
        stopPrice,
        timeInForce: tif,
        workingType: triggerWorkingType,
        reduceOnly,
        takeProfit,
        stopLoss,
        now,
      };
      let result: ReturnType<typeof placeDemoOrder>;
      try {
        result = placeDemoOrder(current.account, input);
      } catch {
        throw new DemoApiError(400, "DEMO_ORDER_REJECTED");
      }
      const row = await commitState(config, userId, result.account, current.version, "ORDER", key, { symbol, side: input.side, type: input.type });
      return json(responseAccount(row, { status: result.status, orderId: result.orderId }), 200, origin);
    }

    if (path === "cancel") {
      const orderId = stringValue(body.orderId, "INVALID_ORDER_ID");
      if (!current.account.openOrders.some((order) => order.id === orderId)) throw new DemoApiError(404, "ORDER_NOT_FOUND");
      const next = cancelDemoOrder(current.account, orderId);
      const row = await commitState(config, userId, next, current.version, "CANCEL", key, { orderId });
      return json(responseAccount(row, { orderId }), 200, origin);
    }

    if (path === "close") {
      const positionId = stringValue(body.positionId, "INVALID_POSITION_ID");
      const position = current.account.positions.find((item) => item.id === positionId);
      if (!position) throw new DemoApiError(404, "POSITION_NOT_FOUND");
      const exitPrice = (await marketSnapshot(position.symbol)).markPrice;
      const reason = closeReason(body.reason);
      const next = closeDemoPosition(current.account, positionId, exitPrice, reason, now);
      const row = await commitState(config, userId, next, current.version, "CLOSE", key, { positionId, reason });
      return json(responseAccount(row, { positionId, exitPrice }), 200, origin);
    }

    if (path === "tick") {
      const symbol = normalizedSymbol(body.symbol);
      const snapshot = await marketSnapshot(symbol);
      const previousFundingTime = current.account.nextFundingTimes?.[symbol];
      const shouldSettleFunding = previousFundingTime !== undefined
        && previousFundingTime <= now
        && snapshot.lastFundingRate !== undefined;
      const next = processDemoMarketTick(current.account, symbol, snapshot.markPrice, now, {
        indexPrice: snapshot.indexPrice,
        fundingRate: shouldSettleFunding ? snapshot.lastFundingRate : undefined,
        fundingTime: shouldSettleFunding ? previousFundingTime : undefined,
        nextFundingTime: snapshot.nextFundingTime,
      });
      const row = await commitState(config, userId, next, current.version, "TICK", key, { symbol, markPrice: snapshot.markPrice, indexPrice: snapshot.indexPrice });
      return json(responseAccount(row, { symbol, markPrice: snapshot.markPrice, indexPrice: snapshot.indexPrice, fundingRate: snapshot.lastFundingRate, nextFundingTime: snapshot.nextFundingTime }), 200, origin);
    }

    if (path === "reset") {
      const row = await commitState(config, userId, createDemoFuturesAccount(), current.version, "RESET", key, {});
      return json(responseAccount(row), 200, origin);
    }

    throw new DemoApiError(404, "DEMO_ROUTE_NOT_FOUND");
  } catch (error) {
    if (error instanceof DemoApiError) return json({ error: error.code }, error.status, origin);
    return json({ error: "DEMO_BACKEND_FAILED" }, 500, origin);
  }
}
