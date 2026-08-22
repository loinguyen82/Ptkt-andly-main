import type { AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
interface Props { value: AnalysisSourceSettings; onChange: (value: AnalysisSourceSettings) => void; }
const entries: ReadonlyArray<{ key: keyof AnalysisSourceSettings; label: string }> = [
  { key: "trendline", label: "Đường xu hướng" },
  { key: "fib", label: "Các mốc theo nhịp giá" },
  { key: "pivot", label: "Mốc giá trong ngày" },
  { key: "ichimoku", label: "Xu hướng nhiều lớp" },
  { key: "volume", label: "Dòng tiền" },
];
export default function AnalysisSourceSettingsPanel({ value, onChange }: Props) {
  return (
    <section>
      <p className="text-xs font-semibold text-[#eaecef]">Dữ liệu dùng để đánh giá</p>
      <p className="mt-1 text-[10px] leading-4 text-[#5e6673]">Tắt mục nào thì kế hoạch và Sidekick sẽ không dùng mục đó. Các đường trên biểu đồ vẫn được giữ nguyên.</p>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((entry) => (
          <label key={entry.key} className={`ui-pressable flex min-h-10 cursor-pointer items-center gap-2.5 rounded-[4px] border px-3 text-xs ${value[entry.key] ? "border-[#4b421f] bg-[#3d3215]/30 text-[#eaecef]" : "border-[#2b3139] bg-[#181a20] text-[#848e9c]"}`}>
            <input className="h-3.5 w-3.5 accent-[#fcd535]" type="checkbox" checked={value[entry.key]} onChange={() => onChange({ ...value, [entry.key]: !value[entry.key] })} />
            <span>{entry.label}</span>
          </label>
        ))}
      </div>
    </section>
  );
}
