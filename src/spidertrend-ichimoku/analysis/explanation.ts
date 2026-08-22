import type {
  AnalysisChange,
  Bias,
  Candle,
  ConfidenceBreakdownItem,
  ConfluenceLevel,
  DecisionBranch,
  DisplayLevel,
  IchimokuAnalysisSnapshot,
  IchimokuFeatures,
  IchimokuSeries,
  InvalidationLevel,
  MarketRegime,
  NaturalLanguageAnalysis,
  PlainReactionExplanation,
  ReactionEvent,
  RuleResult,
  Scenario,
  TargetZone,
  TimeframeContextRow,
} from "../types.js";

function formatPrice(value: number): string {
  return value >= 1000
    ? value.toLocaleString("en-US", { maximumFractionDigits: 2 })
    : value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
}

function formatPercent(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(2)}%`;
}

function actionLabel(state: NaturalLanguageAnalysis["actionState"]): string {
  switch (state) {
    case "WAIT": return "Chưa có tín hiệu rõ, nên chờ";
    case "WATCH": return "Giá đang ở gần vùng quyết định";
    case "SETUP_FORMING": return "Kịch bản đang hình thành";
    case "CONFIRMED": return "Kịch bản đã được nến đóng xác nhận";
    case "WEAKENING": return "Kịch bản hiện tại đang suy yếu";
    case "INVALIDATED": return "Kịch bản trước không còn hiệu lực";
  }
}

function regimeLabel(regime: MarketRegime): string {
  const labels: Record<MarketRegime, string> = {
    STRONG_BULL: "Xu hướng tăng mạnh",
    WEAK_BULL: "Nghiêng tăng nhưng chưa mạnh",
    BULL_PULLBACK: "Đang điều chỉnh trong xu hướng tăng",
    NEUTRAL_RANGE: "Đang đi ngang",
    TRANSITION: "Đang giằng co, chờ xác nhận",
    BEAR_PULLBACK: "Đang hồi trong xu hướng giảm",
    WEAK_BEAR: "Nghiêng giảm nhưng chưa mạnh",
    STRONG_BEAR: "Xu hướng giảm mạnh",
  };
  return labels[regime];
}

function componentLabel(component: ReactionEvent["component"]): string {
  const labels: Record<ReactionEvent["component"], string> = {
    TENKAN: "Tenkan — động lượng ngắn hạn",
    KIJUN: "Kijun — đường cân bằng xu hướng",
    SENKOU_A: "Senkou A — mép mây nhanh",
    SENKOU_B: "Senkou B — mép mây chậm",
    KUMO_UPPER: "mép trên Kumo",
    KUMO_LOWER: "mép dưới Kumo",
    CHIKOU: "Chikou — độ thông thoáng của đường đi",
  };
  return labels[component];
}

function reactionLabel(event: ReactionEvent["event"]): string {
  const labels: Record<ReactionEvent["event"], string> = {
    TOUCH: "chạm",
    BOUNCE: "bật lên",
    REJECTION: "bị từ chối",
    BREAK: "xuyên qua nhưng chưa xác nhận",
    BREAK_CONFIRMED: "phá qua đã được xác nhận",
    RECLAIM: "giành lại",
    LOSS: "đánh mất",
    CLEARANCE: "vượt vùng cản phía sau",
  };
  return labels[event];
}

function plainReaction(event: ReactionEvent | undefined): PlainReactionExplanation | undefined {
  if (!event) return undefined;
  const component = componentLabel(event.component);
  const action = reactionLabel(event.event);
  const directionalImpact = event.direction === "BULLISH"
    ? "Điều này cải thiện lực tăng ngắn hạn."
    : event.direction === "BEARISH"
      ? "Điều này làm lực giảm đáng chú ý hơn."
      : "Sự kiện mới chỉ cho thấy giá đang kiểm tra vùng cân bằng.";
  return {
    component: event.component,
    event: event.event,
    title: `Giá vừa ${action} ${component}`,
    explanation: `${event.reason} ${directionalImpact}`,
    price: event.lineValue,
    chartCoordinate: event.chartCoordinate,
    confirmed: event.confirmed,
  };
}

interface NamedPrice {
  label: string;
  price: number;
  importance: number;
}

function definedNamed(values: Array<NamedPrice | undefined>): NamedPrice[] {
  return values.filter((item): item is NamedPrice => item !== undefined && Number.isFinite(item.price));
}

function mergeNamedLevels(items: NamedPrice[], referencePrice: number): NamedPrice[] {
  const tolerance = Math.max(referencePrice * 0.0002, 1e-9);
  const sorted = [...items].sort((a, b) => a.price - b.price);
  const groups: NamedPrice[][] = [];
  for (const item of sorted) {
    const last = groups[groups.length - 1];
    if (!last) {
      groups.push([item]);
      continue;
    }
    const midpoint = last.reduce((sum, value) => sum + value.price, 0) / last.length;
    if (Math.abs(item.price - midpoint) <= tolerance) last.push(item);
    else groups.push([item]);
  }
  return groups.map(group => {
    if (group.length === 1) return group[0]!;
    const labels = new Set(group.map(item => item.label));
    const hasTenkan = labels.has("Tenkan");
    const hasKijun = labels.has("Kijun");
    const hasKumo = [...labels].some(label => label.includes("Kumo"));
    const label = hasTenkan && hasKijun && hasKumo
      ? "cụm Tenkan–Kijun–Kumo"
      : hasTenkan && hasKijun
        ? "cụm Tenkan–Kijun"
        : [...labels].join(" + ");
    return {
      label,
      price: group.reduce((sum, item) => sum + item.price, 0) / group.length,
      importance: Math.max(...group.map(item => item.importance)),
    };
  });
}

function plainEvidenceLabel(label: string): string {
  const direct: Record<string, string> = {
    "Future Kumo bullish": "Mây phía trước đang nghiêng tăng",
    "Future Kumo bearish": "Mây phía trước đang nghiêng giảm",
    "TENKAN TOUCH": "Giá vừa chạm Tenkan nhưng chưa tạo xác nhận hướng",
    "KIJUN TOUCH": "Giá vừa chạm Kijun nhưng chưa tạo xác nhận hướng",
    "SENKOU_A TOUCH": "Giá vừa chạm Senkou A",
    "SENKOU_B TOUCH": "Giá vừa chạm Senkou B",
    "KUMO_UPPER TOUCH": "Giá vừa chạm mép trên Kumo",
    "KUMO_LOWER TOUCH": "Giá vừa chạm mép dưới Kumo",
    "TENKAN BOUNCE": "Giá bật lên từ Tenkan",
    "KIJUN BOUNCE": "Giá bật lên từ Kijun",
    "TENKAN REJECTION": "Giá bị từ chối tại Tenkan",
    "KIJUN REJECTION": "Giá bị từ chối tại Kijun",
    "TENKAN RECLAIM": "Giá vừa giành lại Tenkan",
    "KIJUN RECLAIM": "Giá vừa giành lại Kijun",
    "TENKAN LOSS": "Giá vừa đánh mất Tenkan",
    "KIJUN LOSS": "Giá vừa đánh mất Kijun",
  };
  if (direct[label]) return direct[label];
  return label
    .replaceAll("BULLISH", "nghiêng tăng")
    .replaceAll("BEARISH", "nghiêng giảm")
    .replaceAll("BREAK_CONFIRMED", "phá qua đã xác nhận")
    .replaceAll("BREAK", "phá qua")
    .replaceAll("TOUCH", "chạm")
    .replaceAll("BOUNCE", "bật lên")
    .replaceAll("REJECTION", "bị từ chối")
    .replaceAll("RECLAIM", "giành lại")
    .replaceAll("LOSS", "đánh mất");
}

function ichimokuLevels(
  price: number,
  index: number,
  ichimoku: IchimokuSeries,
): { above: NamedPrice[]; below: NamedPrice[]; all: NamedPrice[] } {
  const all = mergeNamedLevels(definedNamed([
    ichimoku.tenkanRaw[index] === undefined ? undefined : { label: "Tenkan", price: ichimoku.tenkanRaw[index]!, importance: 1 },
    ichimoku.kijunRaw[index] === undefined ? undefined : { label: "Kijun", price: ichimoku.kijunRaw[index]!, importance: 3 },
    ichimoku.currentCloudUpper[index] === undefined ? undefined : { label: "mép trên Kumo", price: ichimoku.currentCloudUpper[index]!, importance: 4 },
    ichimoku.currentCloudLower[index] === undefined ? undefined : { label: "mép dưới Kumo", price: ichimoku.currentCloudLower[index]!, importance: 4 },
  ]), price);
  return {
    all,
    above: all.filter(level => level.price > price).sort((a, b) => a.price - b.price),
    below: all.filter(level => level.price < price).sort((a, b) => b.price - a.price),
  };
}

function nearestExternal(
  levels: ConfluenceLevel[],
  price: number,
  direction: "ABOVE" | "BELOW",
  limit = 3,
): NamedPrice[] {
  return levels
    .filter(level => level.source !== "ICHIMOKU")
    .map(level => ({
      label: level.label,
      price: (level.priceMin + level.priceMax) / 2,
      importance: Math.max(1, Math.round(level.strength / 20)),
    }))
    .filter(level => direction === "ABOVE" ? level.price > price : level.price < price)
    .sort((a, b) => direction === "ABOVE" ? a.price - b.price : b.price - a.price)
    .filter((level, index, arr) => index === 0 || Math.abs(level.price - arr[index - 1]!.price) / price > 0.0002)
    .slice(0, limit);
}

function chooseConfirmation(
  candidates: NamedPrice[],
  fallbackPrice: number,
  direction: "BULLISH" | "BEARISH",
): NamedPrice {
  if (!candidates.length) {
    return {
      label: direction === "BULLISH" ? "đỉnh gần nhất" : "đáy gần nhất",
      price: fallbackPrice,
      importance: 1,
    };
  }

  // Ưu tiên Kijun/Kumo trong cụm gần, không chọn một mức xa bất hợp lý.
  const near = candidates.slice(0, 3);
  return [...near].sort((a, b) => b.importance - a.importance)[0]!;
}

function buildBranch(args: {
  direction: "BULLISH" | "BEARISH";
  currentPrice: number;
  ichimokuCandidates: NamedPrice[];
  externalCandidates: NamedPrice[];
  targets: TargetZone[];
  activeBias: Bias;
  confidenceScore: number;
}): DecisionBranch {
  const candidates = [...args.ichimokuCandidates, ...args.externalCandidates]
    .sort((a, b) => args.direction === "BULLISH" ? a.price - b.price : b.price - a.price);
  const confirmation = chooseConfirmation(candidates, args.currentPrice, args.direction);
  const verb = args.direction === "BULLISH" ? "trên" : "dưới";
  const state: DecisionBranch["state"] = args.activeBias === args.direction
    ? args.confidenceScore >= 65 ? "ACTIVE" : "AVAILABLE"
    : args.activeBias === "NEUTRAL" ? "AVAILABLE" : "LOCKED";

  const steps = candidates.slice(0, 3).map((level, index) => {
    const prefix = index === 0 ? "Trước tiên" : index === 1 ? "Tiếp theo" : "Xác nhận mạnh hơn";
    return `${prefix}, nến cần đóng ${verb} ${level.label} ${formatPrice(level.price)}.`;
  });

  const meaningfulTargets = args.targets.filter(target => target.rank !== "CHECKPOINT");
  if (meaningfulTargets[0]) {
    steps.push(`Sau khi xác nhận, vùng mục tiêu gần là ${formatPrice(meaningfulTargets[0].priceMin)}–${formatPrice(meaningfulTargets[0].priceMax)}.`);
  }

  return {
    direction: args.direction,
    title: args.direction === "BULLISH" ? "Điều kiện để giá tăng rõ hơn" : "Điều kiện để giá giảm rõ hơn",
    state,
    triggerPrice: confirmation.price,
    triggerText: `Nến cần đóng ${verb} ${confirmation.label} quanh ${formatPrice(confirmation.price)}.`,
    steps: steps.length ? steps : [`Chờ nến đóng tạo cấu trúc ${args.direction === "BULLISH" ? "cao hơn" : "thấp hơn"} rõ ràng.`],
    targetSummary: meaningfulTargets[0]
      ? `${formatPrice(meaningfulTargets[0].priceMin)}–${formatPrice(meaningfulTargets[0].priceMax)} (${formatPercent(meaningfulTargets[0].distancePercentMid)})`
      : undefined,
  };
}

function describeCurrentPosition(
  candle: Candle,
  features: IchimokuFeatures,
  ichimoku: IchimokuSeries,
): string {
  const index = candleIndex(candle, ichimoku);
  const tenkan = ichimoku.tenkanRaw[index];
  const kijun = ichimoku.kijunRaw[index];
  const upper = ichimoku.currentCloudUpper[index];
  const lower = ichimoku.currentCloudLower[index];

  const parts: string[] = [`Giá hiện tại ${formatPrice(candle.close)}`];
  if (tenkan !== undefined) parts.push(`${candle.close >= tenkan ? "trên" : "dưới"} Tenkan ${formatPrice(tenkan)}`);
  if (kijun !== undefined) parts.push(`${candle.close >= kijun ? "trên" : "dưới"} Kijun ${formatPrice(kijun)}`);
  if (upper !== undefined && lower !== undefined) {
    const nearEdge = Math.abs(features.distanceToCloudAtr) <= 0.05;
    if (nearEdge && features.pricePosition !== "INSIDE_KUMO") parts.push(`đang bám sát mép Kumo ${formatPrice(lower)}–${formatPrice(upper)}`);
    else if (features.pricePosition === "ABOVE_KUMO") parts.push(`nằm trên Kumo ${formatPrice(lower)}–${formatPrice(upper)}`);
    else if (features.pricePosition === "BELOW_KUMO") parts.push(`nằm dưới Kumo ${formatPrice(lower)}–${formatPrice(upper)}`);
    else parts.push(`đang ở trong Kumo ${formatPrice(lower)}–${formatPrice(upper)}`);
  }
  return `${parts.join(", ")}.`;
}

function candleIndex(candle: Candle, ichimoku: IchimokuSeries): number {
  // Mọi series trong snapshot có cùng chiều dài với candles; latest candle nằm ở phần tử cuối.
  return Math.max(0, ichimoku.tenkanRaw.length - 1);
}

function classifyAction(args: {
  bias: Bias;
  regime: MarketRegime;
  confidenceScore: number;
  reaction?: ReactionEvent;
  previous?: IchimokuAnalysisSnapshot;
}): NaturalLanguageAnalysis["actionState"] {
  if (args.previous && args.previous.bias !== "NEUTRAL" && args.bias !== args.previous.bias) return "INVALIDATED";
  if (args.previous && args.previous.bias === args.bias && args.previous.confidenceScore - args.confidenceScore >= 15) return "WEAKENING";
  if (args.bias === "NEUTRAL") return args.reaction ? "WATCH" : "WAIT";
  if (args.confidenceScore >= 70 && ["STRONG_BULL", "STRONG_BEAR", "BULL_PULLBACK", "BEAR_PULLBACK"].includes(args.regime)) return "CONFIRMED";
  if (args.confidenceScore >= 52) return "SETUP_FORMING";
  return "WATCH";
}

function signalClarity(score: number): NaturalLanguageAnalysis["signalClarity"] {
  if (score >= 70) return "HIGH";
  if (score >= 50) return "MEDIUM";
  return "LOW";
}

function pathFromBranch(
  currentPrice: number,
  branch: DecisionBranch,
  candidates: NamedPrice[],
  targets: TargetZone[],
): string[] {
  const steps = [`Giá hiện tại ${formatPrice(currentPrice)}`];
  for (const level of candidates.slice(0, 2)) {
    steps.push(`${level.label} ${formatPrice(level.price)} — ${level === candidates[0] ? "mốc kiểm tra đầu tiên" : "mốc xác nhận tiếp theo"}`);
  }
  for (const target of targets.slice(0, 3)) {
    const name = target.rank === "CHECKPOINT" ? "Checkpoint" : `Target ${target.rank}`;
    steps.push(`${name} ${formatPrice(target.priceMin)}–${formatPrice(target.priceMax)} (${formatPercent(target.distancePercentMid)})`);
  }
  if (steps.length === 1) steps.push(branch.triggerText);
  return steps;
}

function buildLevelMap(args: {
  reaction?: ReactionEvent;
  bullish: DecisionBranch;
  bearish: DecisionBranch;
  targets: TargetZone[];
  invalidations: InvalidationLevel[];
}): DisplayLevel[] {
  const levels: DisplayLevel[] = [];
  if (args.reaction) {
    levels.push({
      role: "REACTION",
      label: componentLabel(args.reaction.component),
      priceMin: args.reaction.lineValue,
      priceMax: args.reaction.lineValue,
      explanation: args.reaction.reason,
      active: true,
    });
  }
  if (args.bullish.triggerPrice !== undefined) {
    levels.push({
      role: "BULLISH_CONFIRMATION",
      label: "Mốc xác nhận tăng",
      priceMin: args.bullish.triggerPrice,
      priceMax: args.bullish.triggerPrice,
      explanation: args.bullish.triggerText,
      active: args.bullish.state === "ACTIVE",
    });
  }
  if (args.bearish.triggerPrice !== undefined) {
    levels.push({
      role: "BEARISH_CONFIRMATION",
      label: "Mốc xác nhận giảm",
      priceMin: args.bearish.triggerPrice,
      priceMax: args.bearish.triggerPrice,
      explanation: args.bearish.triggerText,
      active: args.bearish.state === "ACTIVE",
    });
  }
  for (const target of args.targets) {
    const role = target.rank === "CHECKPOINT" ? "CHECKPOINT" : `TARGET_${target.rank}` as DisplayLevel["role"];
    levels.push({
      role,
      label: target.rank === "CHECKPOINT" ? "Mốc kiểm tra" : `Mục tiêu ${target.rank}`,
      priceMin: target.priceMin,
      priceMax: target.priceMax,
      explanation: `${target.confluences.length} hợp lưu; khả năng tiếp cận ${target.reachabilityScore}/100, khả năng phá ${target.breakScore}/100.`,
      active: target.rank === "X",
    });
  }
  for (const invalidation of args.invalidations) {
    const role = `${invalidation.type}_INVALIDATION` as DisplayLevel["role"];
    levels.push({
      role,
      label: invalidation.type === "SOFT" ? "Mức suy yếu" : invalidation.type === "STRUCTURAL" ? "Vô hiệu cấu trúc" : "Vô hiệu hoàn toàn",
      priceMin: invalidation.price,
      priceMax: invalidation.price,
      explanation: invalidation.label,
      active: false,
    });
  }
  return levels;
}

function buildChangeLog(args: {
  previous?: IchimokuAnalysisSnapshot;
  actionState: NaturalLanguageAnalysis["actionState"];
  bias: Bias;
  regime: MarketRegime;
  confidence: number;
  targets: TargetZone[];
  reaction?: ReactionEvent;
}): AnalysisChange[] {
  const previous = args.previous;
  if (!previous) {
    return [{ field: "NO_CHANGE", current: "Snapshot đầu tiên", reason: "Chưa có nến phân tích trước để so sánh." }];
  }

  const changes: AnalysisChange[] = [];
  const previousAction = previous.explanation.actionState;
  if (previousAction !== args.actionState) {
    changes.push({ field: "ACTION", previous: actionLabel(previousAction), current: actionLabel(args.actionState), reason: "Trạng thái hành động thay đổi sau nến vừa đóng." });
  }
  if (previous.bias !== args.bias) {
    changes.push({ field: "BIAS", previous: previous.bias, current: args.bias, reason: "Cán cân bullish/bearish đã đổi." });
  }
  if (previous.regime !== args.regime) {
    changes.push({ field: "REGIME", previous: regimeLabel(previous.regime), current: regimeLabel(args.regime), reason: "Vị trí giá và cấu trúc Ichimoku đã thay đổi." });
  }
  if (previous.confidenceScore !== args.confidence) {
    changes.push({ field: "CONFIDENCE", previous: `${previous.confidenceScore}/100`, current: `${args.confidence}/100`, reason: "Bằng chứng mới hoặc mâu thuẫn mới xuất hiện." });
  }
  const previousX = previous.targets.find(target => target.rank === "X");
  const currentX = args.targets.find(target => target.rank === "X");
  if (previousX?.representativePrice !== currentX?.representativePrice) {
    changes.push({
      field: "TARGET",
      previous: previousX ? formatPrice(previousX.representativePrice) : "Chưa kích hoạt",
      current: currentX ? formatPrice(currentX.representativePrice) : "Chưa kích hoạt",
      reason: "Target map được dựng lại sau nến đóng.",
    });
  }
  if (args.reaction && !previous.reactions.some(event => event.id === args.reaction!.id)) {
    changes.push({ field: "REACTION", current: `${componentLabel(args.reaction.component)} ${reactionLabel(args.reaction.event)}`, reason: args.reaction.reason });
  }
  if (!changes.length) {
    changes.push({ field: "NO_CHANGE", current: "Không có thay đổi đáng kể", reason: "Nến vừa đóng chưa làm thay đổi cấu trúc chính." });
  }
  return changes;
}

function mtfText(rows: TimeframeContextRow[], bias: Bias): string {
  if (!rows.length) return "Chưa có dữ liệu đa khung. Kết luận hiện chỉ dựa trên timeframe đang xem.";
  const aligned = rows.filter(row => row.relationshipToPrimary === "ALIGNED").map(row => row.timeframe);
  const conflicting = rows.filter(row => row.relationshipToPrimary === "CONFLICTING").map(row => row.timeframe);
  const neutral = rows.filter(row => row.relationshipToPrimary === "NEUTRAL").map(row => row.timeframe);
  const parts: string[] = [];
  if (aligned.length) parts.push(`${aligned.join(", ")} đang đồng thuận với hướng ${bias === "BULLISH" ? "tăng" : bias === "BEARISH" ? "giảm" : "hiện tại"}`);
  if (conflicting.length) parts.push(`${conflicting.join(", ")} đang xung đột nên mục tiêu xa cần thận trọng`);
  if (neutral.length) parts.push(`${neutral.join(", ")} đang trung tính và chưa xác nhận thêm cho hướng hiện tại`);
  return `${parts.join(". ")}.`;
}

function targetNarrative(target: TargetZone): string {
  const role = target.rank === "CHECKPOINT" ? "Mốc kiểm tra" : `Target ${target.rank}`;
  const confluences = target.confluences.slice(0, 4).map(level => level.label).join(", ");
  return `${role} tại ${formatPrice(target.priceMin)}–${formatPrice(target.priceMax)} (${formatPercent(target.distancePercentMid)}). ${confluences ? `Hợp lưu: ${confluences}.` : "Chưa có nhiều hợp lưu ngoài Ichimoku."} Khả năng tiếp cận ${target.reachabilityScore}/100; khả năng phá ${target.breakScore}/100.`;
}

export function explainAnalysis(args: {
  candle: Candle;
  bias: Bias;
  regime: MarketRegime;
  confidenceScore: number;
  confidenceBreakdown: ConfidenceBreakdownItem[];
  features: IchimokuFeatures;
  ichimoku: IchimokuSeries;
  confluences: ConfluenceLevel[];
  reactions: ReactionEvent[];
  rules: RuleResult[];
  targets: TargetZone[];
  invalidations: InvalidationLevel[];
  primary: Scenario;
  timeframeContext: TimeframeContextRow[];
  previousSnapshot?: IchimokuAnalysisSnapshot;
}): NaturalLanguageAnalysis {
  const index = args.ichimoku.tenkanRaw.length - 1;
  const strongestReaction = [...args.reactions]
    .filter(event => event.confirmed)
    .sort((a, b) => b.strength - a.strength)[0];
  const actionState = classifyAction({
    bias: args.bias,
    regime: args.regime,
    confidenceScore: args.confidenceScore,
    reaction: strongestReaction,
    previous: args.previousSnapshot,
  });

  const levels = ichimokuLevels(args.candle.close, index, args.ichimoku);
  const externalAbove = nearestExternal(args.confluences, args.candle.close, "ABOVE");
  const externalBelow = nearestExternal(args.confluences, args.candle.close, "BELOW");

  const bullishTargets = args.bias === "BULLISH" ? args.targets : [];
  const bearishTargets = args.bias === "BEARISH" ? args.targets : [];

  const bullishConfirmation = buildBranch({
    direction: "BULLISH",
    currentPrice: args.candle.close,
    ichimokuCandidates: levels.above,
    externalCandidates: externalAbove,
    targets: bullishTargets,
    activeBias: args.bias,
    confidenceScore: args.confidenceScore,
  });
  const bearishConfirmation = buildBranch({
    direction: "BEARISH",
    currentPrice: args.candle.close,
    ichimokuCandidates: levels.below,
    externalCandidates: externalBelow,
    targets: bearishTargets,
    activeBias: args.bias,
    confidenceScore: args.confidenceScore,
  });

  const bullishPath = pathFromBranch(args.candle.close, bullishConfirmation, [...levels.above, ...externalAbove], bullishTargets);
  const bearishPath = pathFromBranch(args.candle.close, bearishConfirmation, [...levels.below, ...externalBelow], bearishTargets);

  const headline = actionState === "WAIT" || actionState === "WATCH"
    ? `${actionLabel(actionState)} — ${regimeLabel(args.regime)}`
    : `${actionLabel(actionState)} — ${args.bias === "BULLISH" ? "nghiêng tăng" : args.bias === "BEARISH" ? "nghiêng giảm" : "chưa rõ hướng"}`;

  const currentPosition = describeCurrentPosition(args.candle, args.features, args.ichimoku);
  const summary = args.bias === "NEUTRAL"
    ? `${currentPosition} Bên mua và bên bán chưa tạo được nến đóng đủ mạnh để xác nhận hướng.`
    : args.bias === "BULLISH"
      ? `${currentPosition} Cấu trúc hiện ưu tiên đường tăng, nhưng phải tiếp tục giữ các mốc xác nhận để duy trì kịch bản.`
      : `${currentPosition} Cấu trúc hiện ưu tiên đường giảm, nhưng cần tiếp tục giữ dưới các mốc cân bằng để duy trì kịch bản.`;

  const clarity = signalClarity(args.confidenceScore);
  const confidenceExplanation = clarity === "LOW"
    ? `Độ rõ thấp vì giá đang gần vùng quyết định hoặc các nhóm bằng chứng còn xung đột. ${args.confidenceScore}/100 là điểm tin cậy, chưa phải xác suất.`
    : clarity === "MEDIUM"
      ? `Kịch bản đã có một số bằng chứng đồng thuận nhưng vẫn còn trở ngại. ${args.confidenceScore}/100 là điểm tin cậy, chưa phải xác suất.`
      : `Nhiều nhóm bằng chứng đang đồng thuận. ${args.confidenceScore}/100 là điểm tin cậy; chỉ được gọi là xác suất sau backtest calibration.`;

  const reasons = args.rules
    .filter(rule =>
      rule.state !== "INVALIDATED" &&
      rule.state !== "UNDEFINED" &&
      (args.bias === "NEUTRAL" ? rule.direction === "NEUTRAL" : rule.direction === args.bias),
    )
    .sort((a, b) => b.strength - a.strength)
    .flatMap(rule => rule.evidence.map(evidence => plainEvidenceLabel(evidence.label)))
    .filter((value, index, array) => array.indexOf(value) === index)
    .slice(0, 5);

  if (!reasons.length) reasons.push("Chưa có cụm tín hiệu Ichimoku nào đủ mạnh để xác nhận hướng.");

  const warnings = args.rules
    .filter(rule =>
      rule.state !== "INVALIDATED" &&
      rule.state !== "UNDEFINED" &&
      args.bias !== "NEUTRAL" &&
      rule.direction !== "NEUTRAL" &&
      rule.direction !== args.bias,
    )
    .sort((a, b) => b.strength - a.strength)
    .flatMap(rule => rule.evidence.map(evidence => plainEvidenceLabel(evidence.label)))
    .filter((value, index, array) => array.indexOf(value) === index)
    .slice(0, 4);

  if (args.bias === "NEUTRAL") warnings.unshift("Không kích hoạt Target X cho đến khi một nhánh tăng hoặc giảm được nến đóng xác nhận.");
  if (args.targets.some(target => target.rank === "CHECKPOINT")) warnings.push("Mốc rất gần chỉ được coi là checkpoint, không phải mục tiêu giao dịch chính.");

  const nextCandleWatch = args.bias === "NEUTRAL"
    ? `Đóng trên ${formatPrice(bullishConfirmation.triggerPrice ?? args.candle.close)} sẽ cải thiện kịch bản tăng; đóng dưới ${formatPrice(bearishConfirmation.triggerPrice ?? args.candle.close)} sẽ cải thiện kịch bản giảm. Nếu đóng giữa hai mức, tiếp tục chờ.`
    : args.bias === "BULLISH"
      ? `Nến tiếp theo cần giữ trên ${formatPrice(bullishConfirmation.triggerPrice ?? args.candle.close)}. Mất ${formatPrice(bearishConfirmation.triggerPrice ?? args.candle.close)} sẽ làm kịch bản tăng suy yếu.`
      : `Nến tiếp theo cần giữ dưới ${formatPrice(bearishConfirmation.triggerPrice ?? args.candle.close)}. Vượt ${formatPrice(bullishConfirmation.triggerPrice ?? args.candle.close)} sẽ làm kịch bản giảm suy yếu.`;

  const levelMap = buildLevelMap({
    reaction: strongestReaction,
    bullish: bullishConfirmation,
    bearish: bearishConfirmation,
    targets: args.targets,
    invalidations: args.invalidations,
  });

  const changeLog = buildChangeLog({
    previous: args.previousSnapshot,
    actionState,
    bias: args.bias,
    regime: args.regime,
    confidence: args.confidenceScore,
    targets: args.targets,
    reaction: strongestReaction,
  });

  const targetNarratives = args.targets.map(targetNarrative);
  const invalidationNarrative = args.bias === "NEUTRAL"
    ? "Chưa có thesis rõ nên không hiển thị các mức vô hiệu hóa. Thay vào đó, engine hiển thị mốc xác nhận tăng và xác nhận giảm."
    : args.invalidations.map(level => `${level.type === "SOFT" ? "Suy yếu" : level.type === "STRUCTURAL" ? "Tổn hại cấu trúc" : "Vô hiệu hoàn toàn"}: ${level.label} tại ${formatPrice(level.price)}.`).join(" ");

  const mtfNarrative = mtfText(args.timeframeContext, args.bias);
  const pathNarrative = args.bias === "BULLISH"
    ? bullishPath.join(" → ")
    : args.bias === "BEARISH"
      ? bearishPath.join(" → ")
      : `Nhánh tăng: ${bullishPath.join(" → ")} | Nhánh giảm: ${bearishPath.join(" → ")}`;

  return {
    actionState,
    signalClarity: clarity,
    headline,
    summary,
    actionAdvice: actionLabel(actionState),
    currentPosition,
    currentReaction: plainReaction(strongestReaction),
    bullishConfirmation,
    bearishConfirmation,
    bullishPath,
    bearishPath,
    nextCandleWatch,
    reasons,
    warnings,
    levelMap,
    confidenceExplanation,
    confidenceBreakdown: args.confidenceBreakdown,
    changeLog,
    pathNarrative,
    targetNarratives,
    invalidationNarrative,
    mtfNarrative,
    changeNarrative: changeLog.map(change => change.reason).join(" "),
  };
}
