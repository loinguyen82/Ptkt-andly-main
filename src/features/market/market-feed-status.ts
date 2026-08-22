export const MARKET_FEED_STALE_AFTER_MS = 15_000;

export interface MarketFeedStatus {
  label: "Đang kết nối" | "Trực tiếp" | "REST dự phòng" | "Dữ liệu một phần" | "Dữ liệu chậm" | "Mất dữ liệu" | "Chưa có dữ liệu";
  tone: "positive" | "warning" | "negative" | "neutral";
}

export function marketFeedStatus(input: { loading: boolean; error?: string; socketConnected: boolean; lastUpdated?: number; now?: number }): MarketFeedStatus {
  const now = input.now ?? Date.now();
  if (input.lastUpdated === undefined) {
    if (input.loading) return { label: "Đang kết nối", tone: "neutral" };
    if (input.error) return { label: "Mất dữ liệu", tone: "negative" };
    return { label: "Chưa có dữ liệu", tone: "neutral" };
  }
  if (!Number.isFinite(input.lastUpdated) || input.lastUpdated < 0 || now - input.lastUpdated > MARKET_FEED_STALE_AFTER_MS) return { label: "Dữ liệu chậm", tone: "negative" };
  if (input.error) return { label: "Dữ liệu một phần", tone: "warning" };
  if (input.socketConnected) return { label: "Trực tiếp", tone: "positive" };
  return { label: "REST dự phòng", tone: "warning" };
}
