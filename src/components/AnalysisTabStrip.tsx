import type { KeyboardEvent, ReactNode } from "react";
import type { CompactAnalysisTabId } from "./analysis-tab-model";

interface Props {
  activeTab: CompactAnalysisTabId;
  onTabChange: (tab: CompactAnalysisTabId) => void;
}

const tabs: ReadonlyArray<{ id: CompactAnalysisTabId; label: string; shortLabel: string }> = [
  { id: "trend", label: "Xu hướng", shortLabel: "Hướng" },
  { id: "price", label: "Mức giá", shortLabel: "Mốc" },
  { id: "flow", label: "Dòng tiền", shortLabel: "Lực" },
  { id: "scenario", label: "Kịch bản", shortLabel: "Lệnh" },
];

export default function AnalysisTabStrip({ activeTab, onTabChange }: Props): ReactNode {
  const moveSelection = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let targetIndex: number | null = null;
    if (event.key === "ArrowRight") targetIndex = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") targetIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") targetIndex = 0;
    if (event.key === "End") targetIndex = tabs.length - 1;
    if (targetIndex === null) return;

    event.preventDefault();
    const nextTab = tabs[targetIndex];
    onTabChange(nextTab.id);
    requestAnimationFrame(() => document.getElementById(`analysis-tab-${nextTab.id}`)?.focus());
  };

  return (
    <nav className="border-b border-[#2b3139] bg-[#181a20] px-3 py-2.5" aria-label="Góc nhìn nhanh">
      <div className="grid grid-cols-4 gap-1 rounded-[7px] border border-[#2b3139] bg-[#111318] p-1" role="tablist">
        {tabs.map((tab, index) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`analysis-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls="quick-analysis-panel"
              tabIndex={isActive ? 0 : -1}
              onClick={() => onTabChange(tab.id)}
              onKeyDown={(event) => moveSelection(event, index)}
              className={`ui-pressable relative min-h-10 min-w-0 rounded-[5px] px-1.5 text-center focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] ${isActive ? "bg-[#2b3139] text-[#eaecef]" : "text-[#848e9c] hover:bg-[#181a20] hover:text-[#eaecef]"}`}
            >
              <span className="block truncate text-[10px] font-semibold sm:text-[11px]">{tab.label}</span>
              <span className={`mt-0.5 block text-[8px] ${isActive ? "text-[#fcd535]" : "text-[#5e6673]"}`} aria-hidden="true">{tab.shortLabel}</span>
              {isActive && <span className="ui-tab-indicator absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[#fcd535]" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
