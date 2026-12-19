# Task D – Payment, Notification & Operations

Baseline: main sau PR Task C #1, commit d3046ba28cd33d9f4e20ec142f37c0d6307290b2.
Không thay đổi AuthForm, catalog, booking-seats hoặc package-lock. Thanh toán là **mô phỏng**, không thu tiền thật.

## 1. Phạm vi và nghiệm thu

| Task | Phần triển khai | Kiểm tra còn cần làm trên máy nhóm |
|---|---|---|
| D01 | Payment service lưu trạng thái pending trước callback; retry webhook và đối soát; Core xác nhận ghế nguyên tử | DB tests, E2E thanh toán thất bại → thành công |
| D02 | Hủy/hoàn tiền giả lập, truy cập theo owner, tra cứu công khai không trả contact/owner, hủy guest kiểm email, nhả ghế idempotent | DB tests, E2E Mailpit và hủy |
| D03 | API danh sách khán giả phân trang/tìm kiếm, check-in giới hạn theo rạp và thời gian | Test role/rạp, demo check-in lúc trước suất chiếu 30 phút |
| D04 | Dashboard doanh thu, số vé/số đơn, tổng ghế và tỷ lệ lấp đầy; lọc phim/rạp/ngày | DB tests, so sánh dữ liệu và thử 360/768/1280 px |
| D05 | QR PNG, email có thông tin suất chiếu, retry outbox, API key + EdDSA và HMAC | DB tests, Mailpit thực tế |
| D06 | Công cụ đo CSR/SSR, tài liệu module và hướng dẫn báo cáo | Chạy script đo thực tế, Lighthouse, tổng hợp PDF/playlist của nhóm |

## 2. Vị trí source

- services/payment/src/payment-service.js: chuẩn bị thanh toán/refund, giao sự kiện có ID ổn định, reconciliation.
- services/payment/src/index.js: migration bổ sung attempted_at, worker 5 giây.
- services/api/src/booking.js: giữ nguyên đăng ký bookingSeats của C; payment/webhook/refund/check-in/outbox.
- services/api/src/booking-policy.js: quy tắc hủy, check-in, rạp, tính số vé/lấp đầy.
- services/api/src/operations-d.js: danh sách khán giả, thống kê.
- services/notification/src/notification-service.js: xác thực email S2S, QR, chống gửi lặp theo ID.
- apps/web/src/booking.jsx: Payment, Lookup.
- apps/web/src/operations-d.jsx và operations-d.css: Dashboard, Audience, Check-in, bộ lọc.
- apps/web/src/operations.jsx: wrapper giữ Admin gốc, sử dụng OperationsD.
- packages/shared/crypto.js, server.js: HMAC và yêu cầu claim EdDSA.
- tests/task-d.native.test.mjs, tests/task-d.db.test.js, tests/d-e2e/payment.spec.js.
- .github/workflows/task-d.yml, playwright.d.config.js, scripts/measure-csr-ssr.mjs.

## 3. Hợp đồng và state machine

Core sở hữu trạng thái booking, Payment sở hữu trạng thái thanh toán riêng. Core gửi amount và idempotencyKey = bookingId, callback URL cố định; Payment không tự tạo giá.

```mermaid
stateDiagram-v2
  [*] --> open
  open --> failure_pending: thất bại mô phỏng
  failure_pending --> failed: Core xác nhận sự kiện
  failed --> pay_pending: thử lại thành công
  open --> pay_pending: thành công mô phỏng
  pay_pending --> paid: Core nhận webhook 2xx
  pay_pending --> voided: Core từ chối 404/409
  paid --> refund_pending: yêu cầu hủy
  refund_pending --> refunded: Core hủy thành công
  refund_pending --> paid: Core từ chối hủy
```

Payment commit ý định vào DB trước khi gửi webhook. Mỗi lần thử callback có timestamp/HMAC mới, nhưng ID của cùng sự kiện không đổi. Mất kết nối sau khi Core commit không tạo thêm booking hoặc thư: worker thử lại event ID cũ và Core bỏ qua replay đã xử lý. Sự kiện thất bại không chuyển booking sang expired; khách còn thời gian có thể thử lại. Khi hết hạn, Core nhả ghế; payment chưa xác nhận bị voided nếu Core từ chối. Không có giao dịch tiền thật.

