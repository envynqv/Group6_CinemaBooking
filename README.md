# CINEMA. — Cinema Ticket Booking System
**Trạng thái:** MVP đang hoàn thiện và nghiệm thu. Website đã được chạy local theo thông tin của nhóm; kết quả kiểm thử toàn hệ thống, coverage và triển khai cloud cần được cập nhật sau khi xác minh. Không đưa dữ liệu cá nhân thật hoặc khóa production vào bản demo.

- Mã nhóm: Nhóm 06
- Môn học: Phát triển Ứng dụng Web

| Thành viên | MSSV | GitHub | Phạm vi phụ trách |
|---|---|---|---|
| Trịnh Minh Phong | 24127102 | https://github.com/danchoidatcang | Tài khoản, phân quyền, hạ tầng |
| Dương Phan Thiên Tú | 24127141 | https://github.com/24127141 | Danh mục phim, rạp, suất chiếu |
| Bùi Nguyễn Đăng Khoa | 24127421 | https://github.com/buikhoa130406 | Đặt vé, giữ ghế, checkout |
| Nguyễn Quang Vinh | 24127591 | https://github.com/envynqv | Thanh toán, email QR, vận hành |

## Công nghệ và kiến trúc

React 19, Vite, React Router Data Router, TanStack Query, Context/useReducer, Tailwind CSS 4, React Hook Form và Zod; Node.js 22, Express 5, PostgreSQL 17, Knex, OpenAPI, Docker Compose; Nodemailer, Mailpit và qrcode; Vitest, Supertest và Playwright.

```mermaid
flowchart TD
    WEB[React SPA] -->|REST / JWT| API[Core API]
    API -->|API key| PAY[Payment service]
    PAY -->|HMAC webhook| API
    API -->|Service token| NOTIF[Notification service]
    API --> COREDB[(Core DB)]
    PAY --> PAYDB[(Payment DB)]
    NOTIF --> NOTIFDB[(Notification DB)]
    NOTIF --> MAIL[Mailpit / SMTP]
```

Xem [kiến trúc và thiết kế](docs/ARCHITECTURE.md) và [đối chiếu yêu cầu](docs/REQUIREMENTS.md).

## 1. Chạy trên Windows / VS Code

Cài Node.js 22 LTS, Docker Desktop (WSL2) và Git. Mở thư mục `cinema-booking` trong VS Code, mở Terminal PowerShell:

```powershell
node scripts/setup-env.mjs
docker compose up --build
```

Chỉ chạy script tạo cấu hình khi chưa có `.env`. Khi chạy lại, dùng `docker compose up -d`; nếu đã sửa code, dùng `docker compose up -d --build`. Kiểm tra bằng `docker compose ps` và `docker compose logs --tail=100`.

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
5. Admin: quản lý danh mục, sơ đồ ghế và tạo/sửa/xóa suất chiếu ở trang vận hành; suất chiếu chỉ xóa được khi chưa có đơn đặt vé hoặc vé đã bán. Manager chuyển trạng thái suất chiếu và xem thống kê rạp. Staff nhập mã QR/mã đặt chỗ để check-in (từ 30 phút trước giờ chiếu đến hết suất, không check-in trùng).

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
node --testtests/native.test.mjs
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

## 5. Phân công

- Trịnh Minh Phong: `auth.js`, `index.js` của API, `context.jsx`, `account.jsx`, Docker, CI, security.
- Dương Phan Thiên Tú: `db.js`, `catalog.js`, `public.jsx`, quản trị danh mục, lịch chiếu.
- Bùi Nguyễn Anh Khoa: `booking.js`, `booking.jsx` (Book/SeatMap), `shared/domain.js`, checkout.
- Nguyễn Quang Vinh: payment/notification, Payment/Lookup, operations, email, QR, thống kê, SSR.

## 6. Giới hạn và quyết định thiết kế

- Sử dụng React Router 7 Data Router làm lựa chọn nền tảng; đề ghi Router 8, chưa xác minh phiên bản đó. Cần hỏi GV nếu bắt buộc đúng phiên bản. Tailwind 4 và component tự viết theo mô hình shadcn, chưa cài bộ component shadcn chính thức.
- Giá phụ trội VIP 25.000, đôi 80.000, 3D 30.000, IMAX 60.000, từ 18h thêm 10.000 VND; là giả định demo, chưa phải bảng giá cấu hình đủ. Giữ ghế 5 phút, hủy trước 2 giờ, check-in trong khoảng đã nêu. Ghế đôi là một đơn vị đặt vé (cần thống nhất sức chứa).
- SSR dùng Express tạo HTML an toàn cho trang chia sẻ phim, không dùng framework full stack. Chưa đo so sánh CSR/SSR.
- Refresh cookie Secure=false chỉ dành local HTTP; production cần HTTPS, cùng site và cấu hình origin/cookie đúng. Secret cần được tách và quản trị theo service khi triển khai thật. Không log secrets.
- Các phần còn thiếu/đang ở mức MVP: full UI CRUD/seat editor, quản lý bảng giá, mật khẩu/phiên nâng cao, quản lý user/booking đầy đủ, thống kê lấp đầy/chi tiết thời gian, tài liệu OpenAPI response đầy đủ, kiểm thử độ phủ & tải, kiểm tra WCAG, cloud deployment và báo cáo/video thật. Migration Knex có version, gồm schema `pricing_rules`; seed an toàn khi chạy lại. Trang công khai hỗ trợ tìm/lọc và phân trang phim, suất chiếu. Xem checklist chi tiết.
- Chưa có lockfile vì dependency không có trong cache và môi trường không có Internet/Docker. Node syntax check không thay cho chạy build, test API/DB, hoặc audit bảo mật.


