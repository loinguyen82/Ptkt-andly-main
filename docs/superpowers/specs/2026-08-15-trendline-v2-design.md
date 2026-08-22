# Trendline V2 Runtime Integration Design

## Goal

Đưa Trendline V2 thành nguồn trendline chính cho chart, Four Tab, Sidekick, MTF reaction và scanner, trong khi giữ V1 làm fallback có provenance rõ ràng khi V2 lỗi hoặc vượt ngân sách thời gian.

## Scope and invariants

- Chỉ nến Binance đã đóng được đưa vào V2; nến đang chạy chỉ dùng để kéo endpoint hiển thị.
- Mọi giá chiếu ra phải hữu hạn và dương; không clip giá lỗi.
- V2 touch phải nhận sai số máy tính nhưng không mở rộng thành tolerance ngoài tick-size.
- V2 quality arrays được sắp theo rank tốt nhất trước khi chuyển sang UI.
- Không trộn line, route, snapshot hoặc provenance giữa V1 và V2 trong cùng một render.
- V2 không có line hợp lệ là trạng thái hợp lệ và không tự fallback sang V1; chỉ lỗi exception/timeout mới fallback.
- Fallback V1 được gắn `engineVersion: V1_FALLBACK` qua diagnostics warning và không được gọi là V2.
- Giữ `EngineOutput` làm contract ở ranh giới UI để chart/Four Tab/Sidekick không phải đổi toàn bộ.

## Architecture

Một facade trong `src/spidertrend-auto-trendline/v2` nhận closed Binance candles, tick-size, drawing mode và truth window LOCKED; facade chạy V2, chuyển `TrendlineSnapshot` thành `EngineOutput` tương thích, rồi kiểm tra readiness/projection. Worker và đường synchronous đều gọi cùng facade. Worker có timeout; khi V2 ném lỗi hoặc quá timeout, facade chạy V1 và trả output có warning fallback. Các consumer hiện tại tiếp tục đọc một output nguyên tử.

## Mapping contract

- `RESISTANCE` → `UPPER`; `SUPPORT` → `LOWER`.
- V2 geometry raw-price linear → V1 `scaleMode: LINEAR`, `slopePerBar` → `slope`.
- V2 interactions/context → `TrendlineFeatures`; `priceDev*` giữ raw ở `rawPriceDev*`, public `priceDev*` dùng `1/(1+raw)` như V1.
- `tradeEligible` chỉ true khi số điểm xác nhận khác nhau đạt `minimumDistinctPoints` và có đủ touch/interaction hữu hạn.
- Score UI 0–100: rank 1 là 100, rank cuối là 0; không dùng raw formula score làm score UI.
- Trendline colors lấy formula owner; memberships lấy quality arrays và owner trend-set.
- Snapshot identity gồm symbol, timeframe, profile, drawing mode, tick-size và closed candle fingerprint.

## Safety and observability

Diagnostics có engine version, warning (`V2_NOT_READY`, `V2_FALLBACK_V1`, `V2_TIMEOUT`, `V2_INVALID_PROJECTION`) và runtime. Consumer chỉ được dùng lines sau khi projection endpoint finite/dương. Khi đổi engine snapshot, orchestrator phải tạo route identity mới để không giữ route V1 cũ.

## Test gates

- Adapter mapping, score direction, quality order/membership, support/resistance, feature semantics, projection safety.
- WICK/BODY, tick-aware decimal touch, closed-bar immutability, no-line-is-valid, V2 exception/timeout fallback.
- Worker and synchronous path produce the same snapshot identity/output.
- Chart/Four Tab/Sidekick/scanner/MTF use the bridged V2 output and never publish stale symbol/timeframe data.
- Full `npm test`, `npm run lint`, and `npm run build` before production deployment.
