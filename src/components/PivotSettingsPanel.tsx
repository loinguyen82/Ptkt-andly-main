import type { DailyPivotRecord, PivotIndicatorSettings, PivotLevelKey, PivotMethod } from "@/pivot-engine";

interface PivotSettingsPanelProps {
  settings: PivotIndicatorSettings;
  onChange: (next: PivotIndicatorSettings) => void;
  currentRecord?: DailyPivotRecord;
}

const METHOD_OPTIONS: ReadonlyArray<{ value: PivotMethod; label: string }> = [
  { value: "classic", label: "Classic" },
  { value: "fibonacci", label: "Fibonacci" },
  { value: "woodie", label: "Woodie" },
  { value: "camarilla", label: "Camarilla" },
  { value: "demark", label: "DeMark" },
];

const LEVEL_FIELDS: ReadonlyArray<{
  key: PivotLevelKey;
  label: string;
  showKey: keyof PivotIndicatorSettings;
}> = [
  { key: "r4", label: "Kháng cự cực xa", showKey: "showR4" },
  { key: "r3", label: "Kháng cự xa", showKey: "showR3" },
  { key: "r2", label: "Kháng cự tiếp theo", showKey: "showR2" },
  { key: "r1", label: "Kháng cự gần", showKey: "showR1" },
  { key: "p", label: "Mốc cân bằng", showKey: "showP" },
  { key: "s1", label: "Hỗ trợ gần", showKey: "showS1" },
  { key: "s2", label: "Hỗ trợ tiếp theo", showKey: "showS2" },
  { key: "s3", label: "Hỗ trợ xa", showKey: "showS3" },
  { key: "s4", label: "Hỗ trợ cực xa", showKey: "showS4" },
];

const LINE_WIDTHS: ReadonlyArray<1 | 2 | 3 | 4> = [1, 2, 3, 4];

function methodSupportsLevel(method: PivotMethod, key: PivotLevelKey): boolean {
  if (method === "demark") return key === "p" || key === "r1" || key === "s1";
  if (method === "camarilla") return true;
  return key !== "r4" && key !== "s4";
}

function formatLevelValue(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return "—";
  const digits = Math.abs(value) < 10 ? 4 : 2;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export default function PivotSettingsPanel({ settings, onChange, currentRecord }: PivotSettingsPanelProps) {
  const toggleLevel = (showKey: keyof PivotIndicatorSettings) => {
    onChange({ ...settings, [showKey]: !settings[showKey] });
  };

  const setColor = (key: keyof PivotIndicatorSettings["colors"], color: string) => {
    onChange({ ...settings, colors: { ...settings.colors, [key]: color } });
  };

  return (
    <div aria-label="Cài đặt mốc giá trong ngày">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold text-[#eaecef]">Mốc giá trong ngày</h2>
          <p className="mt-1 text-[10px] text-[#5e6673]">Chọn phương pháp và những đường cần giữ lại trên biểu đồ.</p>
        </div>
        <label className={`ui-pressable flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border px-2.5 text-[10px] ${settings.enabled ? "border-[#4b421f] bg-[#3d3215]/40 text-[#fcd535]" : "border-[#2b3139] text-[#848e9c]"}`}>
          <input type="checkbox" checked={settings.enabled} onChange={() => onChange({ ...settings, enabled: !settings.enabled })} className="h-3.5 w-3.5 accent-[#fcd535]" />
          Hiện
        </label>
      </div>

      <label className="mb-3 block text-[10px] text-[#848e9c]">
        Phương pháp Pivot
        <select
          aria-label="Phương pháp Pivot"
          value={settings.method}
          onChange={(event) => onChange({ ...settings, method: event.target.value as PivotMethod })}
          className="mt-1.5 h-9 w-full rounded-[3px] border border-[#474d57] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535]"
        >
          {METHOD_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>

      <div className="grid gap-1.5 sm:grid-cols-2">
        {LEVEL_FIELDS.map(({ key, label, showKey }) => {
          const supported = methodSupportsLevel(settings.method, key);
          return (
            <div key={key} className={`flex min-h-9 items-center gap-2 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2.5 text-[10px] ${supported ? "" : "opacity-40"}`}>
              <label className="flex flex-1 cursor-pointer items-center gap-1.5 text-[#848e9c]">
                <input
                  type="checkbox"
                  checked={supported && Boolean(settings[showKey])}
                  disabled={!supported}
                  onChange={() => toggleLevel(showKey)}
                  className="h-3.5 w-3.5 accent-[#fcd535]"
                />
                {label}
              </label>
              <input
                type="color"
                value={settings.colors[key]}
                disabled={!supported}
                onChange={(event) => setColor(key, event.target.value)}
                className="h-5 w-7 flex-none rounded-[2px] border border-[#474d57] bg-transparent"
                aria-label={`Màu ${label}`}
              />
              <span className="w-16 flex-none text-right font-mono text-[#b7bdc6]">
                {supported && settings.showLegendValues ? formatLevelValue(currentRecord?.[key]) : "—"}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-[10px]">
        <label className="flex items-center justify-between gap-2 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2.5 py-2 text-[#848e9c]">
          Độ dày
          <select value={settings.lineWidth} onChange={(event) => onChange({ ...settings, lineWidth: Number(event.target.value) as 1 | 2 | 3 | 4 })} className="rounded-[3px] border border-[#474d57] bg-[#0b0e11] px-1.5 py-1 text-[#eaecef] outline-none focus:border-[#fcd535]">
            {LINE_WIDTHS.map((width) => <option key={width} value={width}>{width}px</option>)}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2.5 py-2 text-[#848e9c]">
          Kiểu đường
          <select value={settings.lineStyle} onChange={(event) => onChange({ ...settings, lineStyle: event.target.value as PivotIndicatorSettings["lineStyle"] })} className="rounded-[3px] border border-[#474d57] bg-[#0b0e11] px-1.5 py-1 text-[#eaecef] outline-none focus:border-[#fcd535]">
            <option value="solid">Liền</option>
            <option value="dashed">Đứt đoạn</option>
            <option value="dotted">Chấm</option>
          </select>
        </label>
      </div>

      <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-[#848e9c]">
        <label className="flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2.5">
          <input type="checkbox" checked={settings.showPriceLabels} onChange={() => onChange({ ...settings, showPriceLabels: !settings.showPriceLabels })} className="h-3.5 w-3.5 accent-[#fcd535]" />
          Nhãn giá
        </label>
        <label className="flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2.5">
          <input type="checkbox" checked={settings.showLegendValues} onChange={() => onChange({ ...settings, showLegendValues: !settings.showLegendValues })} className="h-3.5 w-3.5 accent-[#fcd535]" />
          Giá trị hiện tại
        </label>
      </div>

      {!currentRecord && <p className="mt-3 border-l-2 border-[#fcd535] bg-[#3d3215]/30 px-3 py-2 text-[10px] text-[#fcd535]" role="status">Chưa đủ nến ngày để tạo các mốc cho phiên hiện tại.</p>}
    </div>
  );
}
