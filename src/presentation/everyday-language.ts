export type JourneyTargetRank = "CHECKPOINT" | "X" | "Y" | "Z";

const TARGET_LABELS: Readonly<Record<JourneyTargetRank, string>> = {
  CHECKPOINT: "Mốc gần cần quan sát",
  X: "Mục tiêu gần",
  Y: "Mục tiêu tiếp theo",
  Z: "Mục tiêu xa",
};

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  trendline: "Đường xu hướng",
  AUTO_TRENDLINE: "Đường xu hướng",
  fib: "Các mốc theo nhịp giá",
  AUTO_FIB: "Các mốc theo nhịp giá",
  pivot: "Mốc giá trong ngày",
  PIVOT: "Mốc giá trong ngày",
  ichimoku: "Xu hướng nhiều lớp",
  ICHIMOKU: "Xu hướng nhiều lớp",
  volume: "Dòng tiền",
  VOLUME_PROFILE: "Dòng tiền",
};

export function targetDisplayLabel(rank: string): string {
  return TARGET_LABELS[rank as JourneyTargetRank] ?? "Mục tiêu tiếp theo";
}

export function analysisSourceDisplayLabel(source: string): string {
  return SOURCE_LABELS[source] ?? plainTradingText(source);
}

export function qualitativeStrength(score: number): string {
  if (score >= 80) return "Rất rõ";
  if (score >= 65) return "Rõ";
  if (score >= 50) return "Đang hình thành";
  return "Cần thêm dữ liệu";
}

/**
 * Converts engine-authored copy into the vocabulary used by the customer UI.
 * IDs, schemas and calculations remain untouched; this function is only used
 * at presentation boundaries.
 */
export function plainTradingText(value: string): string {
  return value
    .replace(/TARGET_X_REACHED/g, "đã chạm mục tiêu gần")
    .replace(/TARGET_Y_REACHED/g, "đã chạm mục tiêu tiếp theo")
    .replace(/REACTION_CONFIRMED/g, "phản ứng đã rõ")
    .replace(/REACTION_FORMING/g, "phản ứng đang hình thành")
    .replace(/ĐIỂM_CHỜ/g, "đang chờ")
    .replace(/ĐANG_TIẾP_CẬN/g, "giá đang tiến gần")
    .replace(/ĐÃ_CHẠM/g, "giá đã chạm vùng")
    .replace(/ĐÃ_KHỚP/g, "giá đã vào vùng")
    .replace(/ĐANG_HÌNH_THÀNH/g, "đang hình thành")
    .replace(/ĐÃ_XÁC_NHẬN/g, "đã rõ")
    .replace(/ĐÃ_VÔ_HIỆU/g, "không còn đúng")
    .replace(/ĐÃ_HẾT_HẠN/g, "đã hết hạn")
    .replace(/\bPROJECTED\b/g, "đang theo dõi")
    .replace(/\bACTIVE\b/g, "vẫn còn hiệu lực")
    .replace(/\bAPPROACHING\b/g, "đang tiến gần")
    .replace(/\bTOUCHED\b/g, "đã chạm")
    .replace(/\bFILLED\b/g, "đã vào vùng")
    .replace(/\bFAILED\b/g, "không còn đúng")
    .replace(/\bEXPIRED\b/g, "đã hết hạn")
    .replace(/\bCANCELLED\b/g, "đã hủy")
    .replace(/\bNO_VALID_SETUP\b/g, "chưa có kế hoạch đủ rõ")
    .replace(/\bWAIT\b/g, "nên chờ")
    .replace(/\bWATCH\b/g, "đang theo dõi")
    .replace(/\bFORMING\b/g, "đang hình thành")
    .replace(/\bCONFIRMED\b/g, "đã rõ")
    .replace(/\bWEAKENING\b/g, "đang yếu đi")
    .replace(/\bINVALIDATED\b/g, "không còn đúng")
    .replace(/\bNEUTRAL\b/g, "chưa rõ hướng")
    .replace(/Projected Flat Senkou [AB]/gi, "mép vùng xu hướng phía trước đang đi ngang")
    .replace(/Projected Senkou [AB]/gi, "mép vùng xu hướng phía trước")
    .replace(/Flat Current Senkou [AB]/gi, "mép vùng xu hướng hiện tại đang đi ngang")
    .replace(/Current Senkou [AB]/gi, "mép vùng xu hướng hiện tại")
    .replace(/Senkou [AB]/gi, "mép vùng xu hướng")
    .replace(/Flat Tenkan/gi, "đường phản ứng nhanh đang đi ngang")
    .replace(/Flat Kijun/gi, "đường xu hướng chính đang đi ngang")
    .replace(/Future Kumo/gi, "vùng xu hướng phía trước")
    .replace(/Tenkan/gi, "đường phản ứng nhanh")
    .replace(/Kijun/gi, "đường xu hướng chính")
    .replace(/Kumo/gi, "vùng xu hướng")
    .replace(/Chikou/gi, "xác nhận từ giá trước")
    .replace(/Ichimoku/gi, "xu hướng nhiều lớp")
    .replace(/Target\s*X/gi, "mục tiêu gần")
    .replace(/Target\s*Y/gi, "mục tiêu tiếp theo")
    .replace(/Target\s*Z/gi, "mục tiêu xa")
    .replace(/Mục tiêu\s*X/gi, "Mục tiêu gần")
    .replace(/Mục tiêu\s*Y/gi, "Mục tiêu tiếp theo")
    .replace(/Mục tiêu\s*Z/gi, "Mục tiêu xa")
    .replace(/checkpoint/gi, "mốc gần cần quan sát")
    .replace(/\bconfluence\b/gi, "nguồn cùng hỗ trợ")
    .replace(/\bhợp lưu\b/gi, "nguồn cùng hỗ trợ")
    .replace(/\binvalidation\b/gi, "mốc bỏ kịch bản")
    .replace(/vô hiệu hóa/gi, "không còn đúng")
    .replace(/vô hiệu/gi, "không còn đúng")
    .replace(/confidence score/gi, "độ rõ")
    .replace(/\bconfidence\b/gi, "độ rõ")
    .replace(/\bsnapshot\b/gi, "bản phân tích")
    .replace(/\bengine\b/gi, "hệ thống")
    .replace(/\bMTF\b/g, "nhiều khung thời gian")
    .replace(/\bATR\b/g, "nhịp biến động")
    .replace(/\bbullish\b/gi, "tăng")
    .replace(/\bbearish\b/gi, "giảm")
    .replace(/\bbreakout\b/gi, "phá lên")
    .replace(/\bbreakdown\b/gi, "phá xuống")
    .replace(/\bswing high\b/gi, "đỉnh gần nhất")
    .replace(/\bswing low\b/gi, "đáy gần nhất")
    .replace(/\bretest\b/gi, "kiểm tra lại")
    .replace(/\bsetup\b/gi, "kịch bản")
    .replace(/\bthesis\b/gi, "kịch bản")
    .replace(/\bbias\b/gi, "hướng chính")
    .replace(/\bcandle\b/gi, "nến")
    .replace(/risk\s*\/\s*reward/gi, "mức được và mất")
    .replace(/\bLONG\b/g, "mua")
    .replace(/\bSHORT\b/g, "bán")
    .replace(/\bX\b/g, "gần")
    .replace(/\bY\b/g, "tiếp theo")
    .replace(/\bZ\b/g, "xa");
}
