# SpiderTrade

Dashboard phân tích Binance Futures bằng React, Vite và TypeScript. Ứng dụng chỉ phân tích dữ liệu; không gửi lệnh giao dịch đến Binance.

## Chạy cục bộ

```bash
npm install
npm run dev
```

Các kiểm tra trước khi bàn giao:

```bash
npm run verify
```

`npm run verify` chạy lint, unit/integration tests, build (bao gồm typecheck) và browser acceptance tests. `npm run test:e2e` vẫn có thể chạy riêng khi đang làm việc với UI.

## Cloudflare Pages

Repository này dùng Cloudflare Pages Functions trong thư mục `functions/`.
Cloudflare Pages là production target canonical và là target duy nhất có đầy đủ
API AI, Sidekick, Futures Demo, engine snapshots, alerts, market news và trade
plans.

- Build command: `npm run build`
- Build output directory: `dist`
- Không đổi hoặc bỏ thư mục `functions/` khi triển khai.
- Đặt `VIETAPI_API_KEY` trong **Settings → Variables and Secrets** cho cả Production và Preview nếu dùng Sidekick. Đây là server secret, không đặt thành biến `VITE_*` và không đưa vào mã nguồn.

Các endpoint Sidekick được triển khai cùng Pages Functions:

- `POST /api/sidekick/analyze`
- `POST /api/sidekick/chat`
- `POST /api/sidekick/connection`

### Global Sidekick rate limit

If Sidekick uses a server provider key in production, deploy and bind the Durable Object limiter described in [`workers/sidekick-rate-limit/README.md`](workers/sidekick-rate-limit/README.md). Do not add the Pages binding before its Worker is deployed.

Dữ liệu thị trường Binance không cần API key. Dashboard tự chuyển sang gọi trực tiếp từ trình duyệt nếu proxy edge bị Binance chặn, đồng thời áp dụng deadline cho từng yêu cầu để UI không chờ vô hạn.

### Netlify compatibility

`netlify.toml` chỉ giữ lớp tương thích cho Binance proxy, market news và endpoint
Sidekick analyze cũ. Không dùng target này cho bản production cần Futures Demo,
alerts, trade plans, engine snapshots hoặc bộ API Sidekick đầy đủ.

## Supabase backend (Futures Demo + engine snapshots)

Backend Supabase nằm trong [`supabase/migrations/202608140001_demo_and_engine_backend.sql`](supabase/migrations/202608140001_demo_and_engine_backend.sql). Migration tạo:

- `demo_accounts`: một ví paper-trading cho mỗi user Auth, lưu state versioned.
- `demo_events`: audit log và idempotency key cho order/cancel/close/tick/reset.
- `engine_snapshots`: snapshot immutable/upsert theo engine, symbol, timeframe và cutoff.

Các Pages Functions tương ứng:

- `GET/POST /api/demo/account|order|cancel|close|tick|reset`
- `POST /api/engines/snapshot`

Order, fill, TP/SL, liquidation và mark price được xử lý ở server; client không được tự gửi giá thực thi. Mỗi request cần Supabase Auth JWT. RPC dùng optimistic `state_version` và idempotency để tránh mất lệnh khi hai request đến đồng thời.

Thiết lập:

1. Chạy migration trong Supabase SQL Editor hoặc `supabase db push`.
2. Bật một phương thức Supabase Auth (Anonymous Auth nếu muốn paper wallet không cần đăng ký; project hiện tại đang tắt Anonymous Auth).
3. Đặt `VITE_SUPABASE_URL` và `VITE_SUPABASE_PUBLISHABLE_KEY` cho client; đặt `SUPABASE_URL` và `SUPABASE_SECRET_KEY` trong Cloudflare Pages Secrets (legacy project có thể dùng `SUPABASE_SERVICE_ROLE_KEY`). RPC commit chỉ được cấp cho server key; tuyệt đối không đưa `service_role`/secret key vào browser.

Client helpers nằm ở `src/backend/supabaseClient.ts`, `src/features/futures-demo/remoteDemoFutures.ts` và `src/backend/engineSnapshotRepository.ts`. Khi chưa có Auth session, UI tiếp tục dùng local paper wallet làm fallback.
