import { lazy, Suspense, useState, type ReactNode } from "react";
import type { FuturesDemoTabProps } from "@/components/FuturesDemoTab";
import type { SettingsTabProps } from "@/components/SettingsTab";
import type { MarketTabProps, ScannerTabProps } from "@/features/dashboardTabs";
import type { MarketNewsTabProps } from "@/features/market-news/MarketNewsTab";
import type { IchimokuAnalysisSnapshot } from "@/spidertrend-ichimoku/types";

const SETTINGS_CHUNK_RELOAD_KEY = "ptkt-settings-chunk-reload-v1";

export function isDynamicImportChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return [
    "failed to fetch dynamically imported module",
    "importing a module script failed",
    "error loading dynamically imported module",
    "failed to load module script",
    "chunkloaderror",
    "loading chunk",
  ].some((needle) => message.toLowerCase().includes(needle));
}

async function loadSettingsTab() {
  try {
    const module = await import("@/components/SettingsTab");
    try {
      sessionStorage.removeItem(SETTINGS_CHUNK_RELOAD_KEY);
    } catch {
      // Storage is best-effort only.
    }
    return module;
  } catch (error) {
    if (typeof window !== "undefined" && isDynamicImportChunkError(error)) {
      let shouldReload = false;
      try {
        if (sessionStorage.getItem(SETTINGS_CHUNK_RELOAD_KEY) !== "1") {
          sessionStorage.setItem(SETTINGS_CHUNK_RELOAD_KEY, "1");
          shouldReload = true;
        }
      } catch {
        // Avoid a reload loop when sessionStorage is unavailable.
      }
      if (shouldReload) {
        window.location.reload();
        return new Promise<never>(() => undefined);
      }
    }
    throw error;
  }
}

const IchimokuAnalysisPanel = lazy(() => import("@/components/IchimokuAnalysisPanel"));
const FuturesDemoTab = lazy(() => import("@/components/FuturesDemoTab"));
const SettingsTab = lazy(loadSettingsTab);
const MarketNewsTab = lazy(() => import("@/features/market-news/MarketNewsTab"));
const MarketTab = lazy(() => import("@/features/dashboardTabs").then((module) => ({ default: module.MarketTab })));
const ScannerTab = lazy(() => import("@/features/dashboardTabs").then((module) => ({ default: module.ScannerTab })));
const ScannerStrategySelector = lazy(() => import("@/features/scanner/ScannerStrategySelector"));

export type DashboardToolTabId = "market" | "news" | "scanner" | "futures" | "settings";

export interface DashboardMarketToolProps extends Omit<MarketTabProps, "children"> {
  ichimokuSnapshot: IchimokuAnalysisSnapshot | null;
}

interface DashboardToolContentProps {
  activeTab: DashboardToolTabId;
  market: DashboardMarketToolProps;
  scanner: ScannerTabProps;
  news: MarketNewsTabProps;
  futures: FuturesDemoTabProps;
  settings: SettingsTabProps;
}

export function ToolPanelFallback() {
  return <div role="status" className="flex min-h-48 items-center justify-center px-4 text-xs text-[#848e9c]">Đang mở công cụ…</div>;
}

function MarketTrendDetails({ snapshot }: { snapshot: IchimokuAnalysisSnapshot | null }) {
  const [hasOpened, setHasOpened] = useState(false);

  return (
    <details
      className="group overflow-hidden rounded-[7px] border border-[#2b3139] bg-[#111318]"
      onToggle={(event) => {
        if (event.currentTarget.open) setHasOpened(true);
      }}
    >
      <summary className="ui-pressable flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3.5 text-left hover:bg-[#181a20]">
        <span className="min-w-0">
          <span className="block text-[11px] font-medium text-[#b7bdc6]">Xu hướng nhiều lớp</span>
          <span className="mt-0.5 block truncate text-[9px] text-[#5e6673]">Phân tích nền · mở khi cần xem sâu</span>
        </span>
        <span aria-hidden="true" className="shrink-0 rounded-[4px] bg-[#1e2329] px-2 py-1 text-[9px] text-[#848e9c] group-open:text-[#fcd535]">Chi tiết</span>
      </summary>
      <div className="border-t border-[#2b3139]">
        {hasOpened ? (
          <Suspense fallback={<ToolPanelFallback />}>
            <IchimokuAnalysisPanel snapshot={snapshot} />
          </Suspense>
        ) : null}
      </div>
    </details>
  );
}

function renderTool(
  activeTab: DashboardToolTabId,
  market: DashboardMarketToolProps,
  scanner: ScannerTabProps,
  news: MarketNewsTabProps,
  futures: FuturesDemoTabProps,
  settings: SettingsTabProps,
): ReactNode {
  switch (activeTab) {
    case "market": {
      const { ichimokuSnapshot, ...marketProps } = market;
      return (
        <MarketTab {...marketProps}>
          <MarketTrendDetails snapshot={ichimokuSnapshot} />
        </MarketTab>
      );
    }
    case "scanner":
      return (
        <>
          <ScannerStrategySelector />
          <ScannerTab {...scanner} />
        </>
      );
    case "news":
      return <MarketNewsTab {...news} />;
    case "futures":
      return <FuturesDemoTab {...futures} />;
    case "settings":
      return <SettingsTab {...settings} />;
  }
}

export default function DashboardToolContent({
  activeTab,
  market,
  scanner,
  news,
  futures,
  settings,
}: DashboardToolContentProps) {
  return (
    <Suspense fallback={<ToolPanelFallback />}>
      {renderTool(activeTab, market, scanner, news, futures, settings)}
    </Suspense>
  );
}
