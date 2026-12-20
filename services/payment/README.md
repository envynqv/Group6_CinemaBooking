# Cinema Payment
Thanh toán giả lập, không thu tiền thật. Core gửi giá đã chốt; payment không tự tính lại.
- POST /internal/payments: API key, bookingId = idempotencyKey, callback URL đã cấu hình.
- POST /internal/refunds: API key, bookingId.
- HMAC webhook: timestamp.eventId.rawBody, cửa sổ 5 phút.
- Trạng thái nội bộ: open/failed → pay_pending → paid hoặc voided; paid → refund_pending → refunded hoặc paid nếu Core từ chối.
- Trạng thái pending lưu trước khi gọi Core; worker retry mỗi 5 giây, event ID success/refund ổn định, không tạo lượt thanh toán mới.
- Khởi động: npm run start -w @cinema/payment (DATABASE_URL, CORE_URL, SERVICE_API_KEY, WEBHOOK_SECRET).
Xem docs/TASK-D.md để chạy test và giới hạn.
