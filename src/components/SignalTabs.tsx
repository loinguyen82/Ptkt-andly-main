import type { KeyboardEvent } from "react";

export type SignalTabId = "market" | "scanner" | "settings";

interface SignalTabsProps {
  activeTab: SignalTabId;
  onTabChange: (tab: SignalTabId) => void;
}

const tabs: ReadonlyArray<{ id: SignalTabId; label: string }> = [
  { id: "market", label: "Thị trường" },
  { id: "scanner", label: "Bộ quét" },
  { id: "settings", label: "Cài đặt" },
];

export default function SignalTabs({ activeTab, onTabChange }: SignalTabsProps) {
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
    requestAnimationFrame(() => document.getElementById(`signal-tab-${nextTab.id}`)?.focus());
  };

  return (
    <nav className="border-b border-[#2b3139] bg-[#181a20] px-3" aria-label="Công cụ thị trường">
      <div className="flex h-11 items-center gap-6" role="tablist">
        {tabs.map((tab, index) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`signal-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls="signal-panel"
              tabIndex={isActive ? 0 : -1}
              onClick={() => onTabChange(tab.id)}
              onKeyDown={(event) => moveSelection(event, index)}
              className={`ui-pressable relative h-full flex-none px-0.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535] ${isActive ? "text-[#eaecef]" : "text-[#848e9c] hover:text-[#eaecef]"}`}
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
