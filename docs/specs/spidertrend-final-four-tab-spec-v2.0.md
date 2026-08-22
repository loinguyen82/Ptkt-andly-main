# Spidertrend Final Four-Tab Spec v2.0

## 48. ACCEPTANCE CRITERIA CUỐI

In-app alert trigger policy: `CONFIRMED_ONLY`.

### Engine/core

- AC-01: Không dòng code trong tab/presentation ghi vào config của Trendline/Fib/Pivot/Ichimoku.
- AC-02: Adapter đọc snapshot, không gọi core.
- AC-03: Engine setting change chỉ invalidates engine tương ứng.
- AC-04: Official output chỉ đổi trên closed candle hoặc explicit config/data action.
- AC-05: Mỗi timeframe có snapshot độc lập.
- AC-06: Không HTF backfill.

### Four tabs

- AC-07: Có đúng bốn tab nhỏ.
- AC-08: Bốn tab đọc cùng atomic snapshot.
- AC-09: Thiếu source tạo partial state, không fake data.
- AC-10: Target/invalidation có provenance.
- AC-11: Confidence không gọi probability trước calibration.
- AC-12: Primary scenario có trigger, confirmation và invalidation.

### Existing chart behavior

- AC-13: Trendline/Fib/Pivot/Ichimoku layer đang bật vẫn giữ nguyên khi chuyển tab.
- AC-14: Layer đang tắt không bị tab tự bật.
- AC-15: User style, pin và lock không bị đổi.
- AC-16: Object gốc đang hiện được emphasize, không bị vẽ duplicate.
- AC-17: Temporary reference không ghi ngược layer setting.
- AC-18: Text-only mode không tạo chart operation.
- AC-19: Default mode là Highlight.

### Minimal UI

- AC-20: Mobile không vượt automatic annotation budget.
- AC-21: Tab Xu hướng tối đa 2 trendline mobile/3 desktop.
- AC-22: Tab Kịch bản tối đa một guide.
- AC-23: Tab Dòng tiền không bật histogram mặc định.
- AC-24: Fib full ladder không tự bật từ tab Mức giá.
- AC-25: Label collision ẩn chữ trước geometry.
- AC-26: Visual hysteresis ngăn nhấp nháy.
- AC-27: Zoom/pan chỉ đổi pixel layout.

### Runtime/reliability

- AC-28: Stale worker bị loại.
- AC-29: Cross-tab validator chặn snapshot mâu thuẫn.
- AC-30: Same input/config/version tạo deterministic output.
- AC-31: Replay không future leakage.
- AC-32: Intrabar ambiguity được gắn nhãn trung thực.
- AC-33: Build strict và toàn bộ tests pass.

These ACs are authoritative and locked. Do not reinterpret, remove, weaken, or replace them. Implement and verify each AC individually, and produce a traceability table mapping every AC to code files and tests.
