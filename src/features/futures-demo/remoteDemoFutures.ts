import { currentSupabaseSession } from "@/backend/supabaseClient";
import type {
  DemoCloseReason,
  DemoFuturesAccount,
  PlaceDemoOrderInput,
} from "./demoFuturesEngine";

export interface RemoteDemoAccountResponse {
  account: DemoFuturesAccount;
  version: number;
  accountId: string;
  updatedAt: string;
}

export interface RemoteDemoOrderResponse extends RemoteDemoAccountResponse {
  status: "FILLED" | "OPEN" | "EXPIRED";
  orderId: string;
}

function idempotencyKey(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}:${random}`;
}

/** Thin browser client for the authenticated Pages Function backend. */
export class SupabaseDemoFuturesBackend {
  public constructor(private readonly endpoint = "/api/demo") {}

  private async request<T>(path: string, method: "GET" | "POST", body?: Record<string, unknown>): Promise<T> {
    const session = await currentSupabaseSession();
    if (!session?.access_token) throw new Error("SUPABASE_AUTH_REQUIRED");
    const key = body ? idempotencyKey(path.replace(/^\//u, "")) : undefined;
    const response = await fetch(`${this.endpoint}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: body ? JSON.stringify({ ...body, idempotencyKey: key }) : undefined,
    });
    const payload = await response.json().catch(() => undefined) as { error?: string } & T;
    if (!response.ok) throw new Error(payload?.error ?? "DEMO_BACKEND_FAILED");
    return payload;
  }

  public account(): Promise<RemoteDemoAccountResponse> {
    return this.request<RemoteDemoAccountResponse>("/account", "GET");
  }

  public sync(account: DemoFuturesAccount, expectedVersion: number): Promise<RemoteDemoAccountResponse> {
    return this.request<RemoteDemoAccountResponse>("/sync", "POST", { state: account, expectedVersion });
  }

  public placeOrder(input: Omit<PlaceDemoOrderInput, "markPrice" | "now">): Promise<RemoteDemoOrderResponse> {
    return this.request<RemoteDemoOrderResponse>("/order", "POST", input as Record<string, unknown>);
  }

  public cancelOrder(orderId: string): Promise<RemoteDemoAccountResponse> {
    return this.request<RemoteDemoAccountResponse>("/cancel", "POST", { orderId });
  }

  public closePosition(positionId: string, reason: DemoCloseReason = "MANUAL"): Promise<RemoteDemoAccountResponse> {
    return this.request<RemoteDemoAccountResponse>("/close", "POST", { positionId, reason });
  }

  public processTick(symbol: string): Promise<RemoteDemoAccountResponse> {
    return this.request<RemoteDemoAccountResponse>("/tick", "POST", { symbol });
  }

  public reset(): Promise<RemoteDemoAccountResponse> {
    return this.request<RemoteDemoAccountResponse>("/reset", "POST", {});
  }
}
