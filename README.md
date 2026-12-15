# CINEMA. — Cinema Ticket Booking System

Bản triển khai nền tảng cho đồ án 5 tuần (4 thành viên, 160 giờ), dựa trên đề bài và Excel `Ke_hoach_5_tuan_Cinema_Booking (1).xlsx`.

**Trạng thái:** mã nguồn MVP, chưa xác nhận chạy toàn bộ bằng Docker/DB thật. Không phải bản đã nghiệm thu. Không đưa dữ liệu cá nhân thật hoặc khóa production vào bản demo.

## 1. Chạy trên Windows / VS Code

Cài Node.js 22 LTS, Docker Desktop (WSL2) và Git. Mở thư mục `cinema-booking` trong VS Code, mở Terminal PowerShell:

```powershell
node scripts/setup-env.mjs
docker compose up --build
```

Script tạo `.env` với các khóa ngẫu nhiên, bao gồm cặp Ed25519. Không commit `.env`. Đợi 3 API khởi động và kết nối PostgreSQL. Truy cập:

| Thành phần | URL local |
|---|---|
| React SPA | http://localhost:5173 |
| Swagger Core | http://localhost:3000/docs |
| Swagger Payment | http://localhost:3001/docs |
| Swagger Notification | http://localhost:3002/docs |
| Mailpit | http://localhost:8025 |

API health: `/health`; tài liệu JSON: `/openapi.json`. Docker khởi tạo 3 database độc lập, các service tự tạo bảng nếu chưa có và Core tự seed dữ liệu. Seed được tạo cho ba ngày sau ngày khởi động lần đầu. Nếu suất chiếu seed đã qua, hãy tạo suất mới hoặc reset DB demo.

Tài khoản demo (mật khẩu mặc định do script thiết lập: `DemoCinema!2026`):

| Vai trò | Email |
|---|---|
| Admin | admin@cinema.test |
| Manager | manager@cinema.test |
| Staff | staff@cinema.test |
| Customer | customer@cinema.test |
| Guest | Không cần đăng nhập |

Dừng: `Ctrl+C`, sau đó `docker compose down`. Chỉ trên môi trường demo, nếu cần xóa toàn bộ dữ liệu để tạo lại: `docker compose down -v` (mất dữ liệu).

## 2. Kịch bản demo

1. Guest: trang chủ → chọn suất → chọn ghế → giữ ghế 5 phút → chọn combo → nhập thông tin → thanh toán giả lập → xem mã đặt chỗ → email QR trong Mailpit.
2. Thử thanh toán thất bại rồi thành công; ghế được giữ đến khi hết hạn, không tự nhả ngay khi thanh toán thất bại (theo sheet Hợp đồng C-D).
3. Tra cứu mã đặt chỗ; hủy vé guest bằng mã + email trước giờ chiếu ít nhất 2 giờ; customer hủy trong trang chi tiết thuộc tài khoản mình.
4. Đăng ký → Mailpit → nhập mã xác thực → đăng nhập → đặt vé → lịch sử.
5. Admin: tạo danh mục ở trang vận hành (form JSON kỹ thuật) hoặc Swagger. Manager chuyển trạng thái suất chiếu và xem thống kê rạp. Staff nhập mã QR/mã đặt chỗ để check-in (từ 30 phút trước giờ chiếu đến hết suất, không check-in trùng).

## 3. Cấu trúc

```
apps/web/                  React, Vite, Router, Query, Context/reducer
packages/shared/           Zod, tính giá, reducer, HMAC, HTTP/OpenAPI
services/api/src/          Core API: auth, catalog, booking, schema/seed
services/payment/src/      Thanh toán và hoàn tiền giả lập
services/notification/src/ Email + QR
infra/                     Khởi tạo database
scripts/                   Tạo cấu hình local
 tests/                    Native, Vitest, Supertest, Playwright
 docs/                     Kiến trúc, hợp đồng, checklist
.github/workflows/         CI dự kiến
```

## 4. Kiểm thử

Không cần cài dependency để chạy kiểm thử thuần:

```powershell
node --test tests/native.test.mjs
```

Cài dependency khi máy có Internet (tạo `package-lock.json`, commit lockfile):

```powershell
npm install
npm test
npm run build
npx playwright install chromium
```

Khi Docker Compose đang chạy trên DB demo riêng:

```powershell
$env:RUN_INTEGRATION="1"
npm test
npx playwright test
```

Bộ test integration tạo giữ ghế/đặt chỗ, không chạy trên dữ liệu thật. Chạy `npx vitest run --coverage` để xem độ bao phủ, không được khai báo đạt 60% nếu chưa đo. CI đã được viết nhưng chưa thực thi; cần điều chỉnh theo kết quả thực tế và mở rộng tests theo đề bài.

## 5. Phân công theo Excel

- A: `auth.js`, `index.js` của API, `context.jsx`, `account.jsx`, Docker, CI, security.
- B: `db.js`, `catalog.js`, `public.jsx`, quản trị danh mục, lịch chiếu.
- C: `booking.js`, `booking.jsx` (Book/SeatMap), `shared/domain.js`, checkout.
- D: payment/notification, Payment/Lookup, operations, email, QR, thống kê, SSR.

Các thành viên nên tạo nhánh `feature/auth`, `feature/catalog`, `feature/booking`, `feature/payment` từ main, tự kiểm tra và tạo PR thật. Không tạo lịch sử commit giả. Xem `docs/REQUIREMENTS.md` và `docs/ARCHITECTURE.md` để tiếp tục theo từng tuần.

## 6. Giới hạn và quyết định thiết kế

- Sử dụng React Router 7 Data Router làm lựa chọn nền tảng; đề ghi Router 8, chưa xác minh phiên bản đó. Cần hỏi GV nếu bắt buộc đúng phiên bản. Tailwind 4 và component tự viết theo mô hình shadcn, chưa cài bộ component shadcn chính thức.
- Giá phụ trội VIP 25.000, đôi 80.000, 3D 30.000, IMAX 60.000, từ 18h thêm 10.000 VND; là giả định demo, chưa phải bảng giá cấu hình đủ. Giữ ghế 5 phút, hủy trước 2 giờ, check-in trong khoảng đã nêu. Ghế đôi là một đơn vị đặt vé (cần thống nhất sức chứa).
- SSR dùng Express tạo HTML an toàn cho trang chia sẻ phim, không dùng framework full stack. Chưa đo so sánh CSR/SSR.
- Refresh cookie Secure=false chỉ dành local HTTP; production cần HTTPS, cùng site và cấu hình origin/cookie đúng. Secret cần được tách và quản trị theo service khi triển khai thật. Không log secrets.
- Các phần còn thiếu/đang ở mức MVP: full UI CRUD/seat editor, quản lý bảng giá, mật khẩu/phiên nâng cao, phân trang UI hoàn chỉnh, quản lý user/booking đầy đủ, thống kê lấp đầy/chi tiết thời gian, tài liệu OpenAPI response đầy đủ, Knex migration versioned, kiểm thử độ phủ & tải, kiểm tra WCAG, cloud deployment và báo cáo/video thật. Xem checklist chi tiết.
- Chưa có lockfile vì dependency không có trong cache và môi trường không có Internet/Docker. Node syntax check không thay cho chạy build, test API/DB, hoặc audit bảo mật.
