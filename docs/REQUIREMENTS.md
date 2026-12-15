# Đối chiếu đề bài và kế hoạch 5 tuần

Trạng thái `Có mã` chỉ có nghĩa là đã viết code, chưa xác nhận hoạt động end-to-end. `Một phần` là chưa đủ rubric. `Chưa` là chưa triển khai/đo/kiểm chứng.

| Mảng | Nội dung | Trạng thái |
|---|---|---|
| A | Monorepo, Compose, health, CI, seed vai trò | Có mã, chưa chạy Compose/CI |
| A | Đăng ký, xác thực email, JWT, refresh xoay vòng, logout | Có mã, chưa test DB |
| A | RBAC, giới hạn manager/staff theo rạp, IDOR booking | Một phần, cần rà mọi endpoint |
| A | Hồ sơ, lịch sử, quản lý user | Một phần: API hồ sơ/khóa user, UI lịch sử; chưa đổi/reset mật khẩu, UI user admin |
| B | CRUD phim, thể loại, rạp, phòng, ghế, combo | Có API, UI admin kỹ thuật chỉ tạo/xem |
| B | Tìm kiếm, autocomplete, lọc ngày/giờ/rạp/format | Có mã, phân trang server (UI cần bổ sung) |
| B | Suất chiếu và chống trùng phòng | Có API tạo và chuyển trạng thái; UI tạo/sửa/xóa chưa đủ |
| B | Bảng giá cấu hình, editor sơ đồ ghế | Một phần: base_price, phụ trội cố định, API ghế; chưa editor |
| C | SeatMap, polling, giữ 5 phút, transaction, chống trùng | Có mã; chưa kiểm chứng concurrent DB |
| C | Tính giá server, combo, guest/customer checkout | Có mã |
| C | Context/reducer, form Zod | Có mã |
| D | Payment giả lập, HMAC, idempotency, Ed25519 | Có mã; cần test/đối soát và xử lý crash |
| D | Hủy/hoàn tiền, lookup, QR email, check-in | Có mã; cần kiểm thử đầy đủ |
| D | Dashboard và SSR | Một phần: doanh thu theo phim/rạp; SSR HTML; thiếu lấp đầy/time filter |
| Chung | OpenAPI từ Zod | Có mã; request schemas, response mô tả sơ bộ; bổ sung DTO/status chuẩn |
| Chung | HTML/CSS, Tailwind, responsive | Có mã; chưa đo 360/768/1280, chưa shadcn/ui chính thức |
| Chung | Unit test | 25 native test đã chạy; Vitest có mã chưa chạy |
| Chung | Integration, E2E | Mẫu Supertest, Playwright; chưa chạy/bao phủ hết luồng |
| Chung | React Testing Library | Chưa |
| Chung | Coverage core >=60% | Chưa đo, chưa có chứng cứ đạt |
| Chung | npm audit, security checklist, EXPLAIN ANALYZE, Lighthouse | Chưa chạy |
| Chung | Docker Compose thật, cloud public URL, report PDF/video | Chưa xác nhận triển khai; chưa tạo PDF/video |

## Mốc thực hiện theo Excel

| Tuần | Mốc | Việc ưu tiên tiếp theo |
|---|---|---|
| 1 | Compose, DB seed, hợp đồng C-D, OpenAPI | Chạy setup; sửa lỗi dependency/build/Swagger; thống nhất ERD và chính sách, chốt lockfile |
| 2 | Auth, API danh mục, giữ ghế, payment/email chạy riêng | Test từng service, xác thực mail, test xung đột hold |
| 3 | Tính năng có UI, nối C-D | Hoàn thiện UI admin, room builder, checkout, các API còn thiếu |
| 4 | 5 luồng chạy trọn vẹn trên triển khai | Test E2E, security, concurrency, coverage, cloud staging |
| 5 | Báo cáo, dashboard/SSR, demo | Đo hiệu năng, bổ sung chỉ số và báo cáo, video <=15 phút, nộp URL |

## Checklist kiểm thử bảo mật cần ghi kết quả thật

- [ ] JWT payload bị sửa, hết hạn, alg none → 401.
- [ ] Refresh cũ bị dùng lại → 401, thu hồi token family; kiểm tra access token còn sống và xử lý theo yêu cầu.
- [ ] Customer gọi API quản trị → 403; manager A truy cập rạp B → 404/403; booking khác chủ → 404.
- [ ] SQL injection trên q/sort, XSS dữ liệu nhập, SSR/email escape.
- [ ] Origin lạ/refresh cross-origin bị chặn; kiểm tra CORS credentials.
- [ ] Rate limit → 429, body quá lớn → 413, pageSize >100 → 422.
- [ ] HMAC sai/quá 5 phút → 401, event trùng không áp dụng hai lần.
- [ ] Ed25519 sai aud/scope hoặc hết hạn → 401.
- [ ] Không lộ password_hash/token_hash/stack trace/secrets trong log hay bundle.
- [ ] npm audit, rà lịch sử Git, scan dist.

## Báo cáo cần bổ sung (theo mục 4.1)

User stories/use cases; SOA và so sánh CSR/SSR đo được; ERD, ràng buộc, index; OpenAPI; cây route, component và Flux; ảnh desktop/mobile; kiểm thử, coverage, bảo mật; EXPLAIN ANALYZE, Lighthouse; thống kê commit/PR thật, bài học kinh nghiệm. Không tự điền số liệu chưa đo.
