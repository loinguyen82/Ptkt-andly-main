import type { SidekickSnapshotBundle, SnapshotRepository } from "./types";
import type { EntryProjectionCandidate } from "./types";
import { validateFourTabSnapshot } from "../integration/four-tab-snapshot-v2";
import { normalizeSidekickReactionLevels } from "./reaction-levels";

export interface KeyValueNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

const marketKey = (bundle: SidekickSnapshotBundle) => `${bundle.snapshot.symbol}:${bundle.snapshot.primaryTimeframe}`;

export class InMemorySnapshotRepository implements SnapshotRepository {
  private readonly bundles = new Map<string, string>();
  private readonly current = new Map<string, { snapshotId: string; asOfCloseTime: number }>();

  constructor(private readonly maximumBundles = 256) {
    if (!Number.isInteger(maximumBundles) || maximumBundles < 1) throw new Error("Invalid Sidekick snapshot retention limit");
  }

  publish(bundle: SidekickSnapshotBundle): void {
    const serialized = serializeBundle(bundle);
    const detached = deserializeBundle(serialized, bundle.snapshot.snapshotId);
    if (!detached) throw new Error("Invalid Sidekick snapshot bundle");
    const previousRaw = this.bundles.get(bundle.snapshot.snapshotId);
    const previous = previousRaw ? deserializeBundle(previousRaw, bundle.snapshot.snapshotId) : null;
    this.bundles.delete(bundle.snapshot.snapshotId);
    this.bundles.set(detached.snapshot.snapshotId, serialized);
    const key = marketKey(detached);
    const previousKey = previous ? marketKey(previous) : undefined;
    if (previousKey && previousKey !== key && this.current.get(previousKey)?.snapshotId === detached.snapshot.snapshotId) {
      this.restoreCurrent(previousKey);
    }
    const current = this.current.get(key);
    if (!current || detached.snapshot.asOfCloseTime >= current.asOfCloseTime) {
      this.current.set(key, { snapshotId: detached.snapshot.snapshotId, asOfCloseTime: detached.snapshot.asOfCloseTime });
    }
    while (this.bundles.size > this.maximumBundles) {
      const oldest = [...this.bundles.entries()].map(([snapshotId, raw]) => ({ snapshotId, bundle: deserializeBundle(raw, snapshotId) }))
        .filter((item): item is { snapshotId: string; bundle: SidekickSnapshotBundle } => item.bundle !== null)
        .sort((left, right) => left.bundle.snapshot.asOfCloseTime - right.bundle.snapshot.asOfCloseTime)[0]?.snapshotId;
      if (oldest === undefined) break;
      const evicted = deserializeBundle(this.bundles.get(oldest)!, oldest);
      this.bundles.delete(oldest);
      if (evicted && this.current.get(marketKey(evicted))?.snapshotId === oldest) this.restoreCurrent(marketKey(evicted));
    }
  }

  private restoreCurrent(key: string): void {
    const newest = [...this.bundles.entries()].map(([snapshotId, raw]) => deserializeBundle(raw, snapshotId))
      .filter((bundle): bundle is SidekickSnapshotBundle => bundle !== null && marketKey(bundle) === key)
      .sort((left, right) => right.snapshot.asOfCloseTime - left.snapshot.asOfCloseTime)[0];
    if (newest) this.current.set(key, { snapshotId: newest.snapshot.snapshotId, asOfCloseTime: newest.snapshot.asOfCloseTime });
    else this.current.delete(key);
  }

  async getBundle(snapshotId: string): Promise<SidekickSnapshotBundle | null> {
    const raw = this.bundles.get(snapshotId);
    return raw ? deserializeBundle(raw, snapshotId) : null;
  }

  async isCurrent(snapshotId: string, candidateId: string, stateVersion: number): Promise<boolean> {
    const raw = this.bundles.get(snapshotId);
    const bundle = raw ? deserializeBundle(raw, snapshotId) : null;
    if (!bundle || this.current.get(marketKey(bundle))?.snapshotId !== snapshotId) return false;
    return bundle.candidates.some((candidate) => candidate.id === candidateId && candidate.stateVersion === stateVersion);
  }
}

interface SerializedBundle extends Omit<SidekickSnapshotBundle, "visibleChartObjectIds"> {
  visibleChartObjectIds?: string[];
}

function serializeBundle(bundle: SidekickSnapshotBundle): string {
  const serialized: SerializedBundle = {
    ...bundle,
    visibleChartObjectIds: bundle.visibleChartObjectIds ? [...bundle.visibleChartObjectIds] : undefined,
  };
  return JSON.stringify(serialized);
}

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const uniqueStrings = (value: unknown): value is string[] => Array.isArray(value)
  && value.every(nonEmpty)
  && new Set(value).size === value.length;
const enumValue = <T extends string>(value: unknown, values: readonly T[]): value is T => typeof value === "string" && values.includes(value as T);

