import { lazy, Suspense, useEffect, useId, useState } from "react";
import { BarChart3, Bot, CircleDollarSign, Gauge, LineChart, ListTree, MoreHorizontal, Newspaper, Radar, Settings2, type LucideIcon } from "lucide-react";

const StrategyTesterWorkspace = lazy(() => import("@/features/strategy/StrategyTesterWorkspace"));

export type AppDestination = "chart" | "plan" | "sidekick" | "futures" | "market" | "news" | "scanner" | "strategy" | "settings";

interface NavigationItem {
  id: AppDestination;
  label: string;
  icon: LucideIcon;
}

const navigationItems: readonly NavigationItem[] = [
  { id: "chart", label: "Biểu đồ", icon: BarChart3 },
  { id: "plan", label: "Kế hoạch", icon: ListTree },
  { id: "sidekick", label: "Sidekick", icon: Bot },
  { id: "futures", label: "Futures", icon: CircleDollarSign },
  { id: "market", label: "Thị trường", icon: Gauge },
  { id: "news", label: "Tin tức", icon: Newspaper },
  { id: "scanner", label: "Bộ quét", icon: Radar },
  { id: "strategy", label: "Backtest", icon: LineChart },
  { id: "settings", label: "Cài đặt", icon: Settings2 },
];

const mobilePrimaryItems = navigationItems.filter((item) => (
  item.id === "chart" || item.id === "plan" || item.id === "sidekick" || item.id === "futures"
));
const mobileMoreItems = navigationItems.filter((item) => (
  item.id === "market" || item.id === "news" || item.id === "scanner" || item.id === "strategy" || item.id === "settings"
));

interface AppBottomNavigationProps {
  activeDestination: AppDestination;
  onNavigate: (destination: AppDestination) => void;
}

function MobileNavigationButton({
  item,
  active,
  onClick,
}: {
  item: NavigationItem;
  active: boolean;
  onClick: () => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      aria-current={active ? "location" : undefined}
      onClick={onClick}
      className={`ui-pressable relative z-10 flex min-w-0 flex-col items-center justify-center gap-1 rounded-[8px] px-0.5 text-[9px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535] ${active ? "text-[#fcd535]" : "text-[#848e9c] hover:text-[#eaecef]"}`}
    >
      <span className={`flex h-5 items-center justify-center transition-[transform,color] duration-300 ${active ? "ui-bottom-nav-icon-active -translate-y-0.5 scale-110" : ""}`}>
        <Icon className="h-4 w-4" strokeWidth={active ? 2.4 : 1.8} aria-hidden="true" />
      </span>
      <span className="max-w-full truncate">{item.label}</span>
      <span aria-hidden="true" className={`absolute bottom-1 h-0.5 rounded-full bg-[#fcd535] transition-[width,opacity] duration-300 ${active ? "w-4 opacity-100" : "w-0 opacity-0"}`} />
    </button>
  );
}

