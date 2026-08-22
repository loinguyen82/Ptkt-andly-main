import type { LevelCluster } from "./four-tab-snapshot-v2";
export type RouteDirection = "BULLISH" | "BEARISH";
export interface RouteObstacle { cluster: LevelCluster; barrierCost: number; }
export interface TargetRoute { checkpoint?: LevelCluster; targetX?: LevelCluster; targetY?: LevelCluster; targetZ?: LevelCluster; invalidation?: LevelCluster; obstacles: readonly RouteObstacle[]; }
const midpoint = (cluster: LevelCluster) => (cluster.zone.low + cluster.zone.high) / 2;
function barrierCost(cluster: LevelCluster, currentPrice: number): number { const width = Math.max(0, cluster.zone.high - cluster.zone.low) / Math.max(Math.abs(currentPrice), 1); return cluster.strengthScore * (1 + Math.max(0, cluster.independentSourceCount - 1) * 0.2) * (1 + width * 10); }
export function buildTargetRoute(clusters: readonly LevelCluster[], currentPrice: number, direction: RouteDirection, minimumDistance: number): TargetRoute {
  if (!Number.isFinite(currentPrice) || !Number.isFinite(minimumDistance) || minimumDistance < 0) throw new Error("Invalid target-route input");
  const ids = new Set<string>();
  for (const cluster of clusters) {
    if (!cluster.id.trim() || ids.has(cluster.id) || !Number.isFinite(cluster.zone.low) || !Number.isFinite(cluster.zone.high) || cluster.zone.low > cluster.zone.high || !Number.isFinite(cluster.strengthScore) || cluster.strengthScore < 0 || cluster.strengthScore > 1 || !Number.isInteger(cluster.independentSourceCount) || cluster.independentSourceCount < 0) throw new Error("Invalid target-route cluster");
    ids.add(cluster.id);
  }
  const ordered = [...clusters].sort((a, b) => midpoint(a) - midpoint(b));
  const forward = direction === "BULLISH"
    ? ordered.filter((cluster) => midpoint(cluster) > currentPrice)
    : ordered.filter((cluster) => midpoint(cluster) < currentPrice).reverse();
  const opposite = direction === "BULLISH"
    ? ordered.filter((cluster) => midpoint(cluster) < currentPrice).reverse()
    : ordered.filter((cluster) => midpoint(cluster) > currentPrice);
  const checkpoint = forward[0];
  if (!checkpoint) return { obstacles: [] };

  // Midpoints alone are insufficient for wide zones. Every target and
  // invalidation must be separated from the full checkpoint boundary.
  const beyondCheckpoint = (cluster: LevelCluster) => direction === "BULLISH"
    ? cluster.zone.low > checkpoint.zone.high
    : cluster.zone.high < checkpoint.zone.low;
  const candidates: LevelCluster[] = [];
  let previousRouteNode = checkpoint;
  for (const cluster of forward) {
    if (cluster.id === checkpoint.id
      || !beyondCheckpoint(cluster)
      || Math.abs(midpoint(cluster) - currentPrice) < minimumDistance) continue;
    const followsPrevious = direction === "BULLISH"
      ? cluster.zone.low > previousRouteNode.zone.high
      : cluster.zone.high < previousRouteNode.zone.low;
    if (!followsPrevious) continue;
    candidates.push(cluster);
    previousRouteNode = cluster;
  }
  const [targetX, targetY, targetZ] = candidates;
  const invalidation = opposite.find((cluster) => direction === "BULLISH"
    ? cluster.zone.high < checkpoint.zone.low
    : cluster.zone.low > checkpoint.zone.high);
  const endpoint = targetX ? midpoint(targetX) : currentPrice;
  const obstacles = forward.filter((cluster) => cluster.id !== checkpoint.id
    && cluster.id !== targetX?.id
    && (direction === "BULLISH" ? midpoint(cluster) < endpoint : midpoint(cluster) > endpoint))
    .map((cluster) => ({ cluster, barrierCost: barrierCost(cluster, currentPrice) }));
  return { checkpoint, targetX, targetY, targetZ, invalidation, obstacles };
}
