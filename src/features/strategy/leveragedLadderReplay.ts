import {
  cancelDemoOrder,
  closeDemoPosition,
  createDemoFuturesAccount,
  demoAccountMetrics,
  placeDemoOrder,
  processDemoMarketTick,
  type DemoFuturesAccount,
  type DemoMarginMode,
  type DemoOrderSide,
  type DemoTrade,
} from "@/features/futures-demo/demoFuturesEngine";
import {
  isActionableRoute,
  type FourTabAnalysisSnapshot,
  type LevelCluster,
} from "@/integration/four-tab-snapshot-v2";
import type { StrategyReplayBar } from "./strategyTester";

export interface LeveragedLadderPlan {
  id: string;
  signalCutoff: number;
  direction: DemoOrderSide;
  checkpoint: { low: number; high: number };
  invalidationPrice: number;
  targetPrices: readonly number[];
}

export interface LeveragedLadderReplayConfig {
  symbol: string;
  initialEquity: number;
  marginMode: DemoMarginMode;
  leverage: number;
  totalMarginFraction: number;
  layerFractions: readonly number[];
  targetFractions: readonly number[];
  maxBarsInPlan?: number;
}

export interface LeveragedReplayTrade {
  planId: string;
  trade: DemoTrade;
}

export interface LeveragedLadderReplayResult {
  account: DemoFuturesAccount;
  initialEquity: number;
  endingEquity: number;
  maxDrawdown: number;
  trades: readonly LeveragedReplayTrade[];
  armedPlans: number;
  completedPlans: number;
  skippedPlansWhileActive: number;
  skippedPlansWithoutNextBar: number;
  liquidationCount: number;
}

interface ActivePlan {
  plan: LeveragedLadderPlan;
  armedBarIndex: number;
  orderIds: Set<string>;
}

const FRACTION_EPSILON = 1e-9;

