import type {
  Bias,
  InvalidationLevel,
  MarketRegime,
  PathSegment,
  RuleResult,
  Scenario,
  TargetZone,
  Timeframe,
} from "../types.js";
import { makeId } from "../utils/id.js";

function opposite(direction: Bias): Bias {
  if (direction === "BULLISH") return "BEARISH";
  if (direction === "BEARISH") return "BULLISH";
  return "NEUTRAL";
}

function ruleIds(rules: RuleResult[], direction: Bias): string[] {
  return rules
    .filter(rule =>
      rule.direction === direction &&
      (rule.state === "TRIGGERED" || rule.state === "ACTIVE"),
    )
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 5)
    .map(rule => rule.ruleId);
}

export function generateScenarios(args: {
  symbol: string;
  timeframe: Timeframe;
  bias: Bias;
  regime: MarketRegime;
  rules: RuleResult[];
  path: PathSegment[];
  targets: TargetZone[];
  invalidations: InvalidationLevel[];
  confidenceScore: number;
}): { primary: Scenario; alternative: Scenario; failure: Scenario } {
  const primaryDirection = args.bias === "NEUTRAL" ? "SIDEWAYS" : args.bias;
  const adverse = opposite(args.bias);
  const targetX = args.targets.find(target => target.rank === "X") ?? args.targets[0];
  const targetY = args.targets.find(target => target.rank === "Y");
  const structural = args.invalidations.find(level => level.type === "STRUCTURAL");
  const full = args.invalidations.find(level => level.type === "FULL");

  const primaryNarrative = args.bias === "NEUTRAL"
    ? "Giá có xu hướng tiếp tục dao động trong vùng cân bằng cho tới khi thoát Kumo hoặc xuất hiện xác nhận hướng mới."
    : `${args.regime} ưu tiên kịch bản ${args.bias === "BULLISH" ? "tăng" : "giảm"}${targetX ? ` hướng tới vùng ${targetX.priceMin.toFixed(2)}–${targetX.priceMax.toFixed(2)}` : " theo hướng hiện tại"}.`;

  const primary: Scenario = {
    id: makeId("scenario", args.symbol, args.timeframe, "primary"),
    type: "PRIMARY",
    direction: primaryDirection,
    narrative: primaryNarrative,
    triggerConditions: ruleIds(args.rules, args.bias),
    continuationConditions: targetY
      ? [`Đóng vượt Target X và giữ được phía bên kia để kích hoạt Target Y.`]
      : ["Duy trì các điều kiện Ichimoku đang hỗ trợ thesis."],
    invalidationConditions: structural ? [structural.label] : [],
    path: args.path,
    targets: args.targets,
    confidenceScore: args.confidenceScore,
  };

  const alternative: Scenario = {
    id: makeId("scenario", args.symbol, args.timeframe, "alternative"),
    type: "ALTERNATIVE",
    direction: "SIDEWAYS",
    narrative: structural
      ? `Nếu động lượng không tiếp diễn nhưng chưa mất mức cấu trúc ${structural.price.toFixed(2)}, giá có thể quay về cân bằng và tích lũy.`
      : "Nếu trigger không tiếp diễn, giá có thể chuyển sang trạng thái tích lũy trong Kumo.",
    triggerConditions: ["Target gần nhất bị từ chối hoặc Tenkan/Kijun co hẹp."],
    continuationConditions: ["Giá giữ được vùng cân bằng chính."],
    invalidationConditions: full ? [full.label] : [],
    path: [],
    targets: [],
    confidenceScore: Math.max(10, Math.round((100 - args.confidenceScore) * 0.65)),
  };

  const failure: Scenario = {
    id: makeId("scenario", args.symbol, args.timeframe, "failure"),
    type: "FAILURE",
    direction: adverse === "NEUTRAL" ? "SIDEWAYS" : adverse,
    narrative: full
      ? `Kịch bản chính thất bại nếu ${full.label.toLowerCase()} quanh ${full.price.toFixed(2)}.`
      : "Kịch bản chính thất bại khi cấu trúc Ichimoku đảo ngược hoàn toàn.",
    triggerConditions: full ? [full.label] : ["Giá phá vùng vô hiệu hóa hoàn toàn."],
    continuationConditions: ruleIds(args.rules, adverse),
    invalidationConditions: [],
    path: [],
    targets: [],
    confidenceScore: Math.max(5, Math.round((100 - args.confidenceScore) * 0.35)),
  };

  return { primary, alternative, failure };
}