function validZone(value: unknown): boolean {
  if (!record(value) || !finite(value.low) || !finite(value.high) || !finite(value.mid) || value.low <= 0 || value.low > value.high) return false;
  const expectedMid = (value.low + value.high) / 2;
  return Math.abs(value.mid - expectedMid) <= Number.EPSILON * Math.max(1, Math.abs(expectedMid)) * 4;
}

function validCandidate(value: unknown, snapshotId: string, asOfCloseTime: number, chartObjectIds: ReadonlySet<string>): value is EntryProjectionCandidate {
  if (!record(value)
    || !nonEmpty(value.id)
    || value.snapshotId !== snapshotId
    || !finite(value.stateVersion) || value.stateVersion < 0 || value.stateVersion > asOfCloseTime
    || !enumValue(value.side, ["LONG", "SHORT"] as const)
    || !enumValue(value.state, ["PROJECTED", "ACTIVE", "APPROACHING", "TOUCHED", "FILLED", "BREAK_CONFIRMED", "REACTION_FORMING", "REACTION_CONFIRMED", "TARGET_X_REACHED", "TARGET_Y_REACHED", "FAILED", "EXPIRED", "CANCELLED"] as const)
    || !enumValue(value.scenarioType, ["PRIMARY", "ALTERNATIVE"] as const)
    || !nonEmpty(value.chartTimeframe) || !nonEmpty(value.sourceTimeframe)
    || !record(value.primarySource) || !nonEmpty(value.primarySource.engineId) || !nonEmpty(value.primarySource.objectId) || !nonEmpty(value.primarySource.label)
    || !record(value.executableEntry) || !finite(value.executableEntry.displayPrice) || value.executableEntry.displayPrice <= 0
    || !nonEmpty(value.executableEntry.entryZoneId) || !validZone(value.executableEntry.entryZone)
    || !enumValue(value.executableEntry.orderIntent, ["LIMIT_WAIT", "WAIT_REJECTION", "WAIT_CLOSED_CONFIRMATION", "WAIT_BREAK_RETEST"] as const)
    || !record(value.expectedDestination) || !nonEmpty(value.expectedDestination.zoneId) || !validZone(value.expectedDestination.zone) || !nonEmpty(value.expectedDestination.description)
    || !Array.isArray(value.targets) || value.targets.length < 1 || value.targets.length > 3
    || !record(value.invalidation) || !nonEmpty(value.invalidation.zoneId) || !validZone(value.invalidation.zone) || !nonEmpty(value.invalidation.condition)
    || !nonEmpty(value.confirmationCondition)
    || !record(value.setupQuality) || !finite(value.setupQuality.score) || value.setupQuality.score < 0 || value.setupQuality.score > 100
    || !enumValue(value.setupQuality.label, ["YẾU", "TRUNG_BÌNH", "KHÁ", "TỐT", "RẤT_TỐT"] as const) || value.setupQuality.isProbability !== false
    || !record(value.reachability) || !finite(value.reachability.score) || value.reachability.score < 0 || value.reachability.score > 100
    || !enumValue(value.reachability.label, ["CHƯA_CÓ_GIÁ", "KHÓ_TIẾP_CẬN", "CÓ_THỂ_TIẾP_CẬN", "ĐANG_TIẾP_CẬN", "ĐÃ_CHẠM"] as const)
    || !uniqueStrings(value.supportingEvidenceIds) || !uniqueStrings(value.contradictingEvidenceIds) || !uniqueStrings(value.chartObjectIds)
    || !finite(value.createdAtCloseTime) || value.createdAtCloseTime < 0 || value.createdAtCloseTime > asOfCloseTime
    || (value.validUntilCloseTime !== undefined && (!finite(value.validUntilCloseTime) || value.validUntilCloseTime < value.createdAtCloseTime))) return false;

  if (Math.abs(value.executableEntry.displayPrice - (value.executableEntry.entryZone as { mid: number }).mid) > Number.EPSILON * Math.max(1, value.executableEntry.displayPrice) * 4) return false;
  const targets = value.targets as unknown[];
  if (!targets.every((target) => record(target)
    && enumValue(target.label, ["X", "Y", "Z"] as const)
    && nonEmpty(target.zoneId) && validZone(target.zone)
    && finite(target.rewardRisk) && target.rewardRisk >= 0)) return false;
  const targetRecords = targets as Array<{ label: string; zoneId: string; zone: { low: number; high: number; mid: number } }>;
  if (new Set(targetRecords.map((target) => target.label)).size !== targetRecords.length
    || new Set(targetRecords.map((target) => target.zoneId)).size !== targetRecords.length) return false;
  const destination = targetRecords.find((target) => target.zoneId === (value.expectedDestination as { zoneId: string }).zoneId);
  if (!destination || JSON.stringify(destination.zone) !== JSON.stringify((value.expectedDestination as { zone: unknown }).zone)) return false;

  const reached = value.reachedTargetZoneIds;
  if (reached !== undefined) {
    if (!uniqueStrings(reached) || reached.some((zoneId) => !targetRecords.some((target) => target.zoneId === zoneId))) return false;
    const expectedPrefix = targetRecords.slice(0, reached.length).map((target) => target.zoneId);
    if (reached.some((zoneId, index) => zoneId !== expectedPrefix[index])) return false;
  }
  const reachability = value.reachability as Record<string, unknown>;
  if (reachability.distancePercent !== undefined && (!finite(reachability.distancePercent) || reachability.distancePercent < 0)) return false;
  if (reachability.distanceAtr !== undefined && (!finite(reachability.distanceAtr) || reachability.distanceAtr < 0)) return false;
  if (reachability.obstacleCount !== undefined && (!Number.isInteger(reachability.obstacleCount) || (reachability.obstacleCount as number) < 0)) return false;
  if ((value.chartObjectIds as string[]).some((objectId) => !chartObjectIds.has(objectId))) return false;
  return true;
}