Hủy từ confirmed chỉ hợp lệ khi còn ít nhất 2 giờ và chưa check-in. Core kiểm chính sách trước gọi refund và kiểm lần nữa khi nhận webhook. Refund xác nhận mới chuyển cancelled, nhả ghế và tạo email hủy. Check-in đúng rạp, từ 30 phút trước giờ bắt đầu đến giờ kết thúc, một lần/booking.

## 4. Endpoint mới / thay đổi

| Method & route | Quyền | Kết quả |
|---|---|---|
| POST /bookings/:id/pay | owner | Hỗ trợ retry; trả paymentStatus cùng booking |
| POST /bookings/:id/cancel | owner | refundStatus và booking; yêu cầu lặp sau cancelled trả lại trạng thái |
| GET /tickets/:code | public, cần mã vé khó đoán | Trạng thái, item, số tiền, đã soát, giờ chiếu, có thể hủy guest; không trả email/phone/owner |
| POST /tickets/:code/cancel | guest + email đúng | Hủy/hoàn tiền, kết quả trạng thái |
| GET /operations/audience/showtimes | staff/manager/admin | Danh sách suất chiếu theo rạp được cấp |
| GET /operations/showtimes/:id/audience?page=1&pageSize=10&q= | staff/manager/admin | Danh sách đơn confirmed, tên, ghế, mã, số vé, timestamp check-in |
| POST /tickets/:code/check-in | staff/manager/admin | 200 khi được soát; 404 ngoài rạp; 409 ngoài giờ/đã soát |
| GET /operations/stats?from=YYYY-MM-DD&to=YYYY-MM-DD&cinemaId=UUID&movieId=UUID | manager/admin | Doanh thu, đơn, vé, tổng ghế, số suất, occupancyRate |
| POST /internal/payment-webhook | HMAC | xác nhận thanh toán/hủy theo event id |
| POST /internal/email | API key + EdDSA | QR đính kèm và idempotency theo email ID |

Thống kê theo ngày chiếu ở Asia/Ho_Chi_Minh, khoảng ngày inclusive. Doanh thu = tổng amount của đơn confirmed (vé + combo, gồm đã check-in, loại cancelled). Vé = tổng quantity item kind=seat. Số đơn = count booking. Công suất = tổng số ghế mỗi suất on_sale/started/completed, kể cả suất không bán được ghế. Lấp đầy = vé/công suất × 100; ghế đôi là 1 đơn vị tồn kho như baseline C. Dashboard tổng hợp bằng tỷ lệ có trọng số, không lấy trung bình phần trăm.

## 5. Chạy trên máy Windows (PowerShell)

Đảm bảo đã pull main và merge vào feature/payment. Không reset dữ liệu nếu cần giữ. Chạy:

```powershell
npm.cmd ci
# Chỉ khi chưa có .env:
# node scripts/setup-env.mjs
docker compose up -d --build
docker compose ps
```

Website http://localhost:5173 · API docs http://localhost:3000/docs · Mailpit http://localhost:8025.

### 5.1 Test native (không cần DB hoặc cài npm)
```powershell
node --test tests/native.test.mjs tests/task-d.native.test.mjs
```

### 5.2 Test PostgreSQL độc lập
Không chạy test trên dữ liệu trình diễn hay production. Tạo PostgreSQL riêng (chỉ lần đầu):
```powershell
docker run --name cinema-d-test-db -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:5433:5432 -d postgres:17
docker exec cinema-d-test-db pg_isready -U postgres
$env:BOOKING_TEST_DATABASE_URL="postgres://postgres:postgres@localhost:5433/postgres"
npx.cmd vitest run tests/task-d.db.test.js
npm.cmd test
npm.cmd run build
```
Nếu container đã tồn tại và đang dừng, dùng docker start cinema-d-test-db. Test tự tạo schema riêng và xóa schema đó. CI Task D cấp PostgreSQL và đặt biến trên. Không đặt biến thì bộ DB test bị skip; không tính skip là đạt.

### 5.3 E2E riêng (cần cả stack, lịch chiếu còn ít nhất 3 giờ)
```powershell
npx.cmd playwright install chromium
npx.cmd playwright test --config=playwright.d.config.js --headed
```
E2E tạo/hủy vé dùng dữ liệu demo; chạy riêng với E2E của C để tránh giới hạn request chung. Test bỏ qua nếu không có suất thích hợp.

