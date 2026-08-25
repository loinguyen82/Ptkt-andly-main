import { useEffect, useMemo, useState } from "react";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import {
  strategyScriptHash,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "@/features/strategy/strategyScript";
import {
  STRATEGY_SCRIPT_ALERTS_EVENT,
  armStrategyScriptAlert,
  disarmStrategyScriptAlert,
  loadArmedStrategyScriptAlerts,
  type ArmedStrategyScriptAlert,
} from "./strategy-script-alert";

interface StrategyScriptAlertControlsProps {
  snapshot: FourTabAnalysisSnapshot;
  selected?: StrategyScript;
  evaluation?: StrategyScriptEvaluation;
}

function hashShort(value: string): string {
  return value.length > 10 ? `${value.slice(0, 10)}…` : value;
}

function sameContext(alert: ArmedStrategyScriptAlert, snapshot: FourTabAnalysisSnapshot): boolean {
  return alert.symbol === snapshot.symbol.trim().toUpperCase()
    && alert.timeframe === snapshot.primaryTimeframe.trim();
}

export default function StrategyScriptAlertControls({
  snapshot,
  selected,
  evaluation,
}: StrategyScriptAlertControlsProps) {
  const [armed, setArmed] = useState<ArmedStrategyScriptAlert[]>(loadArmedStrategyScriptAlerts);
  const contextAlerts = useMemo(
    () => armed.filter((alert) => sameContext(alert, snapshot)),
    [armed, snapshot],
  );
  const selectedArmed = useMemo(
    () => selected ? contextAlerts.find((alert) => alert.script.id === selected.id) : undefined,
    [contextAlerts, selected],
  );
  const selectedHash = selected ? strategyScriptHash(selected) : undefined;
  const selectedIsCurrent = Boolean(selectedArmed && selectedHash === selectedArmed.scriptHash);

  useEffect(() => {
    const refresh = () => setArmed(loadArmedStrategyScriptAlerts());
    window.addEventListener(STRATEGY_SCRIPT_ALERTS_EVENT, refresh);
    return () => window.removeEventListener(STRATEGY_SCRIPT_ALERTS_EVENT, refresh);
  }, []);

  const refresh = () => setArmed(loadArmedStrategyScriptAlerts());
  const armSelected = () => {
    if (!selected || !evaluation) return;
    armStrategyScriptAlert(selected, snapshot, evaluation);
    refresh();
  };
  const disarm = (id: string) => {
    disarmStrategyScriptAlert(id);
    refresh();
  };

  return (
    <section aria-labelledby="strategy-alert-title" className="mt-3 rounded-[5px] border border-[#2b3139] bg-[#111318] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 id="strategy-alert-title" className="text-[10px] font-semibold text-[#eaecef]">Alert theo saved Strategy Script</h4>
          <p className="mt-1 text-[9px] leading-4 text-[#5e6673]">Arm một bản snapshot của script cho đúng symbol/timeframe hiện tại. Library edit sau đó không đổi alert đang chạy.</p>
        </div>
        {selected && selectedArmed && selectedIsCurrent ? (
          <button type="button" onClick={() => disarm(selectedArmed.id)} className="ui-pressable rounded-[3px] border border-[#522931] px-2.5 py-1.5 text-[9px] font-medium text-[#f6a0ad]">Tắt alert</button>
        ) : selected ? (
          <button type="button" onClick={armSelected} disabled={!evaluation} className="ui-pressable rounded-[3px] bg-[#fcd535] px-2.5 py-1.5 text-[9px] font-semibold text-[#181a20] disabled:cursor-not-allowed disabled:opacity-50">
            {selectedArmed ? "Cập nhật alert" : "Bật alert"}
          </button>
        ) : null}
      </div>

      {selected && !evaluation && (
        <p role="status" className="mt-2 text-[9px] leading-4 text-[#fcd535]">Cần đúng nến primary đã đóng tại cutoff hiện tại trước khi arm. Không dùng giá live để tạo baseline.</p>
      )}
      {selectedArmed && !selectedIsCurrent && (
        <p role="status" className="mt-2 rounded-[3px] border border-[#5b4819] bg-[#3d3215] px-2 py-1.5 text-[9px] leading-4 text-[#fcd535]">Alert đang chạy bằng snapshot script đã arm trước đó. Chọn “Cập nhật alert” để thay bằng bản hiện tại.</p>
      )}
      {selectedArmed && selectedIsCurrent && (
        <p role="status" className="mt-2 text-[9px] leading-4 text-[#0ecb81]">Đang bật · chỉ phát khi script chuyển từ không-ready/unknown sang MATCH trên một nến đóng mới.</p>
      )}

      {contextAlerts.length > 0 && (
        <div className="mt-3 border-t border-[#2b3139] pt-2">
          <p className="text-[8px] uppercase tracking-wide text-[#5e6673]">Đang arm cho {snapshot.symbol} · {snapshot.primaryTimeframe}</p>
          <ul className="mt-2 space-y-1.5">
            {contextAlerts.map((alert) => (
              <li key={alert.id} className="flex items-center justify-between gap-2 rounded-[3px] border border-[#2b3139] px-2 py-1.5">
                <span className="min-w-0 text-[9px] text-[#b7bdc6]">
                  <strong className="block truncate font-medium text-[#eaecef]">{alert.script.name}</strong>
                  <span className="font-mono text-[8px] text-[#5e6673]">script {hashShort(alert.scriptHash)} · armed {alert.armedAtCutoff}</span>
                </span>
                <button type="button" onClick={() => disarm(alert.id)} aria-label={`Tắt alert ${alert.script.name}`} className="ui-pressable shrink-0 px-2 py-1 text-[8px] text-[#f6a0ad]">Tắt</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
