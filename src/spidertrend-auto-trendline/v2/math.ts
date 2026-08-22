export function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be finite, received ${value}`);
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function quantileLinear(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * clamp(q, 0, 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const lowerValue = sorted[lower] ?? 0;
  const upperValue = sorted[upper] ?? lowerValue;
  if (lower === upper) return lowerValue;
  const weight = position - lower;
  return lowerValue * (1 - weight) + upperValue * weight;
}

export function almostEqual(a: number, b: number, epsilon: number): boolean {
  return Math.abs(a - b) <= epsilon;
}

export function normalizedColor(color: string): string {
  return color.trim().toLowerCase();
}

export function stableNumber(value: number, epsilon: number): number {
  if (epsilon <= 0) return value;
  return Math.round(value / epsilon) * epsilon;
}

export function ceilMinOne(total: number, fraction: number): number {
  if (total <= 0 || fraction <= 0) return 0;
  return Math.max(1, Math.ceil(total * fraction));
}
