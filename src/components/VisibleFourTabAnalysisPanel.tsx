import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps } from "react";
import type FourTabAnalysisPanelComponent from "./FourTabAnalysisPanel";
import { useLiveMarketSnapshot } from "@/features/market/live-market-store";

type Props = ComponentProps<typeof FourTabAnalysisPanelComponent>;

const FourTabAnalysisPanel = lazy(() => import("./FourTabAnalysisPanel"));

function canObserveVisibility(): boolean {
  return typeof window !== "undefined" && typeof IntersectionObserver !== "undefined";
}

function LiveLoadedFourTabAnalysisPanel(props: Props) {
  const live = useLiveMarketSnapshot(props.snapshot?.symbol ?? "");
  const currentPrice = live.ticker?.lastPrice ?? props.currentPrice;
  return <FourTabAnalysisPanel {...props} currentPrice={currentPrice} />;
}

/**
 * Keep the desktop-only chart analysis surface out of the mobile startup path.
 * The same wrapper also works for the dedicated Plan screen: once the surface
 * is near the viewport it loads and then stays mounted for the session.
 */
export default function VisibleFourTabAnalysisPanel(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(() => !canObserveVisibility());

  useEffect(() => {
    if (shouldLoad || !canObserveVisibility()) return undefined;
    const host = hostRef.current;
    if (!host) {
      setShouldLoad(true);
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setShouldLoad(true);
      observer.disconnect();
    }, { rootMargin: "200px 0px" });
    observer.observe(host);
    return () => observer.disconnect();
  }, [shouldLoad]);

  return (
    <div ref={hostRef} className="min-h-px">
      {shouldLoad ? (
        <Suspense fallback={<div role="status" className="flex min-h-48 items-center justify-center px-4 text-xs text-[#848e9c]">Đang mở phân tích…</div>}>
          <LiveLoadedFourTabAnalysisPanel {...props} />
        </Suspense>
      ) : null}
    </div>
  );
}
