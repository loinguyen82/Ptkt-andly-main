# Plan: Đồng bộ Engine, UI và Chart Display (1–4)

**Mục tiêu:** sửa các lệch pha giữa dữ liệu engine, chart renderer và UI; giữ nguyên công thức/luật xác nhận của Pivot, Auto Fib, Trendline, Ichimoku và Four-tab engine.

**Deployment cần đồng bộ sau khi hoàn tất:** `https://ptkt-andly.pages.dev/`.

## Nguyên tắc bắt buộc

- **Giữ live tick cho mọi engine/luồng hiện đang sử dụng nó.** Không chuyển engine live sang chỉ dùng nến đóng như một tác dụng phụ của đợt đồng bộ UI này.
- Với từng output, UI phải thể hiện đúng tính chất dữ liệu: realtime/intrabar/live mark hoặc confirmed theo nến đóng, cùng thời điểm `asOf`/cập nhật nếu có.
- Giá mark live tiếp tục phục vụ biểu đồ realtime, khoảng cách Entry/SL/TP và Futures Demo.
- Renderer phải dùng cùng symbol/timeframe/snapshot identity với engine output.
- Presentation layer ưu tiên `EMPHASIZE_EXISTING`; chỉ vẽ temporary reference nếu layer gốc thật sự không được render.

---

## 1. Đồng bộ timeframe khi render Ichimoku

### Hiện trạng
`src/components/CandlestickChart.tsx` đang chuyển candle cho Ichimoku adapter với timeframe hard-code `"1H"`, trong khi `ichimokuSnapshot` được tạo theo timeframe người dùng đang chọn tại `src/pages/TradingDashboard.tsx`.

### Công việc

1. Thêm `timeframe` vào `CandlestickChartProps`.
2. Tại `TradingDashboard`, truyền selected `timeframe` vào `CandlestickChart`.
3. Tại `CandlestickChart`, thay hard-code `"1H"` trong `spiderCandleFromBinance(...)` bằng `timeframe` prop.
4. Chỉ gọi `ichimokuAdapter.update(...)` với candle/snapshot có cùng timeframe.
5. Không thay đổi dữ liệu input của `MultiTimeframeIchimokuManager`, `IchimokuRuleEngine` hoặc quy tắc confirmed-only.

### File dự kiến thay đổi

- `src/pages/TradingDashboard.tsx`
- `src/components/CandlestickChart.tsx`
- `src/spidertrend-ichimoku/chart-adapter.test.ts`

### Kiểm thử

- Bổ sung test projection Senkou với snapshot `4H` (không chỉ `1H`).
- Xác nhận timestamp của projected Senkou đi theo `timeframeToMs("4H")`.
- Xác nhận render timeframe khớp với snapshot timeframe.

### Done khi

- Không còn `"1H"` hard-code trong đường render Ichimoku.
- Kumo/Senkou projection trên `15M`, `1H`, `4H`, `1D`, `1W` dùng đúng khoảng thời gian.

---

## 2. Reset viewport khi đổi symbol hoặc timeframe

### Hiện trạng
Chart chỉ `fitContent()` khi `pair.apiSymbol` thay đổi. Nếu giữ symbol và đổi `1H → 4H`, logical range/zoom cũ được giữ lại, có thể khiến chart mở ở viewport sai hoặc hầu như trống.

### Công việc

1. Tạo viewport identity rõ ràng, ví dụ: `${pair.apiSymbol}:${timeframe}`.
2. Trong effect set dữ liệu nến đóng:
   - nếu viewport identity đổi và có `chartData`, gọi `fitContent()`;
   - sau đó áp lại `rightOffset: 6`;
   - ghi identity vào runtime.
3. Không reset viewport khi chỉ có:
   - giá ticker/live candle đổi;
   - analysis tab đổi;
   - overlay/presentation settings đổi;
   - Sidekick chart operation đổi;
   - React render lại cùng symbol + timeframe.