## 7. Deployment và sản phẩm nộp

| Sản phẩm | URL / trạng thái |
|---|---|
| GitHub repository | [Điền URL repository và cấp quyền giảng viên] |
| Website cloud | [Điền URL sau khi triển khai và kiểm tra] |
| Swagger Core | [Điền URL] |
| Swagger Payment | [Điền URL] |
| Swagger Notification | [Điền URL] |
| Project Contribution Report | [Điền liên kết được cấp quyền phù hợp] |
| Báo cáo PDF | [Điền đường dẫn hoặc liên kết] |
| YouTube playlist | [Điền URL playlist chứa video các thành viên] |

## 8. Kết quả kiểm thử và tự đánh giá

Chỉ cập nhật bảng sau khi có kết quả chạy thực tế trên phiên bản nộp bài. Đính kèm minh chứng trong báo cáo hoặc liên kết tới CI/PR. Không tính test skipped là passed.

| Hạng mục | Kết quả | Minh chứng |
|---|---|---|
| Unit / integration / component / E2E | Chưa cập nhật | [Log hoặc CI] |
| Coverage Core API (mục tiêu >= 60%) | Chưa đo trên bản nộp | [Báo cáo coverage] |
| Kiểm thử bảo mật mục 3.1 | Chưa cập nhật | [Bảng kết quả] |
| Responsive 360 / 768 / 1280 px | Chưa cập nhật | [Ảnh hoặc kết quả test] |
| EXPLAIN ANALYZE, Lighthouse, CSR/SSR | Chưa cập nhật | [Kết quả đo] |

B05 — `EXPLAIN (ANALYZE, BUFFERS)` trên PostgreSQL 17 / `cinema_core`, chỉ SELECT trong transaction read-only; dữ liệu demo hiện có: 3 phim và 9 suất chiếu. Thời gian thực tế (ms):

| Truy vấn | Trước | Sau | Kế hoạch sau |
|---|---:|---:|---|
| Tìm phim `title ILIKE '%Hành trình%'` (1 kết quả) | 0.141; 4 buffer hits | 0.109; 4 buffer hits | Seq Scan |
| Suất chiếu `on_sale`, trong tương lai (6 kết quả) | 0.078; 40 buffer hits | 0.199; 28 buffer hits | Seq Scan + sort |
| Lọc `3D`, ngày địa phương hiện tại, giờ 10 (0 kết quả) | 0.050; 2 buffer hits | 0.054; 1 buffer hit | Seq Scan |

Với bảng demo nhỏ, PostgreSQL chọn Seq Scan thay vì các index mới; chênh lệch dưới mili giây không chứng minh tăng tốc (truy vấn danh sách suất còn dao động chậm hơn). Các index trigram, thể loại, giờ/ngày địa phương và lịch chiếu công khai được thêm để phục vụ quy mô dữ liệu lớn hơn; cần đo lại với tập dữ liệu đại diện trước khi kết luận hiệu năng.

Bảng tự đánh giá chính thức được trình bày trong báo cáo PDF và biểu mẫu nộp bài theo 5 tiêu chí đầu của mục 4.2. README không thay thế báo cáo.

## 9. Đóng góp và quy trình làm việc

| Task (số chính thức) | Thành viên | Kết quả thực tế | Issue / PR / commit | Trạng thái |
|---|---|---|---|---|
| [STT] | [A/B/C/D] | [Mô tả thay đổi và test] | [URL] | [Trạng thái] |

Mỗi thay đổi được thực hiện trên nhánh riêng, kiểm thử, mở Pull Request và review trước khi merge vào main. Không gán mã nguồn baseline cho thành viên nếu không có đóng góp thực tế tương ứng; không tạo commit giả hoặc sửa ngày commit để mô phỏng các tuần trước.

Video cá nhân: webcam thấy rõ mặt, demo luồng do mình thực hiện, caption số task chính thức, mở trực tiếp GitHub để trình bày thống kê commit, commit quan trọng theo tuần, PR và issue liên quan (nếu có). Video 1080p, tên theo định dạng `Mã nhóm - MSSV - Họ và tên`.
