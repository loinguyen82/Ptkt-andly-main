export interface PixelRect { left: number; top: number; width: number; height: number; }
export interface LabelCandidate<T = string> { id: string; rect: PixelRect; value: T; priority: number; }
export function rectsOverlap(a: PixelRect, b: PixelRect, padding = 2): boolean { return a.left < b.left + b.width + padding && a.left + a.width + padding > b.left && a.top < b.top + b.height + padding && a.top + a.height + padding > b.top; }
export function resolveLabelCollision<T>(labels: readonly LabelCandidate<T>[]): readonly LabelCandidate<T>[] { const accepted: LabelCandidate<T>[] = []; for (const label of [...labels].sort((a, b) => b.priority - a.priority)) if (!accepted.some((other) => rectsOverlap(label.rect, other.rect))) accepted.push(label); return accepted; }