function deserializeBundle(raw: string, expectedSnapshotId?: string): SidekickSnapshotBundle | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const bundle = parsed as Partial<SerializedBundle>;
    if (!bundle.snapshot || !nonEmpty(bundle.snapshot.snapshotId) || (expectedSnapshotId !== undefined && bundle.snapshot.snapshotId !== expectedSnapshotId)
      || !Array.isArray(bundle.candidates) || !nonEmpty(bundle.calibrationFingerprint)) return null;
    try { validateFourTabSnapshot(bundle.snapshot); } catch { return null; }
    const reactionLevels = normalizeSidekickReactionLevels(bundle.reactionLevels);
    if (reactionLevels === null) return null;
    const chartObjectIds = new Set((bundle.snapshot.chartObjects ?? []).map((object) => object.objectId));
    if (!bundle.candidates.every((candidate) => validCandidate(candidate, bundle.snapshot!.snapshotId, bundle.snapshot!.asOfCloseTime, chartObjectIds))) return null;
    if (bundle.calibratedStats !== undefined && (!record(bundle.calibratedStats)
      || Object.entries(bundle.calibratedStats).some(([key, value]) => !/^[A-Za-z][A-Za-z0-9_-]*$/u.test(key) || !finite(value)))) return null;
    if (bundle.visibleChartObjectIds !== undefined && (!uniqueStrings(bundle.visibleChartObjectIds)
      || bundle.visibleChartObjectIds.some((objectId) => !chartObjectIds.has(objectId)))) return null;
    return {
      snapshot: bundle.snapshot,
      candidates: bundle.candidates,
      reactionLevels,
      calibrationFingerprint: bundle.calibrationFingerprint,
      calibratedStats: bundle.calibratedStats,
      visibleChartObjectIds: Array.isArray(bundle.visibleChartObjectIds) ? new Set(bundle.visibleChartObjectIds.filter((value): value is string => typeof value === "string")) : undefined,
    };
  } catch {
    return null;
  }
}

export class KvSnapshotRepository implements SnapshotRepository {
  constructor(private readonly kv: KeyValueNamespaceLike) {}

  async getBundle(snapshotId: string): Promise<SidekickSnapshotBundle | null> {
    const raw = await this.kv.get(`sidekick:snapshot:${snapshotId}`);
    return raw ? deserializeBundle(raw, snapshotId) : null;
  }

  async isCurrent(snapshotId: string, candidateId: string, stateVersion: number): Promise<boolean> {
    const bundle = await this.getBundle(snapshotId);
    if (!bundle) return false;
    const current = await this.kv.get(`sidekick:current:${marketKey(bundle)}`);
    if (current !== snapshotId) return false;
    return bundle.candidates.some((candidate) => candidate.id === candidateId && candidate.stateVersion === stateVersion);
  }

  async publish(bundle: SidekickSnapshotBundle, ttlSeconds = 86_400): Promise<void> {
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) throw new Error("Invalid Sidekick snapshot TTL");
    const safeTtl = Math.max(60, Math.trunc(ttlSeconds));
    const serialized = serializeBundle(bundle);
    const detached = deserializeBundle(serialized, bundle.snapshot.snapshotId);
    if (!detached) throw new Error("Invalid Sidekick snapshot bundle");
    await this.kv.put(`sidekick:snapshot:${detached.snapshot.snapshotId}`, serialized, { expirationTtl: safeTtl });
    const currentKey = `sidekick:current:${marketKey(detached)}`;
    const currentId = await this.kv.get(currentKey);
    const current = currentId ? await this.getBundle(currentId) : null;
    if (!current || marketKey(current) !== marketKey(detached) || detached.snapshot.asOfCloseTime >= current.snapshot.asOfCloseTime) {
      await this.kv.put(currentKey, detached.snapshot.snapshotId, { expirationTtl: safeTtl });
    }
  }
}
