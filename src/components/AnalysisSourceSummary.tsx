import type { AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
import { analysisSourceDisplayLabel } from "@/presentation/everyday-language";
interface Props { sources: AnalysisSourceSettings; }
export default function AnalysisSourceSummary({ sources }: Props) {
  const enabled = Object.entries(sources)
    .filter(([, value]) => value)
    .map(([key]) => analysisSourceDisplayLabel(key))
    .join(", ");
  return <p className="mt-3 border-l-2 border-[#fcd535] bg-[#181a20] px-3 py-2 text-[10px] leading-4 text-[#848e9c]">Kế hoạch đang đọc: <span className="text-[#b7bdc6]">{enabled || "chưa chọn nguồn nào"}</span>.</p>;
}
