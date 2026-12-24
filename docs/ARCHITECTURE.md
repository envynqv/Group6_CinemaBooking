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
  CINEMAS o|--o{ USERS : assigns
  ROOMS ||--o{ SEATS : contains
  ROOMS ||--o{ SHOWTIMES : schedules
  GENRES o|--o{ MOVIES : classifies
  MOVIES ||--o{ SHOWTIMES : screens
  SHOWTIMES ||--o{ HOLDS : reserves
  SHOWTIMES ||--o{ BOOKINGS : receives
  SHOWTIMES ||--o{ SEAT_CLAIMS : tracks
  HOLDS ||--o{ SEAT_CLAIMS : holds
  SEATS ||--o{ SEAT_CLAIMS : reserves
  HOLDS ||--o| BOOKINGS : becomes
  USERS o|--o{ BOOKINGS : owns
  BOOKINGS o|--o{ SEAT_CLAIMS : confirms
  USERS ||--o{ REFRESH_TOKENS : authenticates

  CINEMAS {
    uuid id PK
    text name
    text address
  }
  ROOMS {
    uuid id PK
    uuid cinema_id FK
    text name
  }
  SEATS {
    uuid id PK
    uuid room_id FK
    text row_label
    int number
    text type
  }
  GENRES {
    uuid id PK
    text name UK
  }
  MOVIES {
    uuid id PK
    text title
    text description
    uuid genre_id FK
    int duration
    text poster
  }
  SHOWTIMES {
    uuid id PK
    uuid movie_id FK
    uuid room_id FK
    timestamptz starts_at
    timestamptz ends_at
    text format
    text status
    int base_price
  }
  USERS {
    uuid id PK
    text email UK
    text name
    text password_hash
    text role
    uuid cinema_id FK
    boolean verified
    boolean locked
    text verification_hash
    timestamptz verification_expires
  }
  REFRESH_TOKENS {
    text token_hash PK
    uuid user_id FK
    uuid family
    timestamptz expires_at
    boolean used
    boolean revoked
  }
  COMBOS {
    uuid id PK
    text name
    int price
  }
  HOLDS {
    uuid id PK
    uuid showtime_id FK
    text owner
    timestamptz expires_at
  }
  BOOKINGS {
    uuid id PK
    text code UK
    uuid showtime_id FK
    uuid hold_id FK
    uuid user_id FK
    text owner
    jsonb contact
    jsonb items
    int amount
    text status
    timestamptz expires_at
    timestamptz created_at
    timestamptz checked_in_at
  }
  SEAT_CLAIMS {
    uuid showtime_id PK
    uuid seat_id PK
    uuid hold_id FK
    uuid booking_id FK
    text status
    timestamptz expires_at
  }
  WEBHOOK_EVENTS {
    text id PK
    timestamptz received_at
  }
  NOTIFICATION_OUTBOX {
    uuid id PK
    jsonb payload
    timestamptz sent_at
  }
  PRICING_RULES {
    uuid id PK
    text code UK
    text category
    text label
    int amount
    boolean enabled
    int from_hour
    int to_hour
  }
```

`seat_claims` có PK `(showtime_id, seat_id)` chống bán trùng. `bookings.hold_id` là UNIQUE để một hold chỉ tạo tối đa một booking. `rooms` có UNIQUE `(cinema_id, name)`, `seats` có UNIQUE `(room_id, row_label, number)`, `genres.name`, `users.email`, `bookings.code` và `pricing_rules.code` đều UNIQUE. `pricing_rules` không có FK; `category` chỉ nhận `seat`, `format`, `time`, và chỉ loại `time` được đặt `from_hour`/`to_hour` khác nhau. Các quan hệ có thể rỗng: `movies.genre_id`, `users.cinema_id`, `bookings.user_id` và `seat_claims.booking_id`.

Các index hiện được tạo trong migration core:

| Index | Bảng/cột | Mục đích / điều kiện |
|---|---|---|
| `showtime_room_time` | `showtimes(room_id, starts_at, ends_at)` | Kiểm tra lịch phòng chồng lấn |
| `showtime_movie_time` | `showtimes(movie_id, starts_at)` | Lịch chiếu theo phim |
| `refresh_family` | `refresh_tokens(family)` | Thu hồi token theo family |
| `claim_expiry` | `seat_claims(expires_at)` | Partial index `WHERE status='held'` |
| `movies_title_order_idx` | `movies(title, id)` | Thứ tự / phân trang danh sách phim |
| `movies_title_trgm_idx` | GIN `movies(title gin_trgm_ops)` | Tìm kiếm tiêu đề `ILIKE` |
| `movies_genre_title_idx` | `movies(genre_id, title, id)` | Partial index khi `genre_id IS NOT NULL` |
| `rooms_cinema_id_idx` | `rooms(cinema_id)` | Lọc phòng theo rạp |
| `showtime_public_start_idx` | `showtimes(starts_at)` | Partial index khi `status='on_sale'` |
| `showtime_public_format_start_idx` | `showtimes(format, starts_at)` | Lọc định dạng và thời gian, chỉ suất đang mở bán |
| `showtime_public_date_idx` | Ngày của `starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh'` | Partial index cho bộ lọc ngày, chỉ suất đang mở bán |
| `showtime_public_hour_idx` | Giờ của `starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh'` | Partial index cho bộ lọc giờ, chỉ suất đang mở bán |

Tạo hold trong transaction, khóa theo chủ giữ ghế để giới hạn lượt giữ trên nhiều suất và khóa hàng showtime trước khi cấp ghế. Đổi ghế và tạo booking cùng khóa hàng hold. Giá và các item booking được lưu thành JSONB tại thời điểm đặt chỗ. `webhook_events.id` là PK để xử lý trùng. `notification_outbox` ghi cùng transaction xác nhận booking và worker retry gửi mail. Đây là nền tảng, chưa bảo đảm exactly-once SMTP, chưa có cơ chế đối soát thanh toán bền vững khi crash giữa hai DB.

### OpenAPI của Catalog (B)

Đặc tả chạy cùng Core tại `/openapi.json` (Swagger UI: `/docs`). Request body, query và params được sinh từ schema Zod trong `services/api/src/catalog.js`; response JSON được khai báo theo từng route. Các mã lỗi dùng body `{ "message": string, "issues"?: [{ "path": (string | number)[], "message": string }] }`:

| Mã | Ý nghĩa |
|---|---|
| `400` | Request không parse được (ví dụ JSON lỗi cú pháp) |
| `401` / `403` | Chưa xác thực / không đủ quyền |
| `404` | Không tìm thấy đối tượng hoặc phòng ngoài phạm vi rạp |
| `409` | Trùng mã, lịch phòng bị giao nhau, hoặc dữ liệu đang được sử dụng |
| `422` | Payload không đúng schema hoặc quy tắc miền |

| Endpoint | Quyền | Request chính | Response thành công |
|---|---|---|---|
| `GET /movies` | Công khai | `page`, `pageSize`, `q`, `genreId` | `{items, total, page, pageSize}` |
| `GET /movies/{id}` | Công khai | UUID path | Một phim |
| `GET /showtimes` | Công khai | `page`, `pageSize`, `q`, `cinemaId`, `movieId`, `format`, `date` (`YYYY-MM-DD` theo giờ VN), `hour` (0–23) | `{items, total, page, pageSize}`; item kèm `title`, `room`, `cinema`, `cinema_id` |
| `GET /cinemas`, `/genres`, `/rooms`, `/seats`, `/combos` | Công khai, trừ phòng cần manager/admin và ghế cần admin | Phân trang `page`, `pageSize` | Mảng bản ghi |
| `POST /cinemas`, `/genres`, `/rooms`, `/movies`, `/seats`, `/combos` | Admin | Trường tạo theo resource; phim dùng `title`, `description`, `genre_id?`, `duration`, `poster?` | `201`, bản ghi vừa tạo |
| `PATCH /{resource}/{id}`, `DELETE /{resource}/{id}` | Admin | Bản ghi cập nhật một phần / UUID path | Bản ghi cập nhật / `{ok:true}` |
| `GET /rooms/{id}/seats` | Admin | UUID phòng | `{room, seats:[..., sold, held]}` |
| `PUT /rooms/{id}/seats` | Admin | `{seats:[{id?, row_label, number, type}]}`; 1–400 ghế | `{seats}` sau đồng bộ; `409` nếu ghế đã bán/đang giữ hoặc mã trùng |
| `POST /showtimes` | Admin, manager, staff | `{movie_id, room_id, starts_at, ends_at?, format, base_price}` | `201`, suất ở trạng thái `draft`; `404` phim/phòng không hợp lệ, `409` lịch phòng trùng |
| `GET /operations/showtimes` | Admin, manager, staff | Không có | Mảng suất chiếu; manager/staff bị giới hạn theo rạp |
| `PATCH /showtimes/{id}` | Admin, manager, staff | Một phần `{movie_id, room_id, starts_at, ends_at, format, base_price}` | Suất đã cập nhật; `409` nếu không còn là draft hoặc trùng lịch |
| `DELETE /showtimes/{id}` | Admin, manager, staff | UUID path | `{ok:true}`; `409` nếu suất đã bắt đầu, có booking/vé bán hoặc hold |
| `PATCH /showtimes/{id}/status` | Admin, manager, staff | `{status: on_sale \| started \| completed}` | `{ok:true}`; `409` nếu sai thứ tự trạng thái |
| `GET /pricing-rules` | Admin | Không có | Mảng quy tắc giá |
| `POST /pricing-rules` | Admin | `{code, category, label, amount, enabled, from_hour, to_hour}` | `201`, quy tắc vừa tạo; `409` nếu `code` đã tồn tại |
| `PATCH /pricing-rules/{id}` | Admin | Bất kỳ tập hợp con các trường trên | Quy tắc đã cập nhật; `404` nếu không tồn tại, `409` nếu trùng `code`, `422` nếu tổ hợp khung giờ không hợp lệ |
| `DELETE /pricing-rules/{id}` | Admin | UUID path | `{ok:true}`; `404` nếu không tồn tại |

Lỗi xác thực quyền nằm trên cùng endpoint và có thể trả `401`/`403`. Phân trang của các list endpoint dùng `page` (mặc định 1) và `pageSize` (mặc định theo schema, giới hạn tối đa 100).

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
