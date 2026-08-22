import { describe, expect, it } from "vitest";
import {
  analysisSourceDisplayLabel,
  plainTradingText,
  qualitativeStrength,
  targetDisplayLabel,
} from "./everyday-language";

describe("everyday trading language", () => {
  it("gives route points descriptive names instead of X/Y/Z codes", () => {
    expect(targetDisplayLabel("CHECKPOINT")).toBe("Mốc gần cần quan sát");
    expect(targetDisplayLabel("X")).toBe("Mục tiêu gần");
    expect(targetDisplayLabel("Y")).toBe("Mục tiêu tiếp theo");
    expect(targetDisplayLabel("Z")).toBe("Mục tiêu xa");
  });

  it("cleans engine-authored copy at the presentation boundary", () => {
    const copy = plainTradingText("Target X dựa trên Tenkan, Kijun, Kumo và Chikou; ATR confluence, invalidation snapshot engine tại swing low.");
    expect(copy).toContain("mục tiêu gần");
    expect(copy).toContain("đường phản ứng nhanh");
    expect(copy).toContain("đường xu hướng chính");
    expect(copy).toContain("vùng xu hướng");
    expect(copy).toContain("nhịp biến động");
    expect(copy).toContain("đáy gần nhất");
    expect(copy).not.toMatch(/Target X|Tenkan|Kijun|Kumo|Chikou|ATR|confluence|invalidation|snapshot|engine|swing low/i);
  });

  it("uses plain source names and qualitative strength labels", () => {
    expect(analysisSourceDisplayLabel("AUTO_FIB")).toBe("Các mốc theo nhịp giá");
    expect(analysisSourceDisplayLabel("PIVOT")).toBe("Mốc giá trong ngày");
    expect(qualitativeStrength(85)).toBe("Rất rõ");
    expect(qualitativeStrength(55)).toBe("Đang hình thành");
  });
});
