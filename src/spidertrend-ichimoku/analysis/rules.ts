import type {
  Bias,
  Candle,
  DisplacedSeries,
  Evidence,
  IchimokuFeatures,
  IchimokuParams,
  IchimokuSeries,
  ReactionEvent,
  RuleResult,
} from "../types.js";
import { crossedDown, crossedUp } from "../ichimoku/coordinates.js";
import { makeId } from "../utils/id.js";

function evidence(args: {
  label: string;
  detail: string;
  direction: Bias;
  score: number;
  timeframe: Candle["timeframe"];
  redundancyGroup?: string;
  price?: number;
}): Evidence {
  return {
    id: makeId("evidence", args.label),
    label: args.label,
    detail: args.detail,
    family: "ICHIMOKU",
    direction: args.direction,
    score: args.score,
    redundancyGroup: args.redundancyGroup,
    timeframe: args.timeframe,
    price: args.price,
  };
}

function rule(args: {
  id: string;
  direction: Bias;
  strength: number;
  timeframe: Candle["timeframe"];
  candleIndex: number;
  state?: RuleResult["state"];
  evidence: Evidence[];
  contradictions?: Evidence[];
  linked?: string[];
}): RuleResult {
  return {
    ruleId: args.id,
    state: args.state ?? "ACTIVE",
    direction: args.direction,
    strength: args.strength,
    confidenceContribution: Math.round(args.strength / 10),
    timeframe: args.timeframe,
    validFromCandle: args.candleIndex,
    evidence: args.evidence,
    contradictions: args.contradictions ?? [],
    linkedChartObjects: args.linked ?? [],
    provisional: false,
  };
}

function seriesSet(candles: Candle[], ichimoku: IchimokuSeries, params: IchimokuParams) {
  const close: DisplacedSeries = {
    id: "PRICE",
    raw: candles.map(c => c.close),
    plotOffset: 0,
    firstValidRawIndex: 0,
  };
  const tenkan: DisplacedSeries = {
    id: "TENKAN",
    raw: ichimoku.tenkanRaw,
    plotOffset: 0,
    firstValidRawIndex: params.tenkanLength - 1,
  };
  const kijun: DisplacedSeries = {
    id: "KIJUN",
    raw: ichimoku.kijunRaw,
    plotOffset: 0,
    firstValidRawIndex: params.kijunLength - 1,
  };
  const spanA: DisplacedSeries = {
    id: "SENKOU_A",
    raw: ichimoku.senkouARaw,
    plotOffset: params.displacement,
    firstValidRawIndex: params.kijunLength - 1,
  };
  const spanB: DisplacedSeries = {
    id: "SENKOU_B",
    raw: ichimoku.senkouBRaw,
    plotOffset: params.displacement,
    firstValidRawIndex: params.senkouBLength - 1,
  };
  const chikou: DisplacedSeries = {
    id: "CHIKOU",
    raw: ichimoku.chikouSource,
    plotOffset: -params.displacement,
    firstValidRawIndex: 0,
  };
  return { close, tenkan, kijun, spanA, spanB, chikou };
}

