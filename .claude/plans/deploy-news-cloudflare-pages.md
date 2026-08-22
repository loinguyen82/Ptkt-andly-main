# Deploy News lên Cloudflare Pages

## Mục tiêu
Đưa trạng thái hiện tại (bao gồm tab News) lên `https://ptkt-andly.pages.dev/` thông qua Cloudflare Pages project `ptkt-andly`.

## Đã xác nhận
- Tab News đã được tích hợp tại `src/pages/TradingDashboard.tsx:607-609` và `src/features/market-news/MarketNewsTab.tsx`.
- Cloudflare Pages output là `dist` (`wrangler.jsonc:1-4`).
- Runbook trong `docs/superpowers/plans/2026-08-15-trendline-v2-runtime.md:99-108` chỉ rõ lệnh production: `npx wrangler pages deploy dist --project-name ptkt-andly --branch production`.
- Các Pages Functions có thể cần secrets server-side, gồm `VIETAPI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`; không đưa các giá trị này vào source hoặc biến `VITE_*` (`docs/sidekick-platform-v1.md:32-45`).

## Thực hiện
1. Kiểm tra trạng thái Git đúng tại thư mục repo và đảm bảo không có thay đổi ngoài ý muốn.
2. Chạy lần lượt `npm test`, `npm run lint`, và `npm run build`; chỉ triển khai khi cả ba thành công.
3. Kiểm tra trạng thái xác thực Wrangler và xác nhận project đích là `ptkt-andly`.
4. Deploy thư mục build `dist` lên production bằng Wrangler.
5. Smoke-test URL production: tải ứng dụng, mở tab **Tin tức**, kiểm tra trạng thái tải/dữ liệu và không có lỗi trình duyệt rõ ràng.
6. Báo lại deployment URL/ID, kết quả kiểm thử và bất kỳ blocker nào như thiếu Cloudflare authentication hoặc secrets.

## Ranh giới
- Không thay đổi mã nguồn tab News trong lần này.
- Không ghi hoặc hiển thị bất kỳ secret nào.
- Nếu chưa đăng nhập Cloudflare hoặc project/secrets chưa sẵn sàng, dừng trước bước deploy và báo chính xác yêu cầu cần hoàn thành.
