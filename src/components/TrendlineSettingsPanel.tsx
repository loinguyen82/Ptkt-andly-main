import { normalizeTrendlineUiSettings, type TrendlineUiSettings } from "@/trendlineSettings";

interface Props {
  settings: TrendlineUiSettings;
  onChange: (settings: TrendlineUiSettings) => void;
  onReset: () => void;
}

export default function TrendlineSettingsPanel({ settings, onChange, onReset }: Props) {
  const update = <K extends keyof TrendlineUiSettings>(key: K, value: TrendlineUiSettings[K]) => {
    onChange(normalizeTrendlineUiSettings({ ...settings, [key]: value }));
  };

  return (
    <div aria-label="Cài đặt đường xu hướng">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xs font-semibold text-[#eaecef]">Đường xu hướng</h2>
          <p className="mt-1 text-[10px] text-[#5e6673]">Giảm số đường để tập trung vào cấu trúc rõ nhất.</p>
        </div>
        <button type="button" onClick={onReset} className="ui-pressable min-h-8 rounded-[3px] border border-[#2b3139] px-2.5 text-[10px] text-[#fcd535] hover:border-[#4b421f]">Đặt lại</button>
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <label className="text-[#848e9c]">
          Kiểu phân tích
          <select
            value={settings.analysisType}
            onChange={(event) => update("analysisType", event.target.value as TrendlineUiSettings["analysisType"])}
            className="mt-1.5 h-9 w-full rounded-[3px] border border-[#474d57] bg-[#181a20] px-2 text-[#eaecef] outline-none focus:border-[#fcd535]"
          >
            <option value="enhanced">Enhanced · nhạy hơn</option>
            <option value="standard">Standard · cân bằng</option>
            <option value="original">Original · swing lớn</option>
          </select>
        </label>
        <label className="text-[#848e9c]">
          Cách lấy giá
          <select
            value={settings.drawingInput}
            onChange={(event) => update("drawingInput", event.target.value as TrendlineUiSettings["drawingInput"])}
            className="mt-1.5 h-9 w-full rounded-[3px] border border-[#474d57] bg-[#181a20] px-2 text-[#eaecef] outline-none focus:border-[#fcd535]"
          >
            <option value="WICK">Theo bóng nến</option>
            <option value="BODY">Theo thân nến</option>
          </select>
        </label>
        <label className="text-[#848e9c]">
          Số đường hiển thị
          <input
            type="number"
            min="1"
            max="8"
            value={settings.primaryLineCount}
            onChange={(event) => update("primaryLineCount", Number(event.target.value))}
            className="mt-1.5 h-9 w-full rounded-[3px] border border-[#474d57] bg-[#181a20] px-2 text-[#eaecef] outline-none focus:border-[#fcd535]"
          />
        </label>
        <label className="text-[#848e9c]">
          Nhóm chất lượng
          <select
            value={settings.qualityMode}
            onChange={(event) => update("qualityMode", event.target.value as TrendlineUiSettings["qualityMode"])}
            className="mt-1.5 h-9 w-full rounded-[3px] border border-[#474d57] bg-[#181a20] px-2 text-[#eaecef] outline-none focus:border-[#fcd535]"
          >
            <option value="MOST_RELEVANT">Chọn lọc nhất</option>
            <option value="MORE_LINES">Mở rộng</option>
            <option value="ALL">Tất cả ứng viên</option>
          </select>
        </label>
        <label className="text-[#848e9c]">
          Báo giá đến gần · {settings.nearTouchAtrFactor.toFixed(2)} ATR
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={settings.nearTouchAtrFactor}
            onChange={(event) => update("nearTouchAtrFactor", Number(event.target.value))}
            className="mt-3 w-full accent-[#fcd535]"
          />
        </label>
        <label className="col-span-2 rounded-[4px] border border-[#2b3139] bg-[#181a20] p-3 text-[#848e9c]">
          Độ chọn lọc
          <input
            type="range"
            min="0"
            max="100"
            step="5"
            value={settings.minimumScore}
            onChange={(event) => update("minimumScore", Number(event.target.value))}
            className="mt-2 w-full accent-[#fcd535]"
            aria-valuetext={`${settings.minimumScore} trên 100`}
          />
          <span className="mt-1 flex justify-between text-[9px] text-[#5e6673]"><span>Hiện nhiều hơn</span><span>Chỉ đường rõ</span></span>
        </label>
      </div>

      <div className="mt-3 grid gap-2 text-[10px] text-[#848e9c] sm:grid-cols-2">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3"><input className="accent-[#fcd535]" type="checkbox" checked={settings.supplementalLines} onChange={(event) => update("supplementalLines", event.target.checked)} /> Hiện thêm đường phụ</label>
        <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-[4px] border border-[#2b3139] bg-[#181a20] px-3"><input className="accent-[#fcd535]" type="checkbox" checked={settings.pulseEnabled} onChange={(event) => update("pulseEnabled", event.target.checked)} /> Làm nổi đường giá đang đến gần</label>
      </div>
    </div>
  );
}