export function evaluateIchimokuRules(
  candles: Candle[],
  ichimoku: IchimokuSeries,
  params: IchimokuParams,
  features: IchimokuFeatures,
  reactions: ReactionEvent[],
): RuleResult[] {
  const index = candles.length - 1;
  if (index < 0) return [];
  const candle = candles[index]!;
  const series = seriesSet(candles, ichimoku, params);
  const results: RuleResult[] = [];

  const tkUp = crossedUp(series.tenkan, series.kijun, index);
  const tkDown = crossedDown(series.tenkan, series.kijun, index);
  if (tkUp) {
    const locationBonus = features.pricePosition === "ABOVE_KUMO" ? 15 : features.pricePosition === "INSIDE_KUMO" ? 0 : -10;
    results.push(rule({
      id: "TK_CROSS_UP",
      direction: "BULLISH",
      strength: Math.max(35, 70 + locationBonus),
      timeframe: candle.timeframe,
      candleIndex: index,
      state: "TRIGGERED",
      evidence: [evidence({
        label: "Tenkan cắt lên Kijun",
        detail: `Giao cắt bullish xảy ra ${features.pricePosition === "ABOVE_KUMO" ? "phía trên" : features.pricePosition === "INSIDE_KUMO" ? "bên trong" : "phía dưới"} Kumo.`,
        direction: "BULLISH",
        score: 12,
        timeframe: candle.timeframe,
        redundancyGroup: "short-momentum",
      })],
      linked: ["TENKAN", "KIJUN"],
    }));
  }
  if (tkDown) {
    const locationBonus = features.pricePosition === "BELOW_KUMO" ? 15 : features.pricePosition === "INSIDE_KUMO" ? 0 : -10;
    results.push(rule({
      id: "TK_CROSS_DOWN",
      direction: "BEARISH",
      strength: Math.max(35, 70 + locationBonus),
      timeframe: candle.timeframe,
      candleIndex: index,
      state: "TRIGGERED",
      evidence: [evidence({
        label: "Tenkan cắt xuống Kijun",
        detail: `Giao cắt bearish xảy ra ${features.pricePosition === "BELOW_KUMO" ? "phía dưới" : features.pricePosition === "INSIDE_KUMO" ? "bên trong" : "phía trên"} Kumo.`,
        direction: "BEARISH",
        score: 12,
        timeframe: candle.timeframe,
        redundancyGroup: "short-momentum",
      })],
      linked: ["TENKAN", "KIJUN"],
    }));
  }

  if (features.tenkanVsKijun === "ABOVE") {
    results.push(rule({
      id: "TENKAN_ABOVE_KIJUN",
      direction: "BULLISH",
      strength: 58,
      timeframe: candle.timeframe,
      candleIndex: index,
      evidence: [evidence({
        label: "Tenkan nằm trên Kijun",
        detail: "Động lượng ngắn hạn đang nằm trên mức cân bằng trung hạn.",
        direction: "BULLISH",
        score: 7,
        timeframe: candle.timeframe,
        redundancyGroup: "short-momentum",
      })],
      linked: ["TENKAN", "KIJUN"],
    }));
  }
  if (features.tenkanVsKijun === "BELOW") {
    results.push(rule({
      id: "TENKAN_BELOW_KIJUN",
      direction: "BEARISH",
      strength: 58,
      timeframe: candle.timeframe,
      candleIndex: index,
      evidence: [evidence({
        label: "Tenkan nằm dưới Kijun",
        detail: "Động lượng ngắn hạn đang yếu hơn mức cân bằng trung hạn.",
        direction: "BEARISH",
        score: 7,
        timeframe: candle.timeframe,
        redundancyGroup: "short-momentum",
      })],
      linked: ["TENKAN", "KIJUN"],
    }));
  }

  const cloudDistance = Math.abs(features.distanceToCloudAtr);
  const atCloudEdge =
    (features.pricePosition === "ABOVE_KUMO" || features.pricePosition === "BELOW_KUMO") &&
    cloudDistance <= 0.05;

  if (atCloudEdge) {
    results.push(rule({
      id: "PRICE_AT_KUMO_EDGE",
      direction: "NEUTRAL",
      strength: 58,
      timeframe: candle.timeframe,
      candleIndex: index,
      evidence: [evidence({
        label: "Giá đang bám sát mép Kumo",
        detail: `Khoảng cách chỉ ${cloudDistance.toFixed(2)} ATR nên chưa coi là breakout có ý nghĩa.`,
        direction: "NEUTRAL",
        score: 9,
        timeframe: candle.timeframe,
        redundancyGroup: "trend-regime",
        price: candle.close,
      })],
      linked: ["KUMO_UPPER", "KUMO_LOWER"],
    }));
  } else if (features.pricePosition === "ABOVE_KUMO") {
    results.push(rule({
      id: "PRICE_ABOVE_KUMO",
      direction: "BULLISH",
      strength: 72,
      timeframe: candle.timeframe,
      candleIndex: index,
      evidence: [evidence({
        label: "Giá nằm trên Kumo",
        detail: "Giá đang giao dịch phía trên vùng cân bằng và hỗ trợ động hiện tại.",
        direction: "BULLISH",
        score: 14,
        timeframe: candle.timeframe,
        redundancyGroup: "trend-regime",
        price: candle.close,
      })],
      linked: ["KUMO_UPPER", "KUMO_LOWER"],
    }));
  } else if (features.pricePosition === "BELOW_KUMO") {
    results.push(rule({
      id: "PRICE_BELOW_KUMO",
      direction: "BEARISH",
      strength: 72,
      timeframe: candle.timeframe,
      candleIndex: index,
      evidence: [evidence({
        label: "Giá nằm dưới Kumo",
        detail: "Giá đang giao dịch phía dưới vùng cân bằng và kháng cự động hiện tại.",
        direction: "BEARISH",
        score: 14,
        timeframe: candle.timeframe,
        redundancyGroup: "trend-regime",
        price: candle.close,
      })],
      linked: ["KUMO_UPPER", "KUMO_LOWER"],
    }));
  } else if (features.pricePosition === "INSIDE_KUMO") {
    results.push(rule({
      id: "PRICE_INSIDE_KUMO",
      direction: "NEUTRAL",
      strength: 65,
      timeframe: candle.timeframe,
      candleIndex: index,
      evidence: [evidence({
        label: "Giá nằm trong Kumo",
        detail: "Thị trường đang ở vùng chuyển tiếp; tín hiệu hướng có độ tin cậy thấp hơn.",
        direction: "NEUTRAL",
        score: 10,
        timeframe: candle.timeframe,
        redundancyGroup: "trend-regime",
      })],
      linked: ["KUMO_UPPER", "KUMO_LOWER"],
    }));
  }

  if (features.futureCloudPolarity === "BULLISH") {
    results.push(rule({
      id: "FUTURE_KUMO_BULLISH",
      direction: "BULLISH",
      strength: 62 + Math.min(15, Math.max(0, features.cloudExpansionRate * 10)),
      timeframe: candle.timeframe,
      candleIndex: index,
      evidence: [evidence({
        label: "Future Kumo bullish",
        detail: features.cloudExpansionRate > 0 ? "Senkou A nằm trên Senkou B và cloud đang mở rộng." : "Senkou A nằm trên Senkou B.",
        direction: "BULLISH",
        score: 9,
        timeframe: candle.timeframe,
        redundancyGroup: "future-regime",
      })],
      linked: ["SENKOU_A", "SENKOU_B"],
    }));
  }
  if (features.futureCloudPolarity === "BEARISH") {
    results.push(rule({
      id: "FUTURE_KUMO_BEARISH",
      direction: "BEARISH",
      strength: 62 + Math.min(15, Math.max(0, features.cloudExpansionRate * 10)),
      timeframe: candle.timeframe,
      candleIndex: index,
      evidence: [evidence({
        label: "Future Kumo bearish",
        detail: features.cloudExpansionRate > 0 ? "Senkou A nằm dưới Senkou B và cloud đang mở rộng." : "Senkou A nằm dưới Senkou B.",
        direction: "BEARISH",
        score: 9,
        timeframe: candle.timeframe,
        redundancyGroup: "future-regime",
      })],
      linked: ["SENKOU_A", "SENKOU_B"],
    }));
  }

  const chikouAbovePrice = crossedUp(series.chikou, series.close, index);
  const chikouBelowPrice = crossedDown(series.chikou, series.close, index);
  const chikouCoordinate = index - params.displacement;
  const historicalCandle = chikouCoordinate >= 0 ? candles[chikouCoordinate] : undefined;
  const chikouStructurallyAbove = historicalCandle !== undefined && candle.close > historicalCandle.high;
  const chikouStructurallyBelow = historicalCandle !== undefined && candle.close < historicalCandle.low;

  if (chikouAbovePrice || (features.chikouClearanceScore >= 76 && chikouStructurallyAbove)) {
    results.push(rule({
      id: chikouAbovePrice ? "CHIKOU_PRICE_BREAKOUT" : "CHIKOU_CLEAR_PATH",
      direction: "BULLISH",
      strength: Math.round(50 + features.chikouClearanceScore / 2),
      timeframe: candle.timeframe,
      candleIndex: index,
      state: chikouAbovePrice ? "TRIGGERED" : "ACTIVE",
      evidence: [evidence({
        label: "Chikou thông thoáng phía trên",
        detail: `Điểm clearance hiện tại là ${Math.round(features.chikouClearanceScore)}/100.`,
        direction: "BULLISH",
        score: 10,
        timeframe: candle.timeframe,
        redundancyGroup: "chikou-clearance",
      })],
      linked: ["CHIKOU"],
    }));
  }
  if (chikouBelowPrice || (features.chikouClearanceScore <= 24 && chikouStructurallyBelow)) {
    results.push(rule({
      id: chikouBelowPrice ? "CHIKOU_PRICE_BREAKDOWN" : "CHIKOU_OBSTRUCTED",
      direction: "BEARISH",
      strength: Math.round(100 - features.chikouClearanceScore / 2),
      timeframe: candle.timeframe,
      candleIndex: index,
      state: chikouBelowPrice ? "TRIGGERED" : "ACTIVE",
      evidence: [evidence({
        label: "Chikou bị cản hoặc phá xuống",
        detail: `Điểm clearance hiện tại là ${Math.round(features.chikouClearanceScore)}/100.`,
        direction: "BEARISH",
        score: 10,
        timeframe: candle.timeframe,
        redundancyGroup: "chikou-clearance",
      })],
      linked: ["CHIKOU"],
    }));
  }

  if (
    !chikouAbovePrice &&
    !chikouBelowPrice &&
    features.chikouClearanceScore <= 35 &&
    !chikouStructurallyBelow
  ) {
    results.push(rule({
      id: "CHIKOU_OBSTRUCTED_NEUTRAL",
      direction: "NEUTRAL",
      strength: Math.round(60 - features.chikouClearanceScore / 2),
      timeframe: candle.timeframe,
      candleIndex: index,
      state: "ACTIVE",
      evidence: [evidence({
        label: "Chikou đang gặp vùng cản phía sau",
        detail: `Clearance ${Math.round(features.chikouClearanceScore)}/100 làm giảm độ rõ của cả hai hướng, nhưng không tự động xác nhận giảm.`,
        direction: "NEUTRAL",
        score: 8,
        timeframe: candle.timeframe,
        redundancyGroup: "chikou-clearance",
      })],
      linked: ["CHIKOU"],
    }));
  }

  for (const reaction of reactions) {
    const score = Math.round(reaction.strength / 8);
    results.push(rule({
      id: `${reaction.component}_${reaction.event}`,
      direction: reaction.direction,
      strength: reaction.strength,
      timeframe: reaction.timeframe,
      candleIndex: reaction.candleIndex,
      state: reaction.event === "BREAK" && !reaction.confirmed ? "TRIGGERED" : "ACTIVE",
      evidence: [evidence({
        label: `${reaction.component} ${reaction.event}`,
        detail: reaction.reason,
        direction: reaction.direction,
        score,
        timeframe: reaction.timeframe,
        redundancyGroup: `${reaction.component}-reaction`,
        price: reaction.lineValue,
      })],
      linked: [reaction.component],
    }));
  }

  return results;
}
