import type { AutoFibSnapshot } from "@/auto-fib";
import type { FibConfluenceEvaluation } from "@/confluence";

interface AutoFibSettingsPanelProps {
  snapshot: AutoFibSnapshot | null;
  evaluation: FibConfluenceEvaluation | null;
  displayMode: "confluence-only" | "all-levels";
  onDisplayModeChange: (mode: "confluence-only" | "all-levels") => void;
}

export default function AutoFibSettingsPanel({ snapshot, evaluation, displayMode, onDisplayModeChange }: AutoFibSettingsPanelProps) {
  const highlightedCount = evaluation?.visibleRatios.length ?? 0;
  return (
    <div aria-label="Các mốc theo nhịp giá">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold text-[#eaecef]">Các mốc theo nhịp giá</h2>
          <p className="mt-1 text-[10px] leading-4 text-[#5e6673]">Ưu tiên mốc có nhiều tín hiệu trùng nhau hoặc hiển thị toàn bộ nhịp giá.</p>
        </div>
        <button
          type="button"
          aria-label="Đổi cách hiển thị các mốc theo nhịp giá"
          onClick={() => onDisplayModeChange(displayMode === "confluence-only" ? "all-levels" : "confluence-only")}
          className="ui-pressable min-h-8 flex-none rounded-[3px] border border-[#4b421f] bg-[#3d3215]/40 px-2.5 text-[10px] font-medium text-[#fcd535] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535]"
        >
          {displayMode === "confluence-only" ? "Chỉ mốc nổi bật" : "Hiện mọi mốc"}
        </button>
      </div>
      {snapshot ? (
        <div className="mt-3 grid gap-2 rounded-[4px] border border-[#2b3139] bg-[#181a20] p-3 text-[10px] text-[#848e9c] sm:grid-cols-3">
          <p>{snapshot.direction === "bullish" ? "Nhịp tăng đang được theo dõi" : "Nhịp giảm đang được theo dõi"}</p>
          <p>Từ <span className="font-mono text-[#eaecef]">{snapshot.start.price.toLocaleString()}</span> đến <span className="font-mono text-[#eaecef]">{snapshot.end.price.toLocaleString()}</span></p>
          <p>{displayMode === "all-levels" ? "Biểu đồ đang hiện tất cả mốc của nhịp này." : highlightedCount ? `${highlightedCount} mốc nổi bật đang được giữ lại.` : "Chưa có mốc nào đủ nổi bật."}</p>
        </div>
      ) : (
        <p className="mt-3 rounded-[4px] border border-dashed border-[#2b3139] px-3 py-4 text-center text-[10px] text-[#5e6673]">Chưa có nhịp giá đủ rõ để đánh dấu.</p>
      )}
    </div>
  );
}