export default function AppBottomNavigation({ activeDestination, onNavigate }: AppBottomNavigationProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [strategyOpen, setStrategyOpen] = useState(false);
  const moreMenuId = useId();
  const effectiveDestination = strategyOpen ? "strategy" : activeDestination;
  const activeIndex = Math.max(0, navigationItems.findIndex((item) => item.id === effectiveDestination));
  const mobilePrimaryIndex = Math.max(0, mobilePrimaryItems.findIndex((item) => item.id === effectiveDestination));
  const isMoreActive = mobileMoreItems.some((item) => item.id === effectiveDestination);

  useEffect(() => {
    if (!moreOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [moreOpen]);

  useEffect(() => {
    if (!strategyOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStrategyOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [strategyOpen]);

  const navigate = (destination: AppDestination) => {
    setMoreOpen(false);
    if (destination === "strategy") {
      setStrategyOpen(true);
      return;
    }
    setStrategyOpen(false);
    onNavigate(destination);
  };

  return (
    <>
      <nav
        className="ui-bottom-nav-enter fixed inset-x-0 bottom-0 z-50 mx-auto w-full border-t border-[#2b3139] bg-[#181a20]/95 px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_36px_rgba(0,0,0,0.38)] backdrop-blur-xl md:static md:mx-4 md:my-3 md:w-auto md:rounded-[8px] md:border md:px-1.5 md:pb-0 md:shadow-none"
        aria-label="Điều hướng chính ứng dụng"
      >
        <div className="relative grid h-[4.25rem] grid-cols-5 md:hidden">
          <span
            aria-hidden="true"
            style={{
              transform: `translateX(${mobilePrimaryIndex * 100}%)`,
              transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
            }}
            className={`pointer-events-none absolute inset-y-1.5 left-0 w-1/5 px-0.5 transition-[transform,opacity] duration-300 ${isMoreActive ? "opacity-0" : "opacity-100"}`}
          >
            <span className="block h-full rounded-[8px] border border-[#4b421f] bg-[linear-gradient(180deg,rgba(61,50,21,0.9),rgba(43,49,57,0.75))] shadow-[0_8px_18px_rgba(0,0,0,0.24)]" />
          </span>
          {mobilePrimaryItems.map((item) => <MobileNavigationButton key={item.id} item={item} active={item.id === effectiveDestination} onClick={() => navigate(item.id)} />)}
          <button
            type="button"
            aria-label="Mở thêm công cụ"
            aria-expanded={moreOpen}
            aria-controls={moreMenuId}
            aria-current={isMoreActive ? "location" : undefined}
            onClick={() => setMoreOpen((open) => !open)}
            className={`ui-pressable relative z-10 flex min-w-0 flex-col items-center justify-center gap-1 rounded-[8px] px-0.5 text-[9px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535] ${isMoreActive || moreOpen ? "text-[#fcd535]" : "text-[#848e9c] hover:text-[#eaecef]"}`}
          >
            <span className={`flex h-5 items-center justify-center transition-[transform,color] duration-300 ${moreOpen ? "rotate-90" : ""}`}>
              <MoreHorizontal className="h-5 w-5" strokeWidth={isMoreActive ? 2.4 : 1.8} aria-hidden="true" />
            </span>
            <span>Thêm</span>
            <span aria-hidden="true" className={`absolute bottom-1 h-0.5 rounded-full bg-[#fcd535] transition-[width,opacity] duration-300 ${isMoreActive ? "w-4 opacity-100" : "w-0 opacity-0"}`} />
          </button>
        </div>

        <div className="relative hidden h-12 grid-cols-9 md:grid">
          <span
            data-testid="bottom-navigation-indicator"
            aria-hidden="true"
            style={{
              transform: `translateX(${activeIndex * 100}%)`,
              transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
            }}
            className="pointer-events-none absolute inset-y-1.5 left-0 w-[11.111111%] px-1.5 transition-transform duration-300"
          >
            <span className="block h-full rounded-[8px] border border-[#4b421f] bg-[linear-gradient(180deg,rgba(61,50,21,0.9),rgba(43,49,57,0.75))] shadow-[0_8px_18px_rgba(0,0,0,0.24)]" />
          </span>
          {navigationItems.map((item) => {
            const active = item.id === effectiveDestination;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "location" : undefined}
                onClick={() => navigate(item.id)}
                className={`ui-pressable relative z-10 flex min-w-0 flex-row items-center justify-center gap-1.5 rounded-[8px] px-2 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535] ${active ? "text-[#fcd535]" : "text-[#848e9c] hover:text-[#eaecef]"}`}
              >
                <span className={`flex h-4 items-center justify-center transition-[transform,color] duration-300 ${active ? "ui-bottom-nav-icon-active -translate-y-0.5 scale-110" : ""}`}>
                  <Icon className="h-4 w-4" strokeWidth={active ? 2.4 : 1.8} aria-hidden="true" />
                </span>
                <span className="max-w-full truncate">{item.label}</span>
                <span aria-hidden="true" className={`absolute bottom-0.5 h-0.5 rounded-full bg-[#fcd535] transition-[width,opacity] duration-300 ${active ? "w-4 opacity-100" : "w-0 opacity-0"}`} />
              </button>
            );
          })}
        </div>

        {moreOpen && (
          <div id={moreMenuId} className="ui-dialog-surface fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom)+0.75rem)] z-[60] overflow-hidden rounded-xl border border-[#3d4652] bg-[#1e2329] p-2 shadow-2xl md:hidden" role="menu" aria-label="Công cụ khác">
            <p className="px-3 pb-2 pt-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#5e6673]">Công cụ</p>
            {mobileMoreItems.map((item) => {
              const Icon = item.icon;
              const active = item.id === effectiveDestination;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => navigate(item.id)}
                  className={`ui-pressable flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] ${active ? "bg-[#3d3215] text-[#fcd535]" : "text-[#b7bdc6] hover:bg-[#2b3139] hover:text-[#eaecef]"}`}
                >
                  <span className={`flex h-8 w-8 items-center justify-center rounded-md border ${active ? "border-[#fcd535]/35 bg-[#fcd535]/10" : "border-[#2b3139] bg-[#181a20]"}`}><Icon className="h-4 w-4" aria-hidden="true" /></span>
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {strategyOpen && (
        <Suspense fallback={<div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0b0e11]/95 text-xs text-[#848e9c]">Đang mở Strategy Tester…</div>}>
          <StrategyTesterWorkspace onClose={() => setStrategyOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
