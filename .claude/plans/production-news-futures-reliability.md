# Khắc phục News và dữ liệu Futures trên production

## Hiện trạng đã xác nhận
- Bản frontend đã deploy lên Cloudflare Pages và tải được dashboard.
- Tab News đang gọi trực tiếp Supabase RPC `get_news_feed` từ browser tại `src/features/market-news/marketNews.ts:15-24`; mọi lỗi RPC bị chuyển thành thông báo chung “Không thể tải tin tức thị trường.”
- Repository đã có Cloudflare Pages Function độc lập lấy Google News RSS tại `functions/api/market-news.ts:13-16`, nhưng frontend News hiện không dùng endpoint này. Vì vậy News phụ thuộc hoàn toàn vào Supabase URL, publishable key, migration và quyền RPC đã có thật trong project production.
- Các migration cần có trong Supabase là `supabase/migrations/202608160001_news_pipeline.sql` và bản hiệu chỉnh sau đó `supabase/migrations/202608160002_news_events_corrective.sql`. Deploy Pages không tự áp dụng các migration này.
- Cảnh báo Futures được tạo tại `src/features/market/useMarketData.ts:142-199,475-478` khi Binance không tải được `premiumIndex` và `openInterest`; chart/giá chính vẫn hoạt động nên đây là dữ liệu phụ.
- Trong production, client chọn endpoint Binance trực tiếp (`src/runtime-proxy-path.ts:10-23`). Trình duyệt/region của người dùng có thể bị Binance chặn với hai endpoint này. Proxy Pages cũng không phải fallback tin cậy vì repo đã ghi nhận Cloudflare edge IP bị Binance trả 403 (`src/api/binanceFutures.ts:379-384`).

## Hướng xử lý
1. **Chẩn đoán có mã lỗi hữu ích cho News:** cập nhật fetch News để giữ phân loại lỗi (Supabase chưa cấu hình, RPC không tồn tại/không có quyền, mạng) thay vì chỉ hiện một thông báo chung; bổ sung test cho các trường hợp này.
2. **Tạo đường dự phòng News production:** khi Supabase RPC không khả dụng, gọi cùng-origin `/api/market-news` (Pages Function đã có) và chuyển response RSS thành `MarketNewsItem`. UI vẫn hiển thị tin thay vì màn hình lỗi; những khả năng chỉ tồn tại ở DB (live update, số liệu symbol) suy giảm hợp lý khi fallback hoạt động.
3. **Bảo đảm News database đầy đủ:** kiểm tra trạng thái migration của Supabase production; nếu hai migration chưa được áp dụng, chạy migration theo quy trình Supabase đã cấu hình. Đây là thay đổi database ra bên ngoài, chỉ thực hiện sau khi xác nhận kết nối/project và có quyền deploy database.
4. **Làm rõ và giảm ảnh hưởng lỗi Futures:** giữ price/chart hoạt động độc lập, nhưng bổ sung chẩn đoán theo endpoint/status để biết lỗi do Binance/region; với `premiumIndex` và `openInterest`, thử mirror browser-compatible được kiểm chứng trước, chỉ chọn endpoint có CORS và response đúng schema. Nếu không có nguồn ổn định, UI sẽ thể hiện rõ “Binance không phản hồi dữ liệu phụ” thay vì trông như app lỗi.
5. **Kiểm thử và triển khai:** chạy test News + market-data, lint và build; deploy Pages; smoke test production gồm tab News và BTCUSDT. Nếu migration cần thiết, xác minh RPC trả dữ liệu sau migration.

## Giới hạn
- Không đưa service-role/Supabase secret vào client hay source.
- Không che giấu lỗi: fallback News có trạng thái nguồn rõ ràng.
- Chỉ deploy khi test/build thành công; database migration phải được xác nhận trước khi chạy.
