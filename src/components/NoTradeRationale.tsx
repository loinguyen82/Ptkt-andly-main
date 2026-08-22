import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";

interface Props {
  snapshot: FourTabAnalysisSnapshot | null;
}

export default function NoTradeRationale({ snapshot }: Props) {
  if (!snapshot || snapshot.decisionScenario.state !== "NO_TRADE") return null;

  const needs = [
    snapshot.dataCoverage?.label === "THIẾU DỮ LIỆU" && "dữ liệu ở các khung thời gian",
    snapshot.directionStructure.direction === "NEUTRAL" && "một hướng đi rõ hơn",
    !snapshot.priceMap.checkpoint && "một vùng giá đáng chú ý",
    !snapshot.decisionScenario.invalidation && "mốc để biết khi nào kịch bản sai",
    snapshot.decisionScenario.weakeningReason,
  ].filter(Boolean);

  return (
    <div className="ui-alert-enter mx-4 mb-4 rounded-[4px] border border-[#4b421f] bg-[#3d3215] px-3 py-2.5 text-xs leading-5 text-[#fcd535] sm:mx-5">
      Chưa nên vào lệnh. Đang chờ {needs.join(", ") || "tín hiệu mới rõ ràng hơn"}.
    </div>
  );
}
