# Product spec — DT ENERGY AI

Vietnamese UI on the official stack (Next.js web, NestJS API under `/api/v1`; see `docs/stack.md`, `docs/api-contract.md`). Endpoint names below are logical; paths are relative to `/api/v1`, and demo-data endpoints are transitional/simulated. Shell on every screen: dark-green sidebar (logo, Tổng quan, Khách hàng, Công trình, Giám sát, Cảnh báo, Bảo trì, Báo cáo, Cài đặt, tagline), top bar (global search "Tìm kiếm khách hàng, công trình, thiết bị...", bell with unread count, tenant switcher "DTSOLAR"). Screenshots in `docs/design/`. Reference date in mocks: 20/01/2025.

## Bối cảnh & định vị / Context & positioning
- **Competition:** DT ENERGY AI competes in the clean-energy/green-economy group (group 7, 6 projects) of the Hà Tĩnh 2026 innovative startup competition (TECHFEST Hà Tĩnh). The founder runs DTSOLAR (solar EPC/O&M), the pilot customer; the product grows from real operational pain.
- **Tagline:** "Một nền tảng – Quản lý toàn bộ vòng đời công trình điện mặt trời." **Brand:** "Khởi nguồn từ thực tiễn – Đổi mới bằng công nghệ – Phát triển vì tương lai xanh."
- **Differentiator:** vendor apps (Huawei FusionSolar, SEMS Portal, Solarman, Growatt, Deye, Sungrow) only monitor devices, one vendor each. DT ENERGY AI is a vertical SaaS for running a whole solar business: customers, plants, devices, operating data from multiple vendor platforms in one place, alerts, after-sales maintenance. The data-adapter layer must be visibly multi-vendor (adapter interface + several mocked vendors).
- **Lifecycle:** tư vấn → khảo sát → báo giá → lắp đặt → vận hành/giám sát → hậu mãi/bảo trì, one project record across all stages. Guidance: add a lifecycle stage field on plant/project; only operation + maintenance are built now.
- **Three innovation pillars:** (1) end-to-end data across the lifecycle; (2) multi-vendor inverter integration in one vertical platform; (3) AI moving O&M from reactive to proactive detection and guided handling.
- **Customers:** solar EPC/O&M businesses; decision makers are owners and operations managers.
- **Pricing (B2B SaaS, future plan/billing screen):** 500.000–1.500.000đ per business/month + 30.000–80.000đ per site/month + setup, integration and AI services.
- **Judges' likely questions the demo must answer:** how it differs from FusionSolar/SEMS/Solarman; what the AI actually does (explainable root cause with evidence and confidence); why a business pays; how many real systems tested; what if vendors copy it.
- **Evidence > feature count:** impact view KPIs — businesses surveyed and pain-point rates, systems managed, monitoring platforms replaced, staff time saved, incidents detected, cost saved. Mock values now, typed so real DTSOLAR numbers replace them. Mark simulated data "mô phỏng" in UI.
- **Demo quality ranks highest:** a working live MVP of the 7-step demo beats breadth.

## Login `/login`
Organization code + email + password; demo `DTSOLAR` / admin@dtsolar.vn / demo123. Data: `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me`. Landing `/` and company signup precede login. (No mockup.)

## Dashboard `/dashboard` — "Tổng quan doanh nghiệp" (07)
Purpose: demo step 2, portfolio overview.
- 4 KPI cards with 7-day delta: Tổng khách hàng 126, Số công trình 158, Công suất quản lý 86,24 MWp, Sự cố mở 7.
- "Sản lượng điện 7 ngày": bars (MWh) + PR line, total 405,8 MWh.
- "Trạng thái công trình" donut: Đang hoạt động 130, Giảm hiệu suất 20, Sự cố 8.
- "Cảnh báo gần đây" table (công trình, mức độ, mô tả, thời gian) + "Xem tất cả" → `/alerts-analysis`.
- "Gợi ý phân tích AI" card (NM ĐMT Long An 1 giảm hiệu suất, khuyến nghị).
- Date range picker (7 ngày qua).
Data: `GET /dashboard`, `GET /alerts`.

