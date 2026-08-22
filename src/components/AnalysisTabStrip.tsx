import type { KeyboardEvent, ReactNode } from "react";
import type { CompactAnalysisTabId } from "./analysis-tab-model";

interface Props {
  activeTab: CompactAnalysisTabId;
  onTabChange: (tab: CompactAnalysisTabId) => void;
}

const tabs: ReadonlyArray<{ id: CompactAnalysisTabId; label: string }> = [
  { id: "trend", label: "Xu hướng" },
  { id: "price", label: "Mức giá" },
  { id: "flow", label: "Dòng tiền" },
  { id: "scenario", label: "Kịch bản" },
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
    <nav className="border-b border-[#2b3139] bg-[#181a20] px-3" aria-label="Góc nhìn nhanh">
      <div className="grid h-11 grid-cols-4 gap-1" role="tablist">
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
              className={`ui-pressable relative min-w-0 px-0.5 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535] sm:text-xs ${isActive ? "text-[#eaecef]" : "text-[#848e9c] hover:text-[#eaecef]"}`}
            >
              {tab.label}
              {isActive && <span aria-hidden="true" className="ui-tab-indicator absolute inset-x-0 bottom-0 h-0.5 bg-[#fcd535] shadow-[0_0_10px_rgba(252,213,53,0.25)]" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