4. Nếu cần, trích helper thuần cho viewport identity để test dễ và tránh logic rải rác.

### File dự kiến thay đổi

- `src/components/CandlestickChart.tsx`
- `src/components/CandlestickChart.test.tsx` hoặc test helper mới

### Kiểm thử

- Symbol đổi ⇒ `fitContent()` một lần.
- Cùng symbol, timeframe đổi ⇒ `fitContent()` một lần.
- Cùng viewport identity, dữ liệu/tick cập nhật ⇒ không `fitContent()`.
- Sau khi reset, right offset vẫn là `6`.

### Done khi

- Chuyển timeframe luôn mở chart tại vùng dữ liệu hợp lý.
- Zoom/pan của người dùng không bị mất trong refresh live thông thường.

---

## 3. Đồng bộ trạng thái Auto Fib visible với presentation registry

### Hiện trạng
`autoFibVisibleRatios === undefined` có nghĩa là adapter render **toàn bộ** Fib levels. Tuy nhiên registry lại dùng `Boolean(autoFibVisibleRatios?.length)`, nên đánh dấu layer `AUTO_FIB` là hidden trong đúng trường hợp đang render tất cả levels.

Hậu quả: policy có thể tạo temporary reference thay vì highlight Fib line gốc, dẫn đến overlay/label trùng.

### Công việc

1. Định nghĩa helper hoặc biến rõ nghĩa, ví dụ `isAutoFibLayerVisible(snapshot, visibleRatios)`:
   - `false` nếu không có snapshot;
   - `true` nếu `visibleRatios === undefined` và snapshot có ít nhất một level;
   - `true` nếu danh sách ratio không rỗng;
   - `false` nếu danh sách ratio rỗng.
2. Dùng helper này khi đăng ký `AUTO_FIB` trong `ChartObjectRegistry`.
3. Không thay đổi semantics hiện hữu của `createAutoFibChartAdapter.update(snapshot, undefined)`: `undefined` vẫn là render toàn bộ levels.
4. Giữ behavior fallback cho `visibleRatios: []`: presentation được phép vẽ reference tạm theo settings.

### File dự kiến thay đổi

- `src/components/CandlestickChart.tsx`
- Có thể thêm helper ở `src/presentation/` hoặc cạnh component nếu chỉ dùng nội bộ.
- `src/components/trendline-presentation.test.ts` hoặc test presentation mới.

### Kiểm thử

- Snapshot có Fib levels + `visibleRatios: undefined` ⇒ `EMPHASIZE_EXISTING`.
- Snapshot có Fib levels + ratios không rỗng ⇒ `EMPHASIZE_EXISTING`.
- Snapshot có Fib levels + `visibleRatios: []` ⇒ layer hidden và policy dùng temporary/derived reference theo rule hiện có.
- Không phá test hiện hữu chống duplicate geometry.

### Done khi

- Mode **Tất cả mức** highlight đúng line Fib gốc, không sinh line trùng.
- Mode **Chỉ mốc hội tụ** vẫn hoạt động đúng khi không có ratio đủ điều kiện.

---

## 4. Phân biệt output confirmed với output realtime/live trong UI

### Hiện trạng
Một phần output/snapshot được xác nhận theo nến đóng, trong khi biểu đồ, header, trade-plan và một số luồng engine có thể dùng giá mark/tick live. Đây là hành vi cần **giữ nguyên**. UI hiện chưa thể hiện đủ output nào cập nhật realtime và output nào là trạng thái đã xác nhận, nên người dùng có thể hiểu sai nhịp cập nhật.

### Công việc

1. Audit từng output được đưa vào chart/panel để xác định provenance: `LIVE`, `INTRABAR`, hoặc `CONFIRMED_CLOSE`.
2. Trong `FourTabAnalysisPanel`:
   - hiển thị metadata ngắn theo provenance thực tế của snapshot, ví dụ **“Xác nhận theo nến đóng”** khi snapshot confirmed;
   - format `snapshot.asOfCloseTime` bằng `vi-VN` khi có;
   - không làm mất hoặc trì hoãn output realtime mà engine đã phát hành.
