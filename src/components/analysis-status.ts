import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";

export function analysisStatus(snapshot: FourTabAnalysisSnapshot | null, error?: Error | null) {
  if (error) return {
    label: snapshot ? "Giữ bản trước · lỗi cập nhật" : "Phân tích bị lỗi",
    tone: "negative" as const,
    detail: error.message || "Không thể tạo bản phân tích mới.",
  };
  if (!snapshot) return { label: "Đang phân tích", tone: "neutral" as const, detail: "Đang chờ dữ liệu engine." };
  if (snapshot.dataCoverage?.missingTimeframes.length) return { label: "Thiếu một phần dữ liệu", tone: "warning" as const, detail: `Thiếu khung: ${snapshot.dataCoverage.missingTimeframes.join(", ")}` };
  if (snapshot.dataCoverage?.mtfContext && (snapshot.dataCoverage.mtfContext.lowerTiming === "MISSING" || snapshot.dataCoverage.mtfContext.higherRegime === "MISSING")) return { label: "Ngữ cảnh MTF một phần", tone: "warning" as const, detail: "Dữ liệu đã tải nhưng chưa tạo đủ cấu trúc ở mọi vai trò MTF." };
  return { label: "Đã cập nhật", tone: "positive" as const, detail: "Bản phân tích mới nhất đã sẵn sàng." };
}
