import { linePriceAt } from "./geometry.js";
import type { TrendlineGeometry } from "./types.js";

export interface ProjectedPoint {
  index: number;
  price: number;
  projectedY: number;
}

export function projectLine(
  line: TrendlineGeometry,
  startIndex: number,
  endIndex: number,
  scale: "LINEAR" | "LOG",
): ProjectedPoint[] {
  const points: ProjectedPoint[] = [];
  for (let index = startIndex; index <= endIndex; index += 1) {
    const price = linePriceAt(line, index);
    if (scale === "LOG" && price <= 0) continue;
    points.push({
      index,
      price,
      projectedY: scale === "LINEAR" ? price : Math.log(price),
    });
  }
  return points;
}