3. Duy trì và chuẩn hóa nhãn giá live:
   - Price tab: `Giá hiện tại · Live mark`;
   - Scenario/plan: nói rõ giá/chênh lệch nào là live và mốc nào có nguồn confirmed hoặc realtime.
4. Trong `CandlestickChart`:
   - đổi nhãn overlay góc chart thành `Mark live`/`Giá mark live`;
   - bổ sung `aria-label` mô tả rõ đây là giá realtime;
   - overlay của engine tiếp tục theo policy/provenance riêng của engine, không bị ép vào closed-candle-only.
5. Không thay đổi dependencies, input hay lịch recompute của engine live; chỉ bổ sung metadata/trình bày để UI phản ánh đúng state engine.

### File dự kiến thay đổi

- `src/pages/TradingDashboard.tsx` (nếu cần map provenance sẵn có xuống UI)
- `src/components/FourTabAnalysisPanel.tsx`
- `src/components/FourTabAnalysisPanel.test.tsx`
- `src/components/CandlestickChart.tsx`
- Test chart/accessibility phù hợp với cấu trúc test hiện có.

### Kiểm thử

- Snapshot confirmed có `asOfCloseTime` render câu “Xác nhận theo nến đã đóng” cùng thời gian hợp lệ.
- Live price render `Live mark`/`Mark live`.
- Output realtime được render/cập nhật khi input live của chính nó đổi.
- Thay đổi `currentPrice` không tự ý thay đổi direction/scenario state của snapshot confirmed; nếu có engine live riêng, output của engine đó vẫn cập nhật theo contract hiện hành.

### Done khi

- Người dùng nhận biết được nguồn và mức xác nhận của từng dữ liệu quan trọng.
- Engine/luồng đang live vẫn tiếp tục live; không phát sinh regression do ép toàn bộ về closed candle.
- UI không gán nhầm live mark thành một confirmation của engine.

---

## Trình tự thực hiện

1. Đọc lại test setup của chart/component để chọn vị trí test helper phù hợp.
2. Triển khai prop `timeframe` và đồng bộ Ichimoku renderer.
3. Triển khai viewport identity/reset khi symbol hoặc timeframe đổi.
4. Triển khai helper trạng thái visible của Auto Fib và cập nhật registry.
5. Bổ sung metadata as-of closed candle và nhãn live mark.
6. Viết/cập nhật unit tests cho từng mục 1–4.
7. Chạy kiểm tra theo thứ tự:
   ```bash
   npm run typecheck
   npm test
   npm run lint
   npm run build
   ```
8. Kiểm tra thủ công trên local: đổi symbol, đổi timeframe, zoom/pan, chuyển Fib display mode, đổi analysis tab, theo dõi live mark.
9. So sánh output build với deployment hiện tại và deploy bản đã xác minh để đồng bộ `ptkt-andly.pages.dev`.

## Ngoài phạm vi

- Không đổi công thức, anchor selection, cấu hình mặc định hoặc confirmation policy của các engine.
- Không đổi Binance REST/WebSocket, routing/proxy, Sidekick model, alert backend hay Futures Demo execution.
- Không thay đổi dữ liệu lịch sử/nến đóng chỉ vì nhu cầu hiển thị UI.

## Acceptance checklist

- [ ] Ichimoku render dùng timeframe đúng với snapshot.
- [ ] Đổi timeframe reset chart viewport; live refresh không reset viewport.
- [ ] Auto Fib all-levels được registry xem là visible và không vẽ overlay trùng.
- [ ] UI nói rõ closed-candle analysis vs live mark price.
- [ ] Toàn bộ test/typecheck/lint/build của dự án chạy thành công trước deploy.