function finitePositive(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be a positive finite number`);
}

function finiteFraction(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0 || value > 1) throw new Error(`${label} must be in (0, 1]`);
}

function validateFractions(values: readonly number[], label: string): void {
  if (values.length === 0) throw new Error(`${label} must contain at least one fraction`);
  values.forEach((value, index) => finiteFraction(value, `${label}[${index}]`));
  const total = values.reduce((sum, value) => sum + value, 0);
  if (Math.abs(total - 1) > FRACTION_EPSILON) throw new Error(`${label} must sum to 1`);
}

function validateBars(bars: readonly StrategyReplayBar[]): void {
  let previousClose = -1;
  for (const bar of bars) {
    if (!Number.isSafeInteger(bar.openTime) || !Number.isSafeInteger(bar.closeTime) || bar.openTime < 0 || bar.closeTime <= bar.openTime) {
      throw new Error("Leveraged replay bars require valid increasing integer timestamps");
    }
    if (previousClose >= 0 && bar.openTime <= previousClose) {
      throw new Error("Leveraged replay next bar must open after the previous bar closes");
    }
    for (const [label, value] of Object.entries({ open: bar.open, high: bar.high, low: bar.low, close: bar.close })) {
      finitePositive(value, `bar.${label}`);
    }
    if (bar.high < Math.max(bar.open, bar.close, bar.low) || bar.low > Math.min(bar.open, bar.close, bar.high)) {
      throw new Error("Leveraged replay bar OHLC values are inconsistent");
    }
    previousClose = bar.closeTime;
  }
}

function validateConfig(config: LeveragedLadderReplayConfig): void {
  if (!config.symbol.trim()) throw new Error("Leveraged replay symbol is required");
  finitePositive(config.initialEquity, "initialEquity");
  if (!Number.isInteger(config.leverage) || config.leverage < 1 || config.leverage > 125) {
    throw new Error("Leveraged replay leverage must be an integer from 1 to 125");
  }
  finiteFraction(config.totalMarginFraction, "totalMarginFraction");
  if (config.totalMarginFraction >= 1) {
    throw new Error("totalMarginFraction must leave a fee/liquidation buffer below 1");
  }
  validateFractions(config.layerFractions, "layerFractions");
  validateFractions(config.targetFractions, "targetFractions");
  if (config.maxBarsInPlan !== undefined && (!Number.isSafeInteger(config.maxBarsInPlan) || config.maxBarsInPlan < 1)) {
    throw new Error("maxBarsInPlan must be a positive safe integer");
  }
}

function validatePlan(plan: LeveragedLadderPlan): void {
  if (!plan.id.trim()) throw new Error("Leveraged ladder plan id is required");
  if (!Number.isSafeInteger(plan.signalCutoff) || plan.signalCutoff <= 0) {
    throw new Error("Leveraged ladder plan signalCutoff must be a positive safe integer");
  }
  finitePositive(plan.checkpoint.low, "checkpoint.low");
  finitePositive(plan.checkpoint.high, "checkpoint.high");
  if (plan.checkpoint.low > plan.checkpoint.high) throw new Error("Leveraged ladder checkpoint is inverted");
  finitePositive(plan.invalidationPrice, "invalidationPrice");
  if (plan.targetPrices.length === 0) throw new Error("Leveraged ladder plan requires at least one target");
  plan.targetPrices.forEach((price, index) => finitePositive(price, `targetPrices[${index}]`));

  const validGeometry = plan.direction === "LONG"
    ? plan.invalidationPrice < plan.checkpoint.low && plan.targetPrices.every((price) => price > plan.checkpoint.high)
    : plan.invalidationPrice > plan.checkpoint.high && plan.targetPrices.every((price) => price < plan.checkpoint.low);
  if (!validGeometry) throw new Error("Leveraged ladder plan route geometry is invalid");
}

function edgePrice(cluster: LevelCluster, direction: DemoOrderSide, role: "INVALIDATION" | "TARGET"): number {
  if (role === "INVALIDATION") return direction === "LONG" ? cluster.zone.low : cluster.zone.high;
  return direction === "LONG" ? cluster.zone.low : cluster.zone.high;
}

/**
 * Converts an already-selected Four-Tab route into ladder geometry.
 *
 * This helper does not decide whether the snapshot is a new entry signal.
 * Callers must preserve their existing closed-candle/Strategy Script gating and
 * use this only after a signal is known to be actionable.
 */
export function leveragedLadderPlanFromFourTabSnapshot(
  snapshot: FourTabAnalysisSnapshot,
  id = `four-tab-ladder:${snapshot.snapshotId}`,
): LeveragedLadderPlan | undefined {
  const direction = snapshot.decisionScenario.direction;
  const checkpoint = snapshot.priceMap.checkpoint;
  const targetX = snapshot.priceMap.targetX;
  const invalidation = snapshot.priceMap.invalidation;
  if (
    direction === "NEUTRAL"
    || !checkpoint
    || !targetX
    || !invalidation
    || !isActionableRoute(direction, checkpoint, targetX, invalidation)
  ) return undefined;

  const targetClusters = [
    snapshot.priceMap.targetX,
    snapshot.priceMap.targetY,
    snapshot.priceMap.targetZ,
  ].filter((cluster): cluster is LevelCluster => Boolean(cluster));

  return {
    id,
    signalCutoff: snapshot.asOfCloseTime,
    direction: direction === "BULLISH" ? "LONG" : "SHORT",
    checkpoint: { ...checkpoint.zone },
    invalidationPrice: edgePrice(invalidation, direction === "BULLISH" ? "LONG" : "SHORT", "INVALIDATION"),
    targetPrices: targetClusters.map((cluster) => edgePrice(cluster, direction === "BULLISH" ? "LONG" : "SHORT", "TARGET")),
  };
}

function layerPrices(plan: LeveragedLadderPlan, count: number): number[] {
  if (count === 1) return [(plan.checkpoint.low + plan.checkpoint.high) / 2];
  const span = plan.checkpoint.high - plan.checkpoint.low;
  return Array.from({ length: count }, (_, index) => {
    const fraction = index / (count - 1);
    return plan.direction === "LONG"
      ? plan.checkpoint.high - span * fraction
      : plan.checkpoint.low + span * fraction;
  });
}

function effectiveTargetFractions(
  targetCount: number,
  configured: readonly number[],
): number[] {
  const count = Math.min(targetCount, configured.length);
  if (count <= 0) throw new Error("Leveraged ladder has no usable targets");
  const selected = configured.slice(0, count);
  const total = selected.reduce((sum, value) => sum + value, 0);
  return selected.map((value) => value / total);
}

function tickTimes(bar: StrategyReplayBar): { adverse: number; favorable: number } {
  const room = bar.closeTime - bar.openTime;
  if (room >= 3) return { adverse: bar.openTime + 1, favorable: bar.openTime + 2 };
  return { adverse: bar.openTime, favorable: bar.openTime };
}

function adverseFirstPath(bar: StrategyReplayBar, direction: DemoOrderSide): readonly { time: number; price: number }[] {
  const times = tickTimes(bar);
  return direction === "LONG"
    ? [
      { time: bar.openTime, price: bar.open },
      { time: times.adverse, price: bar.low },
      { time: times.favorable, price: bar.high },
      { time: bar.closeTime, price: bar.close },
    ]
    : [
      { time: bar.openTime, price: bar.open },
      { time: times.adverse, price: bar.high },
      { time: times.favorable, price: bar.low },
      { time: bar.closeTime, price: bar.close },
    ];
}

function planPositionId(orderId: string): string {
  return `position-${orderId}`;
}

function accountWithInitialEquity(initialEquity: number): DemoFuturesAccount {
  return { ...createDemoFuturesAccount(), availableBalance: initialEquity };
}

export function runLeveragedLadderReplay(
  config: LeveragedLadderReplayConfig,
  bars: readonly StrategyReplayBar[],
  plans: readonly LeveragedLadderPlan[],
): LeveragedLadderReplayResult {
  validateConfig(config);
  validateBars(bars);
  plans.forEach(validatePlan);

  const barIndexByCutoff = new Map<number, number>();
  bars.forEach((bar, index) => barIndexByCutoff.set(bar.closeTime, index));
  const planByCutoff = new Map<number, LeveragedLadderPlan>();
  let skippedPlansWithoutNextBar = 0;
  for (const plan of plans) {
    const signalIndex = barIndexByCutoff.get(plan.signalCutoff);
    if (signalIndex === undefined) throw new Error(`Leveraged ladder plan cutoff ${plan.signalCutoff} has no matching closed replay bar`);
    if (planByCutoff.has(plan.signalCutoff)) throw new Error(`Duplicate leveraged ladder plan cutoff ${plan.signalCutoff}`);
    if (signalIndex + 1 >= bars.length) {
      skippedPlansWithoutNextBar += 1;
      continue;
    }
    planByCutoff.set(plan.signalCutoff, plan);
  }

  let account = accountWithInitialEquity(config.initialEquity);
  let active: ActivePlan | undefined;
  let peakEquity = config.initialEquity;
  let maxDrawdown = 0;
  let armedPlans = 0;
  let completedPlans = 0;
  let skippedPlansWhileActive = 0;
  const trades: LeveragedReplayTrade[] = [];
  const planIdByPositionId = new Map<string, string>();

  const observe = () => {
    const equity = demoAccountMetrics(account).equity;
    peakEquity = Math.max(peakEquity, equity);
    if (peakEquity > 0) maxDrawdown = Math.max(maxDrawdown, (peakEquity - Math.max(0, equity)) / peakEquity);
  };

  const acceptAccount = (next: DemoFuturesAccount) => {
    const priorTradeIds = new Set(account.trades.map((trade) => trade.id));
    const added = next.trades.filter((trade) => !priorTradeIds.has(trade.id)).slice().reverse();
    for (const trade of added) {
      trades.push({
        planId: planIdByPositionId.get(trade.positionId) ?? "UNATTRIBUTED",
        trade,
      });
    }
    account = next;
    observe();
  };

  const cancelActiveOrders = () => {
    if (!active) return;
    for (const orderId of active.orderIds) {
      if (account.openOrders.some((order) => order.id === orderId)) {
        acceptAccount(cancelDemoOrder(account, orderId));
      }
    }
  };

  const closeActivePositions = (price: number, now: number) => {
    if (!active) return;
    const positionIds = [...active.orderIds].map(planPositionId);
    for (const positionId of positionIds) {
      if (account.positions.some((position) => position.id === positionId)) {
        acceptAccount(closeDemoPosition(account, positionId, price, "MANUAL", now));
      }
    }
  };

  const activeHasFilled = (): boolean => {
    if (!active) return false;
    return [...active.orderIds].some((orderId) => {
      const positionId = planPositionId(orderId);
      return account.positions.some((position) => position.id === positionId)
        || trades.some((entry) => entry.trade.positionId === positionId);
    });
  };

  const activeHasOpenPosition = (): boolean => {
    if (!active) return false;
    return [...active.orderIds].some((orderId) => (
      account.positions.some((position) => position.id === planPositionId(orderId))
    ));
  };

  const finishIfSettled = () => {
    if (!active || !activeHasFilled() || activeHasOpenPosition()) return;
    cancelActiveOrders();
    active = undefined;
    completedPlans += 1;
  };

  const arm = (plan: LeveragedLadderPlan, barIndex: number, bar: StrategyReplayBar) => {
    const equity = demoAccountMetrics(account).equity;
    const totalMargin = equity * config.totalMarginFraction;
    const prices = layerPrices(plan, config.layerFractions.length);
    const targetFractions = effectiveTargetFractions(plan.targetPrices.length, config.targetFractions);
    const usableTargets = plan.targetPrices.slice(0, targetFractions.length);
    const orderIds = new Set<string>();

    for (let layerIndex = 0; layerIndex < prices.length; layerIndex += 1) {
      for (let targetIndex = 0; targetIndex < usableTargets.length; targetIndex += 1) {
        const margin = totalMargin * config.layerFractions[layerIndex]! * targetFractions[targetIndex]!;
        const placed = placeDemoOrder(account, {
          symbol: config.symbol,
          side: plan.direction,
          type: "LIMIT",
          marginMode: config.marginMode,
          leverage: config.leverage,
          margin,
          markPrice: bar.open,
          orderPrice: prices[layerIndex]!,
          timeInForce: "GTC",
          takeProfit: usableTargets[targetIndex]!,
          stopLoss: plan.invalidationPrice,
          now: bar.openTime,
        });
        acceptAccount(placed.account);
        orderIds.add(placed.orderId);
        planIdByPositionId.set(planPositionId(placed.orderId), plan.id);
      }
    }

    active = { plan, armedBarIndex: barIndex, orderIds };
    armedPlans += 1;
  };

  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index]!;

    if (active && config.maxBarsInPlan !== undefined && index - active.armedBarIndex >= config.maxBarsInPlan) {
      closeActivePositions(bar.open, bar.openTime);
      cancelActiveOrders();
      active = undefined;
      completedPlans += 1;
    }

    if (index > 0) {
      const plan = planByCutoff.get(bars[index - 1]!.closeTime);
      if (plan) {
        if (active) skippedPlansWhileActive += 1;
        else arm(plan, index, bar);
      }
    }

    const direction = active?.plan.direction ?? "LONG";
    for (const tick of adverseFirstPath(bar, direction)) {
      acceptAccount(processDemoMarketTick(account, config.symbol, tick.price, tick.time));
      finishIfSettled();
    }
  }

  if (active && bars.length > 0) {
    const last = bars[bars.length - 1]!;
    closeActivePositions(last.close, last.closeTime);
    cancelActiveOrders();
    active = undefined;
    completedPlans += 1;
  }

  observe();
  return {
    account,
    initialEquity: config.initialEquity,
    endingEquity: demoAccountMetrics(account).equity,
    maxDrawdown,
    trades,
    armedPlans,
    completedPlans,
    skippedPlansWhileActive,
    skippedPlansWithoutNextBar,
    liquidationCount: trades.filter((entry) => entry.trade.reason === "LIQUIDATION").length,
  };
}