## Site monitoring `/sites/:siteId/monitoring` — "Giám sát công trình" (06)
Purpose: demo step 3 (plant operating data). `/monitoring` lists/picks a plant.
- Header: plant name, location, capacity, inverter brand, connection chip; day picker.
- KPI: công suất hiện tại, sản lượng hôm nay, PR, nhiệt độ inverter.
- Area chart "Đường cong sản lượng trong ngày" 05:00–18:00 with tooltip.
- Weather card (nhiệt độ, độ ẩm, gió, bức xạ); "Sự kiện gần đây" timeline; inverter table (INV-01..03: trạng thái, điện áp, dòng điện, nhiệt độ).
Data: `GET /plants/:slug`, `GET /plants/:slug/timeseries`.

## Alerts & analysis `/alerts-analysis` — "Cảnh báo & phân tích" (02)
Purpose: demo steps 4–5.
- Left: filters (công trình, loại cảnh báo, mức độ, thời gian, đặt lại), paginated table (thời gian, công trình, loại cảnh báo, mức độ Cao/Trung bình/Thấp), 8 rows/page, total 12.
- Right "Phân tích sự cố" (AI hỗ trợ) for selected alert: header (plant, loại, mức độ, thời gian, % giảm vs TB 7 ngày), "Phân tích nguyên nhân gốc (AI)" with main cause + độ tin cậy (86%), "Giải thích ngắn gọn", "Khuyến nghị xử lý" (3 numbered steps = inspection plan).
- Actions: "Tạo phiếu bảo trì" (→ ticket, step 6), "Đánh dấu đã xem".
- Seeded: `alert-la1-output-drop` (Long An 1, −18,7%, cause: bụi bẩn trên string S3–S4).
Data: `GET /alerts`, `POST /alerts/:id/analysis` (via `RootCauseAnalyzer`).

## Maintenance `/maintenance` — "Bảo trì" (05)
Purpose: demo steps 6–7.
- Toggle Bảng Kanban / Danh sách; date range; "Tạo phiếu bảo trì" button; search tickets.
- KPI: Phiếu mở 24, Đang xử lý 12, Quá hạn 4, Hoàn thành tuần này 38.
- Kanban columns with counts: Mới tạo (`moi_tao`), Đang xử lý (`dang_xu_ly`), Chờ khách xác nhận (`cho_khach_xac_nhan`), Hoàn thành (`hoan_thanh`). Card: code `BT-YYMMDD-NNNN`, priority chip, plant, issue, assignee, due date.
- Right drawer for selected ticket: status stepper with timestamps, thông tin chung (công trình, vấn đề, người phụ trách, hạn xử lý, trạng thái), thông tin khách hàng, checklist công việc (n/5), ghi chú, tệp đính kèm, "Cập nhật trạng thái" split button.
- Create flow: from alert or button; pick technician.
Data: `GET /tickets`, `POST /tickets`, `PATCH`-style status update (verify), `GET /technicians`.

## Customers `/customers` — "Khách hàng" (04)
- KPI: Tổng khách hàng 126, Khách hàng doanh nghiệp 98, Đang hoạt động 113.
- Search, filters Trạng thái / Loại khách hàng, "Thêm khách hàng".
- Table: tên, loại (Doanh nghiệp / Hộ sản xuất), khu vực, số công trình, công suất MWp, trạng thái (Đang hoạt động / Tạm ngừng), actions; pagination 10/trang.
- Right detail panel: người liên hệ, điện thoại, email, khu vực, tổng số công trình, tổng công suất, "Xem chi tiết khách hàng".
Data: `GET /customers`.

## Add project `/projects/add` — "Thêm công trình" (01)
`/projects` = plant list (no mockup; table of plants linking to monitoring).
- Form "Thông tin cơ bản": tên, khách hàng (select), địa chỉ, loại hệ thống (điện mặt trời áp mái…), công suất kWp, ngày vận hành, hãng inverter, số lượng inverter, trạng thái kết nối, ghi chú (500 ký tự).
- "Kết nối dữ liệu": connector select (Huawei FusionSolar, Growatt, Deye, Sungrow; mocked behind a connector interface) with info note — UI only, no real integration.
- Right: map card "Vị trí công trình" (static placeholder OK), checklist "Thông tin cần chuẩn bị".
- Buttons: Lưu công trình, Lưu nháp, Hủy.
Data: `GET /customers` (select), `GET /plants`; save may be mock (verify).

## Reports `/reports`, Settings `/settings`
No mockup. Placeholder pages (Vietnamese "Đang phát triển") unless time allows.
