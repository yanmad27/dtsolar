# DT ENERGY AI — DTSOLAR

Nền tảng quản lý khách hàng, công trình điện mặt trời, giám sát vận hành và bảo trì. Giao diện tiếng Việt, dữ liệu tách theo tổ chức, phân quyền OWNER / MANAGER / TECHNICIAN / VIEWER.

**Demo:** [energy-ai.dtsolar.vn](https://energy-ai.dtsolar.vn) (the old dtsolar.rsrm.dev redirects here) · **Kết nối inverter:** trang công trình → Kết nối inverter (`/projects/<id>`)

Tài khoản demo công khai: mã doanh nghiệp `DTSOLAR`, email `admin@dtsolar.vn`, mật khẩu `demo123`. Demo dùng dữ liệu mô phỏng; để lưu kết nối và credential thật, dùng tổ chức riêng.

## Chức năng và luồng nghiệp vụ

```text
Tổ chức → Khách hàng → Công trình → Thiết bị → Dữ liệu vận hành
                                               ↓
                                           Giám sát
                                               ↓
                         Cảnh báo → Phân tích nguyên nhân
                                               ↓
                         Phiếu bảo trì → Kỹ thuật viên → Hoàn thành
```

- **Tổng quan:** khách hàng, công trình, công suất, sản lượng, cảnh báo và công việc bảo trì.
- **Khách hàng / Công trình:** hồ sơ liên hệ, vị trí, công suất, loại hệ thống, inverter và serial.
- **Giám sát:** ngày/tháng/năm, thiết bị, dữ liệu hiện có và thời gian cập nhật.
- **Cảnh báo / Phân tích:** bằng chứng, độ tin cậy và khuyến nghị. Phân tích nguyên nhân hiện dùng bộ quy tắc.
- **Bảo trì:** Mới tạo → Đang xử lý → Chờ khách xác nhận → Hoàn thành; có phân công, checklist, ghi chú, tệp và lịch sử. Phiếu hoàn thành bị khóa chỉnh sửa.
- **Hỗ trợ:** hướng dẫn bắt đầu, tìm kiếm, thông báo, chat hỗ trợ và báo lỗi. Chat có thể dùng endpoint LLM tương thích OpenAI; chưa cấu hình thì dùng câu trả lời mẫu.
- **Cài đặt:** kết nối inverter và công cụ demo. **Báo cáo** còn là trang chờ phát triển.

Luồng khảo sát, báo giá, hợp đồng và kho chưa thành các module nghiệp vụ hoàn chỉnh. Trạng thái “Chờ khách xác nhận” chưa có cổng khách hàng riêng để tự xác nhận.

## Trạng thái integration — 14/12/2026

[PR #249](https://github.com/yanmad27/dtsolar/pull/249) đã merge và deploy trên demo; commit tính năng `1eff367`.

| Hãng | Adapter gọi API cloud trực tiếp | Nhận dữ liệu chuẩn hóa từ bridge |
|---|---|---|
| Deye | Có code polling snapshot mới nhất; chờ pilot thật | Có |
| Solis | Có code HMAC global, polling snapshot mới nhất; chờ pilot thật | Có |
| SolaX | Chạy native (client_credentials) với dữ liệu thật trên công trình 159 của DTSOLAR (tạo lại ngày 18/12/2026 sau khi cutover PostgreSQL làm mất công trình 477); đăng nhập OAuth tạm hoãn (tài khoản installer bị SolaX từ chối), tắt bằng `organizations.solax_oauth_enabled`, bật lại theo docs/STATUS.md | Có |
| Huawei, Sungrow, LuxPower, GoodWe | Chưa triển khai adapter native | Có |
| Growatt | Chưa triển khai adapter native | Có |

**Bridge là API nhận dữ liệu đã chuẩn hóa.** Chưa có tiến trình bridge riêng gọi API từng hãng trong repo. Không coi chọn tên hãng trên giao diện là đã kết nối được cloud của hãng.

Dữ liệu thật lưu riêng với mô phỏng. Công trình dùng dữ liệu thật bị chặn simulator; không cộng các bộ đếm tích lũy như năng lượng từng khoảng. Chỉ số chưa có là `null`; thiếu bức xạ thì không tính PR. Native chưa có backfill lịch sử, nhận alarm hoặc detector khoảng đo cho dữ liệu thật. Các phép thử với credential/thiết bị hãng vẫn để sau.

- [Nghiên cứu API và nguồn chính thức](docs/integrations/inverter-api-research.md)
- [Cách cấu hình, API bridge, giới hạn và checklist pilot](docs/integrations/implementation.md)
- [Issue #248 — các phần integration còn lại](https://github.com/yanmad27/dtsolar/issues/248)
- [Ảnh giao diện demo đã xác minh](docs/design/proof/integrations-settings.png)

## Chạy local

Cần Node theo [.nvmrc](.nvmrc), npm và Docker Compose cho PostgreSQL 17 + TimescaleDB / Redis 7.

```sh
npm ci
cp .env.example .env
npm run db:up
npm run db:migrate
npm run db:seed
npm run dev
```

Web: `http://localhost:3000` · API: `http://localhost:3001/api/v1` · Health: `http://localhost:3001/api/v1/health`.

`npm run dev` chạy web, API và worker. Seed tạo tài khoản demo; công ty đăng ký mới có dữ liệu riêng. Không chạy seed/reset demo tùy tiện trên môi trường đang dùng; xem [runbook deploy](docs/deploy.md).

Kiểm tra code:

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

Smoke test trình duyệt (Playwright, không nằm trong `npm test`): cài trình duyệt một lần bằng `npx playwright install chromium`, rồi `npm run e2e`; xem mục "Browser e2e" trong [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md).

API e2e cần PostgreSQL/Redis và migration đã chạy. Một số test seed cần database mới. Không dùng database production để chạy test. Xem [hướng dẫn đóng góp](docs/CONTRIBUTING.md) cho cổng tùy chỉnh và queue riêng giữa các checkout.

Để thử native integration, cấu hình `INTEGRATIONS_ENCRYPTION_KEY` bằng khóa ngẫu nhiên 32 byte dạng 64 ký tự hex, cùng giá trị cho API và worker. Giữ khóa ổn định, sao lưu riêng; không commit `.env`, token hoặc credential. Server demo đã có khóa và bản sao lưu riêng; README không chứa giá trị khóa.

## Cấu trúc và công nghệ

| Đường dẫn | Nội dung |
|---|---|
| `apps/web` | Next.js 15, React, TanStack Query; giao diện người dùng |
| `apps/api` | NestJS, TypeORM, PostgreSQL; API và worker BullMQ |
| `packages/shared` | DTO, enum, nhãn tiếng Việt và quyền dùng chung |
| `docs` | Hợp đồng API, vận hành, thiết kế, trạng thái và integration |
| `docker-compose.yml` | PostgreSQL (TimescaleDB)/Redis cho local |
| `docker-compose.dokploy.yml` | Stack triển khai demo trên Dokploy |

Realtime dùng socket.io; xác thực JWT và refresh token; tệp có metadata trong DB và lưu ngoài source tree.

## Deploy và release

Merge PR vào `main` kích hoạt deploy Dokploy trên demo hiện tại. Stack chạy migration/seed trước khi khởi động API, worker và web. CI kiểm tra lint, typecheck, migration, test và build; thay đổi core có kiểm tra riêng.

**Chưa cấu hình Release Please**, chưa có tag hoặc GitHub Release tính đến 14/12/2026. Version trong package hiện là version thủ công; deploy từ `main` chưa đồng nghĩa tạo bản release, changelog hoặc tăng version tự động.

## Bàn giao cho phiên tiếp theo

- Demo đã kiểm tra đăng nhập → Cài đặt → danh sách hãng / mode; health DB, Redis, realtime OK. CI của PR #249 xanh. Chưa thử credential/API/thiết bị thật.
- Việc tiếp theo: pilot Deye/Solis với tài khoản được cấp; xin API reference cho 5 hãng native còn thiếu; backfill, alarm và giới hạn ingest/retention.
- Các hạng mục riêng: Release Please, trang Báo cáo, backup production và các vấn đề vận hành ghi trong STATUS. Chưa thực hiện các hạng mục này trong đợt integration.
- Khóa, tài khoản vận hành và env chỉ ở secret store/server hoặc cấu hình riêng của operator. Không xóa bản sao lưu khóa khi dọn workspace.

Tài liệu tiếp quản: [STATUS](docs/STATUS.md) · [Deploy](docs/deploy.md) · [Backup](docs/backup.md) · [API contract](docs/api-contract.md) · [Stack](docs/stack.md) · [Product spec](docs/product-spec.md).
