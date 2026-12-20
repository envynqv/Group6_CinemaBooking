# Cinema Notification
POST /internal/email nhận ID email, địa chỉ, subject, text và QR tùy chọn. Yêu cầu API key + JWT EdDSA (issuer cinema-core, audience cinema-notification, scope email:send, iat và exp).
- Tạo ảnh QR PNG đính kèm, mã đặt chỗ trùng nội dung QR.
- Cùng ID đã gửi được xử lý idempotent ở DB; Message-ID cố định.
- Core giữ notification_outbox, retry khi gửi thất bại.
- SMTP local: Mailpit 1025 / UI 8025. Production có thể cấu hình SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_SECURE, SMTP_FROM; test nhà cung cấp thực tế trước khi công bố.
- Khởi động: npm run start -w @cinema/notification.
Xem docs/TASK-D.md để kiểm thử. SMTP không thể bảo đảm exactly-once nếu tiến trình chết sau khi máy chủ SMTP nhận thư nhưng trước khi DB commit.
