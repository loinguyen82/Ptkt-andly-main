import type { CSSProperties } from "react";
import type { IchimokuAnalysisSnapshot } from "@/spidertrend-ichimoku/types";
import { buildAnalysisPanelViewModel } from "@/spidertrend-ichimoku/ui/analysis-view-model";

export default function IchimokuAnalysisPanel({ snapshot }: { snapshot: IchimokuAnalysisSnapshot | null }) {
  if (!snapshot) {
    return <section className="ui-panel-enter px-4 py-6 text-center text-xs text-muted-foreground">Chưa đủ nến đã đóng để đọc xu hướng.</section>;
  }

  const model = buildAnalysisPanelViewModel(snapshot);
  return (
    <section key={`${snapshot.symbol}:${snapshot.timeframe}:${snapshot.candleCloseTime}`} className="engine-update-frame space-y-3 px-3 py-4 sm:px-4" aria-label="Phân tích xu hướng nhiều lớp" data-engine-cutoff={snapshot.candleCloseTime}>
      <div className="ui-stagger-item rounded-lg bg-secondary/30 p-3" style={{ "--motion-index": 0 } as CSSProperties}>
        <h2 className="text-xs font-semibold text-trading-gold">{model.header.title}</h2>
        <p className="mt-1 text-[11px] text-muted-foreground">{model.header.status}</p>
        <p className="text-[11px] text-muted-foreground">{model.header.latestClose}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div><span className="text-[10px] text-muted-foreground">TÌNH TRẠNG</span><p className="text-xs font-bold text-white">{model.hero.actionState}</p></div>
          <div><span className="text-[10px] text-muted-foreground">HƯỚNG GIÁ</span><p className="text-xs font-bold text-white">{snapshot.bias === "BULLISH" ? "Nghiêng tăng" : snapshot.bias === "BEARISH" ? "Nghiêng giảm" : "Chưa rõ hướng"}</p></div>
          <div><span className="text-[10px] text-muted-foreground">ĐỘ RÕ</span><p className="text-xs font-bold text-trading-gold">{model.hero.clarity}</p></div>
        </div>
      </div>

      <div className="ui-stagger-item rounded-lg bg-secondary/30 p-3 text-xs" style={{ "--motion-index": 1 } as CSSProperties}>
        <h3 className="mb-2 font-semibold text-white">{model.hero.headline}</h3>
        <p className="text-muted-foreground">{model.hero.summary}</p>
        <p className="mt-2 text-white">{model.hero.advice}</p>
      </div>

      {model.reaction && (
        <div className="ui-alert-enter rounded-lg border border-trading-gold/30 bg-trading-gold/5 p-3 text-xs">
          <h3 className="font-semibold text-trading-gold">{model.reaction.title}</h3>
          <p className="text-muted-foreground">{model.reaction.detail}</p>
          <p className="mt-1 text-white">{model.reaction.component} · {model.reaction.price}</p>
        </div>
      )}

      <div className="ui-stagger-item rounded-lg bg-secondary/30 p-3 text-xs" style={{ "--motion-index": 2 } as CSSProperties}>
        <h3 className="mb-2 font-semibold text-white">Các vùng giá phía trước</h3>
        {model.targets.length ? model.targets.map((target) => (
          <div key={target.id} className="border-b border-slate-700/60 py-2 last:border-0">
            <p className="font-semibold text-white">{target.title}: {target.zone}</p>
            <p className="text-muted-foreground">Cách giá hiện tại {target.percent} · khoảng {target.distanceAtr}</p>
            <p className="text-[11px] text-muted-foreground">{target.interpretation}</p>
          </div>
        )) : <p className="text-muted-foreground">Chưa có vùng phía trước đủ rõ.</p>}
      </div>

      {model.invalidations.length > 0 && (
        <div className="ui-stagger-item rounded-lg bg-secondary/30 p-3 text-xs" style={{ "--motion-index": 3 } as CSSProperties}>
          <h3 className="mb-2 font-semibold text-white">Khi nào nên thận trọng hoặc bỏ kế hoạch</h3>
          {model.invalidations.map((item) => <p key={`${item.type}-${item.price}`} className="text-muted-foreground"><strong className="text-white">{item.title}:</strong> {item.price} · {item.label}</p>)}
        </div>
      )}

      {model.warnings.map((warning) => <p key={warning} className="ui-alert-enter rounded bg-amber-400/10 p-2 text-xs text-amber-200">{warning}</p>)}
    </section>
  );
}
