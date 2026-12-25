# CINEMA. — Cinema Ticket Booking System
Hệ thống đặt vé xem phim trực tuyến và quản lý vận hành rạp chiếu phim.

**Nhóm 06 — Phát triển Ứng dụng Web (24KTPM4)**

| Thành viên | MSSV | GitHub | Phạm vi phụ trách |
|---|---|---|---|
| Trịnh Minh Phong | 24127102 | https://github.com/danchoidatcang | Tài khoản, phân quyền, hạ tầng |
| Dương Phan Thiên Tú | 24127141 | https://github.com/24127141 | Danh mục phim, rạp, suất chiếu |
| Bùi Nguyễn Đăng Khoa | 24127421 | https://github.com/buikhoa130406 | Đặt vé, giữ ghế, checkout |
| Nguyễn Quang Vinh | 24127591 | https://github.com/envynqv | Thanh toán, email QR, vận hành |

- [Website demo](https://fantastic-succotash-69494qqg999p35p45-8080.app.github.dev/)
- [Core API Swagger](https://fantastic-succotash-69494qqg999p35p45-8080.app.github.dev/api/docs/)
- [Video trình bày của nhóm](https://youtube.com/playlist?list=PLUd7JdHc57Ug&si=c4bHxl3qp4iKbIXc)
- [GitHub Actions](https://github.com/envynqv/Group6_CinemaBooking/actions)

> Phiên bản đối chiếu: [main — d9a1532](https://github.com/envynqv/Group6_CinemaBooking/commit/d9a15322f827ab1abdce7f5d6fde40aa8cba2781), ngày 24/12/2026. Bản demo sử dụng dữ liệu mẫu, thanh toán và hoàn tiền giả lập; không phát sinh giao dịch tiền thật. Link Codespaces chỉ hoạt động khi môi trường demo đang chạy.

## 1. Chức năng

| Nhóm | Chức năng chính |
| --- | --- |
| Tài khoản | Đăng ký, xác thực email, đăng nhập/đăng xuất, cập nhật hồ sơ, lịch sử đặt vé và phân quyền. |
| Danh mục | Tìm kiếm và lọc phim/suất chiếu; CRUD phim, thể loại, rạp, phòng, combo; chỉnh sửa sơ đồ ghế và cấu hình bảng giá. |
| Đặt vé | Chọn ghế thường/VIP/đôi, giữ ghế, chọn combo, checkout guest/customer và chống đặt trùng. |
| Thanh toán | Mô phỏng giao dịch thành công/thất bại, thử lại, xác nhận qua webhook, tra cứu và hủy/hoàn tiền. |
| Thông báo | Email xác nhận và vé QR qua Mailpit. |
| Vận hành | Quản lý suất chiếu, danh sách khán giả, check-in, doanh thu, số vé và tỷ lệ lấp đầy. |

Quy tắc nghiệp vụ: tối đa 8 ghế/đơn; tối đa 2 lượt giữ đang hoạt động/chủ sở hữu; giữ ghế tối đa 5 phút. Đơn đã xác nhận, chưa soát vé có thể hủy khi còn ít nhất 2 giờ trước suất chiếu. Check-in từ 30 phút trước giờ bắt đầu đến khi kết thúc suất, tối đa một lần/đơn. Ghế đôi được tính là một đơn vị tồn kho trong phiên bản hiện tại.

## 2. Công nghệ và kiến trúc

- **Frontend:** React 19, Vite 6, React Router 7, TanStack Query 5, Context/useReducer, React Hook Form, Zod và Tailwind CSS 4.
- **Backend:** Node.js 22, Express 5, REST API, OpenAPI 3.1, PostgreSQL 17, Knex.
- **Bảo mật:** JWT, refresh token rotation, RBAC, API key, HMAC webhook và JWT Ed25519 giữa các dịch vụ.
- **Thông báo:** Nodemailer, Mailpit, qrcode.
- **Kiểm thử và triển khai:** Vitest, Supertest, React Testing Library, Playwright, Docker Compose, GitHub Actions.

```mermaid
flowchart LR
    WEB["React SPA"] -->|"REST / JWT"| CORE["Core API"]
    CORE -->|"API key"| PAY["Payment"]
    PAY -->|"HMAC webhook"| CORE
    CORE -->|"API key + Ed25519 JWT"| NOTIFY["Notification"]
    CORE --> CDB[("cinema_core")]
    PAY --> PDB[("cinema_payment")]
    NOTIFY --> NDB[("cinema_notification")]
    NOTIFY --> MAIL["Mailpit / SMTP"]
```

Core quản lý nghiệp vụ và trạng thái đặt vé; Payment xử lý thanh toán mô phỏng; Notification tạo QR và gửi email. Mỗi service sở hữu một database riêng. PostgreSQL local dùng chung một server cho ba database.

## 3. Cài đặt và chạy local

### Yêu cầu

- Git và Node.js 22 LTS (kèm npm).
- Docker Desktop hoặc Docker Engine có Docker Compose v2.
- Trên Windows, bật WSL2/virtualization nếu sử dụng Docker Desktop.

Mở Terminal tại thư mục gốc của dự án. Bật Docker trước khi chạy các lệnh:

```bash
git clone https://github.com/envynqv/Group6_CinemaBooking.git
cd Group6_CinemaBooking
node scripts/setup-env.mjs
docker compose up -d --build
docker compose ps
```

Nếu đã clone repository, chỉ cần cập nhật bằng `git pull --ff-only` trên nhánh `main`. Script setup tạo `.env` và khóa ngẫu nhiên nếu chưa có; không ghi đè cấu hình hiện hữu. Docker sẽ tự cài dependency từ lockfile, khởi tạo ba database, chạy migration và seed dữ liệu mẫu.

### Địa chỉ truy cập

| Thành phần | URL local |
| --- | --- |
| Website | [http://localhost:5173](http://localhost:5173) |
| Core Swagger | [http://localhost:3000/docs](http://localhost:3000/docs) |
| Payment Swagger | [http://localhost:3001/docs](http://localhost:3001/docs) |
| Notification Swagger | [http://localhost:3002/docs](http://localhost:3002/docs) |
| Mailpit | [http://localhost:8025](http://localhost:8025) |

Mỗi API cung cấp `/health` và `/openapi.json`.

### Tài khoản demo

| Vai trò | Email |
| --- | --- |
| Admin | `admin@cinema.test` |
| Manager | `manager@cinema.test` |
| Staff | `staff@cinema.test` |
| Customer | `customer@cinema.test` |
| Guest | Không cần tài khoản |

Mật khẩu tài khoản seed được thiết lập từ `DEMO_PASSWORD` trong `.env` lúc khởi tạo dữ liệu. Xem [script setup](scripts/setup-env.mjs) để biết giá trị mặc định local. Không sử dụng thông tin đăng nhập mặc định hoặc dữ liệu thật trên môi trường công khai; cấp tài khoản demo cho người chấm qua kênh phù hợp.

### Khởi động lại và dừng

```bash
docker compose up -d
docker compose logs --tail=100
docker compose down
```

Sau khi cập nhật mã nguồn, chạy `docker compose up -d --build`. Nếu các suất seed đã qua giờ chiếu, tạo suất chiếu mới trong trang vận hành. Chỉ khi cần xóa toàn bộ dữ liệu thử nghiệm mới dùng `docker compose down -v` rồi khởi động lại; lệnh này xóa volume database.

## 4. Demo trên GitHub Codespaces

Bản demo sử dụng Nginx ở cổng 8080, chuyển tiếp `/api/` đến Core API trên cùng origin HTTPS. Trong Codespaces **đã được cấu hình** (có `compose.cloud.yaml`, `nginx.cloud.conf` và `.env` phù hợp), khởi động lại bằng:

```bash
docker compose -f compose.yaml -f compose.cloud.yaml up -d
docker compose -f compose.yaml -f compose.cloud.yaml ps
curl -fsS http://localhost:8080/api/health
```

Trong tab **Ports**, chỉ chuyển cổng 8080 sang Public; giữ Mailpit (8025), Payment, Notification và PostgreSQL ở chế độ Private/nội bộ. Dùng HTTPS, cấu hình cookie/origin theo tên miền demo, không cho truy cập trực tiếp API nội bộ.

**Lưu ý:** `compose.cloud.yaml` và `nginx.cloud.conf` được tạo riêng trong Codespaces, chưa có trên nhánh main tại phiên bản đối chiếu. Nếu clone mới, hãy dùng hướng dẫn local ở mục 3. Ngày 25/12/2026, truy cập không đăng nhập GitHub từng trả HTTP 200 cho trang chủ, Core health và HTML Swagger; những lần kiểm tra sau gặp lỗi tunnel 401/404. Chưa xác nhận Swagger tải đầy đủ hoặc demo hoạt động liên tục. Cần giữ Codespaces chạy khi trình diễn/chấm bài.

## 5. Kịch bản trình diễn

1. Guest chọn phim, suất chiếu, ghế và combo; giữ ghế, nhập thông tin liên hệ và tạo đơn.
2. Mô phỏng thanh toán thất bại, thử lại thành công trong thời hạn giữ ghế.
3. Mở Mailpit để xem email xác nhận kèm QR; tra cứu bằng mã đặt chỗ.
4. Hủy đơn đủ điều kiện và kiểm tra ghế được giải phóng.
5. Đăng nhập Admin để quản lý danh mục, sơ đồ ghế và suất chiếu.
6. Dùng một đơn khác tại suất chiếu đủ điều kiện để trình diễn check-in; đăng nhập Manager/Admin xem dashboard và thử bộ lọc.

## 6. Kiểm thử

Các lệnh dưới đây chạy tại thư mục gốc. Ví dụ sử dụng PowerShell trên Windows (`npm.cmd`, `npx.cmd` để tránh lỗi execution policy); với Bash/Linux dùng `npm`, `npx` và `export VAR=value` thay cho `$env:VAR="value"`.

### Native, unit/component và build

```powershell
npm.cmd ci
npm.cmd run test:native
node --test tests/native.test.mjs tests/task-d.native.test.mjs
npm.cmd test
npm.cmd run build
npm.cmd audit --audit-level=high
```

### PostgreSQL riêng và coverage Core API

Chạy trên database kiểm thử độc lập. Tạo container một lần; nếu đã tồn tại và đang dừng, dùng `docker start cinema-coverage-db`.

```powershell
docker run --name cinema-coverage-db -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55433:5432 -d postgres:17
docker exec cinema-coverage-db pg_isready -U postgres
```

Đợi PostgreSQL sẵn sàng, sau đó chạy:

```powershell
docker exec cinema-coverage-db psql -U postgres -d postgres -c "CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;"
$env:BOOKING_TEST_DATABASE_URL="postgres://postgres:postgres@localhost:55433/postgres"
npm.cmd run coverage -- --no-file-parallelism
Start-Process ".\coverage\index.html"
```

Tạo extension trước và chạy tuần tự các test file để tránh xung đột khởi tạo `pg_trgm`. Không chạy test DB trên dữ liệu demo đang chấm hoặc production. Các test DB sẽ bị bỏ qua nếu thiếu `BOOKING_TEST_DATABASE_URL`.

### API integration và Playwright E2E

Bật stack local dùng dữ liệu thử nghiệm, bảo đảm còn suất chiếu phù hợp (riêng E2E D cần suất còn ít nhất 3 giờ), rồi chạy:

```powershell
$env:RUN_INTEGRATION="1"
npm.cmd test
npx.cmd playwright install chromium
npx.cmd playwright test
npx.cmd playwright test --config=playwright.d.config.js
```

Chạy các bộ test trên dữ liệu có thể thay đổi; integration/E2E có thể tạo đơn, giữ/hủy vé. Không tính kết quả skipped là passed.

### Kết quả ghi nhận

| Bộ kiểm thử | Kết quả |
| --- | --- |
| Native (Cinema CI) | 25/25 passed |
| Vitest mặc định (CI) | 52 passed, 32 skipped |
| Vitest có API integration (CI) | 58 passed, 26 skipped |
| Playwright mặc định (CI) | 6/6 passed |
| Native (Task D) | 44/44 passed (bao gồm 25 test baseline) |
| Task D PostgreSQL | 12/12 passed |
| Vitest local có PostgreSQL, ngày 25/12/2026 | 78 passed, 6 skipped, 0 failed |
| Core API line coverage (V8) | 76,62% (318/415) |
| Build, npm audit, Docker Compose | Thành công trong CI ngày 24/12/2026 |

Coverage local: statements 51,73%, branches 47,18%, functions 56,83%. Lần đo này chưa bật 6 test API integration và không bao gồm E2E. Không cộng dồn các bộ test trùng nhau.

Minh chứng: [Cinema CI #48](https://github.com/envynqv/Group6_CinemaBooking/actions/runs/51607353870) · [Task D #21](https://github.com/envynqv/Group6_CinemaBooking/actions/runs/51607353789).

## 7. Hiệu năng

Chạy phép đo CSR/SSR khi cả stack local đang hoạt động và Chromium đã được cài:

```powershell
$env:MEASURE_RUNS="5"
node scripts/measure-csr-ssr.mjs
```

| Trung vị 5 lượt đo local (19/12/2026) | CSR | SSR |
| --- | ---: | ---: |
| Thời gian hiển thị tiêu đề | 436 ms | 133 ms |
| TTFB | 8 ms | 6 ms |
| DOMContentLoaded | 229 ms | 96 ms |
| Resource tại lúc tiêu đề xuất hiện | 27 | 0 |

SSR là trang chia sẻ phim tối giản tại `/share/movies/:id`, không tương đương toàn bộ SPA tương tác. Giá trị trên không đại diện cho hiệu năng production. Lighthouse local ngày 25/12: SSR 100 điểm ở cả ba lượt; ba lượt CSR có cảnh báo timeout (100/100/90), chỉ dùng tham khảo.

## 8. Cấu trúc repository

```text
apps/web/                    Giao diện SPA và quản lý state
packages/shared/              Schema, nghiệp vụ, crypto, HTTP/OpenAPI
services/api/                 Auth, catalog, booking, operations, migration
services/payment/             Thanh toán, hoàn tiền và webhook
services/notification/        Email, mã QR
infra/                        Khởi tạo PostgreSQL
scripts/                      Setup môi trường và đo CSR/SSR
tests/                        Native, Vitest, DB, component và E2E
docs/                         Kiến trúc, hợp đồng và checklist
.github/workflows/            GitHub Actions
compose.yaml                  Cấu hình chạy local
```

Tài liệu liên quan: [Kiến trúc, ERD và API](docs/ARCHITECTURE.md) · [Booking](services/api/BOOKING.md) · [Task D](docs/TASK-D.md). Một số checklist trong tài liệu module mô tả giai đoạn phát triển trước khi tích hợp; dùng kết quả CI, mã nguồn và báo cáo đồ án để đối chiếu trạng thái cuối.

## 9. Đóng góp và giới hạn

| Phạm vi | Pull Request |
| --- | --- |
| A — Tài khoản, bảo mật, hạ tầng | [#5](https://github.com/envynqv/Group6_CinemaBooking/pull/5) |
| B — Danh mục, sơ đồ ghế, lịch chiếu | [#4](https://github.com/envynqv/Group6_CinemaBooking/pull/4) |
| C — Đặt vé và checkout | [#1](https://github.com/envynqv/Group6_CinemaBooking/pull/1), [#2](https://github.com/envynqv/Group6_CinemaBooking/pull/2) |
| D — Payment, Notification, Operations, hiệu năng | [#3](https://github.com/envynqv/Group6_CinemaBooking/pull/3) |

Các thay đổi được tích hợp từ nhánh chức năng qua Pull Request. Nhiều đầu việc nhỏ có thể được gộp vào cùng một commit; đánh giá đóng góp dựa trên công việc thực tế, thời gian và minh chứng, không chỉ số lượng commit.

Các giới hạn tại phiên bản đối chiếu:

- Chưa hỗ trợ đầy đủ quên/đổi mật khẩu và UI quản lý người dùng.
- Đã có quản trị bảng giá, nhưng giá cấu hình chưa được tích hợp trực tiếp vào mọi lượt checkout.
- Chưa tích hợp quét QR bằng camera; check-in qua mã đặt chỗ hoặc nội dung QR.
- Chưa xác minh đầy đủ checklist bảo mật, WCAG AA, hiệu năng tải lớn và tiêu chí Lighthouse trên trang chủ production. API tổ chức theo module, chưa tách MVC toàn diện; React Router là v7 và các component UI tự xây dựng.
- Môi trường chỉ phục vụ đồ án. Không commit `.env`, không công khai secret hoặc dùng cấu hình demo cho production.

Bảng tự đánh giá chính thức được trình bày trong báo cáo PDF và biểu mẫu nộp bài theo 5 tiêu chí đầu của mục 4.2. README không thay thế báo cáo.