## 6. Demo video / checklist
1. Guest chọn ghế, chọn combo, điền email riêng để dễ tìm Mailpit.
2. D01: mô phỏng thất bại, vẫn chờ thanh toán; thử lại thành công; kiểm mã đặt chỗ.
3. D05: mở Mailpit, tìm email, tải attachment QR PNG; kiểm mã trong thư trùng mã đặt chỗ.
4. D02: tra cứu bằng mã, thử hủy guest với sai email, rồi đúng email trên suất còn ≥2 giờ; xem trạng thái hủy và ghế khả dụng lại. Dùng đơn khác cho check-in.
5. D03: tạo suất demo bắt đầu khoảng 15 phút tới bằng admin API; đặt vé, đăng nhập Staff và chọn suất ở danh sách khán giả; soát mã QR/mã vé; kiểm lần thứ hai bị chặn. UI nhận nội dung QR từ máy quét/nhập mã; chưa tích hợp camera scanner.
6. D04: đăng nhập manager/admin, lọc phim/rạp/ngày; đối chiếu số ghế/đơn/doanh thu trước và sau hủy; staff không thấy dashboard.
7. D06: chạy đo hiệu năng, ghi kết quả thực tế và ảnh chụp màn hình; cập nhật báo cáo, contribution report và video có caption task tương ứng.

## 7. Đo CSR/SSR và Lighthouse (D06)

```powershell
$env:MEASURE_RUNS="5"
node scripts/measure-csr-ssr.mjs
```

Script sử dụng Chromium Playwright, chọn cùng phim từ API, 5 lần mỗi route, browser context mới, xen kẽ thứ tự. Thống kê median TTFB, DOMContentLoaded, title visible và số resource tại thời điểm title xuất hiện. SSR là trang chia sẻ chỉ chứa tóm tắt, CSR nhiều tương tác và danh sách suất; không kết luận SSR nhanh hơn tương đương toàn chức năng. Lưu stdout thực tế vào báo cáo. Dùng Chrome DevTools > Lighthouse trên 2 URL tương ứng, cùng kiểu desktop/mobile, chế độ cache/throttling, ghi 3 lần và median. Đo trên bản deploy hoặc production build nếu được; không trộn Vite dev với production.

## 8. Kết quả đã xác minh trong môi trường bàn giao

- Native test: 44/44 đạt (25 baseline + 19 test D).
- Node syntax check các file JS/MJS trong project: đạt.
- Chưa chạy npm build, Vitest DB, E2E, Lighthouse hoặc đo CSR/SSR: môi trường bàn giao không có Docker và npm cache thiếu dependency. Chưa có số coverage D; các test DB/E2E mới là mã kiểm thử chờ chạy.
- SMTP: idempotency dựa trên email ID và Message-ID cố định, nhưng SMTP không có giao dịch phân tán; chết sau khi SMTP nhận mail trước DB commit vẫn có khả năng gửi trùng. Payment worker retry liên tục; cần giám sát và thử lỗi service thực tế trước nộp.
- Không cung cấp PDF/video/playlist hoặc số liệu chưa đo. Nhóm cần ghi bằng chứng thật rồi hoàn thiện Contribution Report.

## 9. Tích hợp với A/B/C
- A: giữ thay đổi auth, log và cookie; áp dụng phần EdDSA/HMAC của D vào phiên bản server.js sau merge; thống nhất rate limiter để không dùng chung một bộ đếm quá chặt.
- A/B: OperationsD là phần vận hành. Giữ Admin (B) và UserAdmin (A) trong wrapper operations.jsx, không ghi đè toàn file nếu họ đã sửa.
- B: migration bảng giá thuộc B/C; không thay đổi booking-seats.js. Nếu thêm cột ghế ngừng hoạt động, thống nhất mẫu tính công suất.
- C: giữ DTO tạo booking, hợp đồng hold, seat_claims và idempotency checkout. API pay/cancel thêm trường trạng thái, không đổi request của C.
- vitest.config.js: giữ tất cả test của A/B/C, bổ sung tests/task-d.db.test.js. Không ghi đè lockfile hoặc package.json.
