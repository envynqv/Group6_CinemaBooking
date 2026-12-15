# Đặt vé và giữ ghế

Core quản lý `showtimes`, `seats`, `holds`, `seat_claims`, `combos` và `bookings` cho luồng đặt vé. Khách đã đăng nhập gửi Bearer token. Khách vãng lai dùng `x-guest-token` của trình duyệt. Mã giữ ghế tự nó không cấp quyền truy cập.

| Endpoint | Kết quả và các trường hợp lỗi chính |
| --- | --- |
| `GET /showtimes/:id/seats` | Sơ đồ, trạng thái và giá ghế. Trả 404 nếu suất không tồn tại. |
| `POST /holds` | Trả 201 cùng `id` và `expiresAt`. Ghế đã được giữ/bán hoặc suất đã đóng trả 409. Ghế sai phòng trả 422. Vượt hai lượt giữ đang hoạt động trả 429. |
| `DELETE /holds/:id` | Chủ lượt giữ trả ghế để đổi lựa chọn. Gửi lại yêu cầu trả ghế đã nhả vẫn trả 200. Lượt giữ của người khác trả 404. Booking đã tạo trả 409 và giữ nguyên ghế. |
| `POST /bookings` | Tạo booking chờ thanh toán từ một lượt giữ hợp lệ. Retry cùng lượt giữ trả cùng booking khi vẫn còn hạn hoặc đã xác nhận. Hết hạn, đóng bán hoặc tổng tiền thay đổi trả 409. Combo trùng hoặc sai trả 422. |

Lượt giữ tối đa 5 phút và kết thúc muộn nhất lúc suất chiếu bắt đầu. Booking chờ thanh toán còn hạn chiếm quota. Ghế đã bán giữ trạng thái `sold` và không chiếm quota. Core tính tiền từ ghế và combo hiện tại. `expectedAmount` chỉ là số tiền đã hiển thị để kiểm tra thay đổi giá. Tổng tiền và item của booking được lưu để chuyển sang thanh toán.

## Hợp đồng giá B04 / C03 đề xuất

Checkout đọc `showtimes.base_price` hiện có và nhận cấu hình theo suất qua giá trị JSON `showtimes.pricing` nếu B04 cung cấp trường đó. `showtimePricing` trong `@cinema/shared` mô tả ba phần `seatSurcharges`, `formatSurcharges` và `timeSurcharges`. Ví dụ dữ liệu cấu hình:

```json
{
  "seatSurcharges": {"regular": 0, "vip": 25000, "couple": 80000},
  "formatSurcharges": {"2D": 0, "3D": 30000, "IMAX": 60000},
  "timeSurcharges": [{"fromHour": 18, "toHour": 24, "amount": 10000}]
}
```

Phụ trội là số nguyên VND. Khung giờ theo Asia/Ho_Chi_Minh, gồm mốc đầu và kết thúc ngay trước mốc cuối. Khung qua nửa đêm có thể dùng `22 → 2`. Mỗi giờ thuộc tối đa một khung. Khi chưa có cấu hình thì dùng quy tắc giá demo hiện tại. B04 cần chốt cách lưu và áp dụng cấu hình trước khi nghiệm thu bảng giá quản trị. Integration test tạo trường cấu hình trong schema test để kiểm tra phía booking.

## Chạy kiểm thử

```powershell
npm ci
npm test -- tests/unit.test.js tests/booking.component.test.jsx
$env:BOOKING_TEST_DATABASE_URL = 'postgresql://user:password@localhost:5432/cinema_booking_test'
npm test -- tests/booking.db.test.js
npm run build
```

Dùng database thử nghiệm. Bộ test booking tạo một schema riêng, chạy migration core và dọn schema đó sau khi kiểm thử. Để đo bao phủ thật khi chạy API trong Vitest, đặt biến database như trên và chạy `npm test -- --coverage`. Ngưỡng 60% áp dụng toàn Core API, cùng các module của nhóm.
