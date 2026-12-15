# Kiến trúc và hợp đồng tích hợp

## 1. SOA

```mermaid
flowchart LR
    WEB[React SPA] -->|REST JSON| API[Core Express]
    API --> COREDB[(cinema_core)]
    API -->|API key| PAY[Payment Express]
    PAY --> PAYDB[(cinema_payment)]
    PAY -->|HMAC timestamp eventId| API
    API -->|API key + Ed25519 JWT| NOTIFY[Notification Express]
    NOTIFY --> NDB[(cinema_notification)]
    NOTIFY --> MAIL[Mailpit SMTP]
```

Mỗi dịch vụ chỉ truy vấn database của mình. PostgreSQL dùng chung một server local nhưng 3 database riêng. Không chia sẻ bảng giữa services. Express route đăng ký trong module chức năng; chưa tách rõ controller/repository toàn diện (cần refactor theo MVC).

## 2. ERD core

```mermaid
erDiagram
  CINEMAS ||--o{ ROOMS : contains
  CINEMAS ||--o{ USERS : assigns
  ROOMS ||--o{ SEATS : contains
  ROOMS ||--o{ SHOWTIMES : schedules
  GENRES ||--o{ MOVIES : classifies
  MOVIES ||--o{ SHOWTIMES : screens
  SHOWTIMES ||--o{ HOLDS : reserves
  SHOWTIMES ||--o{ BOOKINGS : receives
  HOLDS ||--o{ SEAT_CLAIMS : holds
  SEATS ||--o{ SEAT_CLAIMS : reserves
  HOLDS ||--o| BOOKINGS : becomes
  USERS o|--o{ BOOKINGS : owns
  BOOKINGS o|--o{ SEAT_CLAIMS : confirms
  USERS ||--o{ REFRESH_TOKENS : authenticates
```

`seat_claims` có PK (showtime_id, seat_id) chống bán trùng. Tạo hold trong transaction, khóa theo chủ giữ ghế để giới hạn lượt giữ trên nhiều suất và khóa hàng showtime trước khi cấp ghế. Đổi ghế và tạo booking cùng khóa hàng hold. `bookings.hold_id` là UNIQUE để chống tạo booking trùng. Giá tính trên dữ liệu DB và các item lưu vào JSONB tại thời điểm đặt chỗ. `webhook_events.id` UNIQUE để xử lý trùng. `notification_outbox` ghi cùng transaction xác nhận booking và worker retry gửi mail. Đây là nền tảng, chưa bảo đảm exactly-once SMTP, chưa có cơ chế đối soát thanh toán bền vững khi crash giữa hai DB.

## 3. Hợp đồng C–D (theo Excel)

Core sở hữu trạng thái booking. POST `/internal/payments`: `bookingId, bookingCode, amount, currency, holdExpiresAt, customerEmail, items, idempotencyKey, callbackUrl`; thêm `outcome` để mô phỏng kết quả. Payment không tự tính lại giá. Idempotency key là bookingId, callback URL phải khớp cấu hình Core. HMAC SHA256 ký chuỗi `timestamp.eventId.rawBody`; cho phép lệch tối đa 5 phút. Payment gửi `payment.succeeded`, `payment.failed`, `refund.succeeded` tới `/internal/payment-webhook`. Sự kiện success/refund có ID cố định; retry failure là một lần thử mới.

```mermaid
stateDiagram-v2
    [*] --> pending_payment
    pending_payment --> pending_payment: payment.failed / thử lại
    pending_payment --> confirmed: payment.succeeded hợp lệ
    pending_payment --> expired: hold hết hạn
    confirmed --> cancelled: refund.succeeded
```

Khi hết hạn, Core nhả ghế; Payment từ chối phiên quá hạn. Cần bổ sung job chủ động đóng phiên hết hạn tại Payment, retry/đối soát khi webhook gặp lỗi, và kiểm thử race condition thật. Core gửi email sau khi xác nhận bằng outbox (điều chỉnh triển khai so với đề xuất Excel: D phát triển notification, nhưng Core quyết định thời điểm email dựa trên commit thành công). Chính sách hủy kiểm ở Core trước khi gọi D, và kiểm lại khi nhận refund; D xử lý mô phỏng hoàn tiền. Cần chốt lại quyền kiểm chính sách và điều phối hoàn tiền với nhóm.

## 4. State front-end

- URL: search, rạp, định dạng, ngày, giờ, route IDs.
- TanStack Query: dữ liệu phim, suất, ghế polling 3 giây, booking, báo cáo.
- Context + reducer: showtimeId, seats, hold, combos; UI dispatch action, reducer trả state mới.
- AuthContext: user/session; access token giữ bộ nhớ JS; refresh cookie HttpOnly.
- Local state: lỗi, loading, countdown, input tra cứu. React Hook Form và Zod quản lý dữ liệu liên hệ ở checkout và dữ liệu đăng nhập.
- Guest token ngẫu nhiên trong localStorage dùng để chứng minh sở hữu booking trong cùng trình duyệt, không phải access token.

### Luồng giao diện đặt vé

```text
Layout
├── /movies/:id → Movie → chọn suất chiếu
├── /book/:id → Book → BookingPage
│   ├── SeatMap
│   ├── Chọn số lượng combo
│   └── CheckoutContact
├── /payment/:id → Payment
└── /lookup → Lookup
```

`BookingPage` dispatch lựa chọn ghế và combo vào reducer qua Context. API trả ID và thời hạn giữ ghế. Context lưu giữ ghế; TanStack Query cập nhật sơ đồ mỗi 3 giây. Khi đổi ghế, giao diện trả lượt giữ, tải lại sơ đồ và giữ form liên hệ cùng các combo đang chọn. Khi server báo tổng tiền đã đổi, giao diện lấy lại giá và để khách kiểm tra trước khi gửi lại. Trang chọn ghế, thanh toán và tra cứu tải theo route. Xem [API và hướng dẫn kiểm thử booking](../services/api/BOOKING.md).

## 5. Bảo mật S2S

| Cơ chế | Nơi dùng | Đặc điểm |
|---|---|---|
| API key | Core → Payment/Notification | Khóa ngẫu nhiên, so sánh timing-safe; cần xoay vòng khi lộ |
| HMAC | Payment → Core webhook | Bảo toàn nội dung, timestamp, event ID chống replay |
| Ed25519 JWT | Core → Notification | Ký bất đối xứng, aud/scope/iss, TTL 60 giây, private key không cần chia sẻ |

Cần triển khai TLS, tách secret per-service, kiểm thử âm và đánh giá bảo mật trước khi dùng ngoài demo.
