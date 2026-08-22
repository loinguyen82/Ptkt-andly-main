import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { analysisStatus } from "./analysis-status";

interface Props {
  snapshot: FourTabAnalysisSnapshot | null;
  error?: Error | null;
}

export default function AnalysisStatusBadge({ snapshot, error }: Props) {
  const status = analysisStatus(snapshot, error);
  const toneClass = status.tone === "positive"
    ? "bg-[#163b32] text-[#0ecb81]"
    : status.tone === "warning"
      ? "bg-[#3d3215] text-[#fcd535]"
      : status.tone === "negative"
        ? "bg-[#3b2027] text-[#f6465d]"
        : "bg-[#1e2329] text-[#848e9c]";

  return (
    <span
      role={error ? "alert" : "status"}
      title={status.detail}
      className={`engine-fresh-badge inline-flex items-center gap-1.5 rounded-[3px] px-1.5 py-1 text-[9px] font-medium ${toneClass}`}
    >
      {snapshot && !error && <span aria-hidden="true" className="engine-live-dot h-1.5 w-1.5 rounded-full bg-current" />}
      {status.label}
    </span>
  );
}
