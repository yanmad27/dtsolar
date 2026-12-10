# Demo fixture specification (DTSOLAR)

Status: spec for #73 (F4a). Implemented by **F4b** (#74 customers, sites, devices), **F4c** (#75 telemetry aggregates, dashboard and monitoring summaries) and **F4d** (#76 alerts, analyses, tickets, technicians, attachments). Docs only: no seed code lives here. Designs: `docs/design/01…07`. Decisions: R1 (fixed demo clock), R2 (authored summaries), R3 (separate customers), R5 (org-level "mô phỏng" marker) from the parity decision record, restated in #73.

## Table of contents
0. Conventions (tags, owners, clock, UTC)
1. Shell figures (all screens)
2. Customers: design 04 (F4b)
3. Sites and capacity: designs 07, 04 (F4b)
4. Dashboard: design 07 (F4c)
5. Site monitoring, NM ĐMT Long An 1: design 06 (F4c)
6. Alerts and analyses: designs 02, 07 (F4d)
7. Maintenance: design 05 (F4d): technicians, KPI arithmetic, the 94-ticket set, cards, drawer, attachments
8. `demo_screen_summaries` rows (the full list)
9. Projects/add defaults: design 01
10. Contradiction log and how each is resolved
11. Coverage and decisions (Lead answers Q1–Q9 folded in)

## 0. Conventions

**Source tags.** `domain` = a real row (or a value computed from real rows by the normal API path). `authored` = a value that cannot be derived from domain rows, either because it is a literal text/fixture row with no domain source, or because two screenshots contradict. Authored *screen numbers* live in `demo_screen_summaries` (section 8); authored *records* (alerts, analyses, tickets, events) are ordinary rows with explicit timestamps. Every figure below carries `[tag · owner · design]`.

**Demo clock (R1).** `organizations.demo_now` for DTSOLAR = **20/01/2025 12:45 Asia/Ho_Chi_Minh = 2025-01-20 05:45:00Z**. Fixed; re-seeding never moves it. Vietnam local = UTC+7, no DST: UTC = VN − 7 h (before 07:00 VN the UTC date is the previous day).

| Window | VN | UTC |
|---|---|---|
| "7 ngày qua" (default range, key `2025-01-14..2025-01-20`) | 14/01/2025 00:00 → 20/01/2025 23:59 (UI end inclusive) | `from` 2025-01-13T17:00:00Z, `to` (exclusive) 2025-01-20T17:00:00Z |
| previous window (the "so với 7 ngày trước" baseline) | 07/01/2025 00:00 → 13/01/2025 23:59 | 2025-01-06T17:00:00Z → 2025-01-13T17:00:00Z |
| snapshot instant, current | `as_of = min(window end, demo_now)` = 20/01/2025 12:45 | 2025-01-20T05:45:00Z |
| snapshot instant, previous | 14/01/2025 00:00 | 2025-01-13T17:00:00Z |
| "today" for overdue | VN calendar date of `as_of`: 20/01 (current), 14/01 (previous) | n/a |

**Backdating rule (all owners).** The seed runs in real time (2026) but the org lives on 20/01/2025. Every fixture row (customers, sites, devices, alerts, tickets, events) gets an explicit `created_at`/`updated_at` ≤ demo_now. Anything stamped later than demo_now would be "in the future" and would break the delta figures. The seed also rewrites `created_at` for the 8 existing customers and 10 existing sites (seed-owned fixtures, updated idempotently by `code`/`slug`).

**Pre-existing seed (apps/api/src/database/seeds), what changes.** 8 customers KH-0001…0008, 10 sites (28,45 MWp), 1 technician (Phạm Văn Đức, `tech@dtsolar.vn`), alert `alert-la1-output-drop` detected from simulated telemetry. Changes: customers 8 → 126, sites 10 → 158 (capacities re-based in section 3), the fixture alert becomes an authored row, +6 technicians, +94 tickets, +`demo_screen_summaries` rows. Renames follow R3 (separate records, no merge).

## 1. Shell figures (every screen)

| Figure | Value | Tag · owner · design |
|---|---|---|
| Bell badge | **3** = count of alerts with `status = 'mo'` and `seen_at IS NULL` = alerts #1, #2, #3 of section 6 (the other 4 open alerts have `seen_at` set) | domain · F4d · all |
| Tenant chip | "DTSOLAR" (org code); R5: one org-level "mô phỏng" marker in the tenant dropdown ("Dữ liệu mô phỏng") and on landing/login; no per-widget badges for demo-clock orgs | domain · P0 #77 (not seed) |
| Global search placeholder | "Tìm kiếm khách hàng, công trình, thiết bị..." (05: "Tìm kiếm phiếu bảo trì (mã phiếu, tên công trình, người phụ trách, vấn đề...)") | UI copy · out of seed scope |
| Sidebar tagline | "Quản lý toàn diện / hệ thống điện mặt trời / với sức mạnh AI" | UI copy · out of seed scope |
| Page range label | "7 ngày qua (14/01/2025 – 20/01/2025)" | domain (from `orgNow`) · F4c · 02, 05, 07 |
| User shown in the shell | not visible in any design | out of scope |

## 2. Customers: design 04 (owner F4b)

### 2.1 Totals and KPI cards

| Figure | Value | Derivation | Tag · owner · design |
|---|---|---|---|
| Tổng khách hàng | **126**, `▲ +5 (+4,1%) so với 7 ngày trước` | 126 rows; 5 have `created_at` in the window (page-1 rows 1–5), previous 121; 5 / 121 = 4,13 % | domain · F4b · 04 |
| Khách hàng doanh nghiệp | **98**, `▲ +4 (+4,3%)` | 98 `doanh_nghiep` (28 `ho_san_xuat`); 4 of the 5 new are DN (rows 1, 2, 4, 5); previous 94; 4 / 94 = 4,26 % | domain · F4b · 04 |
| Đang hoạt động | **113**, `▲ +6 (+5,6%)` | current 113 `active` / 13 `inactive` is domain. The previous value is not: the 5 new rows are 4 active + 1 `inactive`, so the domain gives previous 109 and +4, while the card draws +6 (previous 107). No status-history table exists to model 2 reactivations, so the same-scope conflict stays and **only `previous` = 107 is authored** (row **S5**; 113 − 107 = 6, 6 / 107 = 5,61 %) | current domain, previous authored · F4b/F4c · 04 |
| Footer | "Hiển thị 1–10 trong 126 khách hàng", "10 / trang", pages « 1 2 3 4 5 … 13 » | 126 / 10 → 13 pages | domain · F4b · 04 |
| Filters | "Tìm kiếm theo tên khách hàng…", "Trạng thái: Tất cả", "Loại khách hàng: Tất cả" | UI copy | out of seed scope |

Composition of the 126 (so the counts above hold):

| Block | Rows | Codes | DN / Hộ | active / inactive |
|---|---|---|---|---|
| Existing seed, kept | 8 | KH-0001…KH-0008 (KH-0004 "Trang trại Tây Ninh" *is* page-1 row 6, updated in place) | 7 / 1 | 8 / 0 |
| "Công ty CP DT Solar Long An" (R3, new; owner of NM ĐMT Long An 1) | 1 | KH-0009 | 1 / 0 | 1 / 0 |
| Other 9 page-1 customers (new) | 9 | KH-0010…KH-0018 (rows 1, 2, 3, 4, 5, 7, 8, 9, 10 in that order) | 7 / 2 | 7 / 2 |
| Filler customers | 108 | KH-0019…KH-0126 | 83 / 25 | 97 / 11 |
| **Total** | **126** | | **98 / 28** | **113 / 13** |

R3: "Công ty CP Năng lượng Long An" (KH-0001) stays, because projects/add selects it; only its capitalisation changes to the literal "Công ty CP Năng Lượng Long An" (design 01). "Công ty CP DT Solar Long An" is a separate row. Filler customers: names from a Vietnamese company/farm pool, `province` from the 8 provinces used elsewhere, deterministic by code index; none carries a figure from a design.

### 2.2 Page 1 (default order) and detail panel

Rows are the first 10 under the list's default order. The screenshot order is **not** name-sorted (today's API default is `name`), so the spec requires **default sort = `created_at desc, id desc`** for all orgs (decided, Q1; today's API default `name` changes) and gives page-1 these explicit `created_at` values (VN [UTC]):

| # | Tên khách hàng | Loại | Khu vực | Số công trình | Công suất | Trạng thái | created_at VN [UTC] | Code |
|---|---|---|---|---|---|---|---|---|
| 1 | Công ty CP ABC Solar | Doanh nghiệp | TP. Hồ Chí Minh | 12 | 18,50 MWp | Đang hoạt động | 19/01/2025 10:00 [03:00Z] (in window) | KH-0010 |
| 2 | Nhà máy Gỗ An Phát | Doanh nghiệp | Bình Dương | 5 | 8,20 MWp | Đang hoạt động | 19/01/2025 09:59 [02:59Z] (in window) | KH-0011 |
| 3 | Trang trại Bình Minh | Hộ sản xuất | Tây Ninh | 3 | 2,40 MWp | Đang hoạt động | 19/01/2025 09:58 [02:58Z] (in window) | KH-0012 |
| 4 | Kho lạnh Bình Dương | Doanh nghiệp | Bình Dương | 4 | 5,60 MWp | Tạm ngừng | 19/01/2025 09:57 [02:57Z] (in window) | KH-0013 |
| 5 | Nhà máy Cần Thơ | Doanh nghiệp | Cần Thơ | 6 | 7,80 MWp | Đang hoạt động | 19/01/2025 09:56 [02:56Z] (in window) | KH-0014 |
| 6 | Trang trại Tây Ninh | Hộ sản xuất | Tây Ninh | 2 | 1,20 MWp | Đang hoạt động | 12/01/2025 11:00 [04:00Z] | KH-0004 |
| 7 | Công ty TNHH Minh Long | Doanh nghiệp | Đồng Nai | 7 | 10,00 MWp | Đang hoạt động | 12/01/2025 10:59 [03:59Z] | KH-0015 |
| 8 | Nhà máy Việt Phát | Doanh nghiệp | Long An | 4 | 6,40 MWp | Đang hoạt động | 12/01/2025 10:58 [03:58Z] | KH-0016 |
| 9 | Công ty CP Nam Việt | Doanh nghiệp | TP. Hồ Chí Minh | 5 | 4,90 MWp | Đang hoạt động | 12/01/2025 10:57 [03:57Z] | KH-0017 |
| 10 | Hợp tác xã Nông nghiệp Hòa Phú | Hộ sản xuất | Đồng Nai | 3 | 2,10 MWp | Tạm ngừng | 12/01/2025 10:56 [03:56Z] | KH-0018 |

All 10 rows `[domain · F4b · 04]`. "Số công trình" and "Công suất" are computed from site rows (section 3.2); the page-1 totals are 51 sites / 67,10 MWp. All other customers and the 8 pre-existing rows get `created_at` before 12/01/2025 10:00 VN (schedule: `created_at(i)` = 2024-04-15 09:00 VN + 2 days × i for the 116 other customers, i = 0…115: first 15/04/2024 09:00 VN [02:00Z], last 01/12/2024 09:00 VN [02:00Z]; so exactly rows 1–5 fall in 14–20/01 and the other 121 existed on 14/01 00:00).

Detail panel (row 1, "Công ty CP ABC Solar") `[domain · F4b · 04]`: status chip "Đang hoạt động"; **Người liên hệ** "Anh Nguyễn Văn Minh" with the role "Giám đốc kỹ thuật" below; **Điện thoại** "0903 123 456"; **Email** "minh.nguyen@abcsolar.vn"; **Khu vực** "TP. Hồ Chí Minh"; **Tổng số công trình** 12; **Tổng công suất** "18,50 MWp"; button "Xem chi tiết khách hàng". Storage (decided, Q2): `contact_name = "Nguyễn Văn Minh"`, `contact_salutation = "Anh"` (new column, F2 #67), `contact_title = "Giám đốc kỹ thuật"` (the role, existing column), `phone`, `email`, `province = "TP. Hồ Chí Minh"`; the panel renders "Anh Nguyễn Văn Minh" with the role below. Other customers' contacts are not shown anywhere: fillers get generated demo contacts.

### 2.3 Customer used by design 05 (drawer)

"Công ty CP DT Solar Long An" (KH-0009, DN, active, `province` Long An, `created_at` 20/10/2024 09:00 VN [02:00Z]): `contact_name = "Trần Quốc Bảo"`, `contact_salutation = "Anh"` (F2 #67), `phone = "0912 345 678"`, `email = "bao.tran@dtsolar.com.vn"`, role empty. The drawer renders `Liên hệ = "Anh Trần Quốc Bảo – 0912 345 678"`. `[domain · F4b · 05]`.

## 3. Sites and capacity: designs 07, 04, 06 (owner F4b)

### 3.1 Totals

| Figure | Value | Derivation | Tag · owner · design |
|---|---|---|---|
| Số công trình | **158**, `▲ +3 (+1,9%)` | 158 site rows, 3 created in the window (section 3.3), previous 155; 3 / 155 = 1,94 % | domain · F4b · 07 |
| Công suất quản lý | **86,24 MWp**, `▲ +2,80 MWp (+3,4%)` | Σ `capacity_kwp` over 158 sites = 86.240; the 3 new sites sum 2.800; previous 83.440; 2.80 / 83.44 = 3,36 % | domain · F4b · 07 |
| Donut "158 công trình" | **130 / 20 / 8** `dang_hoat_dong` / `giam_hieu_suat` / `su_co` | counts of `sites.status`, recounted in the table below | domain · F4b · 07 |
| Donut percentages | "82,3%", "12,7%", "5,0%" | 130/158 = 82,28; 20/158 = 12,66; 8/158 = 5,06 → plain rounding gives **5,1**, the design says 5,0 (sums to 100,0). Labels served from summary row **S2** | authored · F4c · 07 |

Status recount (158 sites; named = the 11 fixture sites, filler = generated):

| Block | Sites | `dang_hoat_dong` | `giam_hieu_suat` | `su_co` |
|---|---|---|---|---|
| Existing named sites | 10 | 6 (`long-an-2`, `tay-ninh`, `tay-ninh-2`, `dong-nai-det-may`, `binh-thuan-vlxd`, `kcn-da-nang`) | 3 (`long-an-1`, `binh-duong-kho-lanh`, `can-tho`) | 1 (`ba-ria-gom-su`) |
| `tram-mai-can-tho` (new) | 1 | 1 | 0 | 0 |
| Filler: 44 on page-1 customers (12+5+3+3+4+0+5+4+5+3) + 103 on other customers | 147 | 123 | 17 | 7 |
| **Total** | **158** | **130** | **20** | **8** |

7 + 123 = 130, 3 + 17 = 20, 1 + 7 = 8, 130 + 20 + 8 = 158. Percentages (domain counts): 130/158 = 82,28 %, 20/158 = 12,66 %, 8/158 = 5,06 %.
| 06 header chip "86,24 MWp" for NM ĐMT Long An 1 | 86,24 MWp | contradicts the domain: Long An 1 = 5.200 kWp (below). Retired (#157): the site header shows the domain 5.200 kWp (S6 removed) | authored · F4c · 06 |

### 3.2 Capacity budget (what makes the customer rows and the 86,24 total exact)

Page-1 customers own the sites below (sites are re-parented by the seed where needed; named sites are seed-owned fixtures updated by `slug`). "Filler" sites are generated (`slug` `kh<code>-<n>`, province of the customer, `capacity_kwp` by the budget).

| Customer (page-1 row) | Sites | Σ kWp | Named sites inside | Filler sites |
|---|---|---|---|---|
| 1 ABC Solar | 12 | 18.500 | – | 12 |
| 2 Nhà máy Gỗ An Phát | 5 | 8.200 | – | 5 |
| 3 Trang trại Bình Minh | 3 | 2.400 | – | 3 |
| 4 Kho lạnh Bình Dương | 4 | 5.600 | `binh-duong-kho-lanh` 1.200 (re-parented from KH-0002) | 3 (4.400) |
| 5 Nhà máy Cần Thơ | 6 | 7.800 | `can-tho` 2.400 (from KH-0003); **`tram-mai-can-tho` "Trạm mái Cần Thơ" 600 (new)** | 4 (4.800) |
| 6 Trang trại Tây Ninh | 2 | 1.200 | `tay-ninh` **600** (was 1.800), `tay-ninh-2` **600** (was 1.500) | 0 |
| 7 Công ty TNHH Minh Long | 7 | 10.000 | `dong-nai-det-may` 2.100 (from KH-0005), `binh-thuan-vlxd` 6.400 (from KH-0006) | 5 (1.500) |
| 8 Nhà máy Việt Phát | 4 | 6.400 | – (two older: 2.600 + 1.600; two new: 1.400 + 800) | 4 |
| 9 Công ty CP Nam Việt | 5 | 4.900 | – | 5 |
| 10 Hợp tác xã Nông nghiệp Hòa Phú | 3 | 2.100 | – | 3 |
| **Page 1** | **51** | **67.100** | | |
| All other customers | **107** | **19.140** | `long-an-1` 5.200 (KH-0009, vendor **Sungrow**, was Huawei), `long-an-2` 3.800 (KH-0001, Huawei; F4b renames it "NM ĐMT Long An 3", slug unchanged, decided Q9), `ba-ria-gom-su` 950 (KH-0007), `kcn-da-nang` 3.100 (KH-0008) = 13.050 | 103 sites, Σ 6.090 |
| **Org** | **158** | **86.240** | | |

`[domain · F4b · 04/07]` (re-basing and re-parenting accepted, Q6). The only existing capacities that change are Tây Ninh (1.800 → 600) and Tây Ninh 2 (1.500 → 600). Without that, 28,45 MWp of existing sites would not fit under 86,24 MWp once page 1 owns 67,10. Long An 1's vendor becomes Sungrow (design 06 "Inverter: Sungrow"); Long An 2 stays Huawei (design 01 default "Huawei").

### 3.3 Sites created inside the window (domain delta +3 / +2,80 MWp)

| Site | Customer | kWp | created_at VN [UTC] |
|---|---|---|---|
| Trạm mái Cần Thơ (`tram-mai-can-tho`) | Nhà máy Cần Thơ | 600 | 15/01/2025 14:00 [07:00Z] |
| NM ĐMT Việt Phát 3 | Nhà máy Việt Phát | 1.400 | 16/01/2025 09:30 [02:30Z] |
| NM ĐMT Việt Phát 4 | Nhà máy Việt Phát | 800 | 17/01/2025 10:15 [03:15Z] |

Σ = 2.800 kWp. **Creation schedule for the other 155 sites** (all before the previous window, so the 7-day deltas hold): order = the 10 existing named sites in seed order, then filler sites by customer code and `n` (the 3 window sites excluded); `created_at(i)` = 2024-05-01 09:00 VN + 38 h × i for i = 0…154. First (i = 0): 01/05/2024 09:00 VN [01/05/2024 02:00Z]. Last (i = 154): 31/12/2024 05:00 VN [30/12/2024 22:00Z]. Hence 155 sites exist at 14/01/2025 00:00 (and at 07/01), exactly 3 are created in 14–20/01, giving +3 (155 → 158, 3 / 155 = 1,94 %) and +2.800 kWp (83.440 → 86.240). `[domain · F4b · 07]`

### 3.4 Devices that other figures depend on

| Site | Devices | Needed by |
|---|---|---|
| NM ĐMT Long An 1 | `INV-01` … `INV-07` (names "String 1"… for 01–03) | 06 table (01–03), 02 alert #7 (INV-07), alert #1/#5/#9 (INV-02), 05 card (INV-02) |
| Kho lạnh Bình Dương | `INV-01` … `INV-03` | 02 alerts #2 (INV-03), #6, #10 |
| Nhà máy Cần Thơ | `INV-01`, `INV-02` | 02 alerts #3, #8, #11 |
| Trang trại Tây Ninh | `INV-01` | 02 alerts #4, #12 |

Display codes stay `INV-xx` (R3). The text "IV-01 / IV-02 / IV-03" appears only inside authored ticket issue text (section 7.4). `[domain · F4b · 02, 05, 06]`. Device serial convention is the existing `LONG-AN-1-INV-02` style.

## 4. Dashboard: design 07 (owner F4c)

Default range = 14/01–20/01/2025. Authored rows are served only to a `demo_now` org and only on an **exact window match**: the request's resolved `[from, to)` instants must equal the instants of the row's range key (below). Any other window, including a shifted 7-day one, computes from domain rows.

**Window keys.** A range key is a pair of inclusive Vietnam days. It translates to UTC instants with `[from, to)` semantics: `from` = Vietnam midnight of the first day, `to` = Vietnam midnight of the day after the last day. **W7** = `2025-01-14..2025-01-20` = `[2025-01-13T17:00:00Z, 2025-01-20T17:00:00Z)`. **D20** = `2025-01-20..2025-01-20` = `[2025-01-19T17:00:00Z, 2025-01-20T17:00:00Z)`. A row is served only when the request's resolved `[from, to)` instants equal the row's instants exactly on both bounds.

| Figure | Value | Tag · owner | Notes |
|---|---|---|---|
| KPI Tổng khách hàng | 126, `▲ +5 (+4,1%) so với 7 ngày trước` | domain · F4b/F4c | section 2.1 |
| KPI Số công trình | 158, `▲ +3 (+1,9%)` | domain · F4b/F4c | section 3.1 |
| KPI Công suất quản lý | 86,24 MWp, `▲ +2,80 MWp (+3,4%)` | domain · F4b/F4c | section 3.1 |
| KPI Sự cố mở | **7**, `▼ -4 (-36,4%)` (red value, delta ASCII hyphen as drawn) | current domain, previous authored · F4c | current 7 = count of `alerts.status = 'mo'` (alerts #1–5, #7, #9 of section 6), domain. Previous 11 cannot be derived: no alert before 14/01 is seeded, so the domain previous is 0 and would draw 7 vs 0 where the card draws -4 / -36,4 %. Only `previous` = 11 is authored (row **S3**; -4 / 11 = -36,36 %) |
| Chart title / total | "Sản lượng điện 7 ngày", "Tổng sản lượng: **405,8 MWh**", `▲ +6,2% so với 7 ngày trước` | authored · F4c | **S1**; previous total 382,1 (405,8 / 382,1 = 1,062) |
| Daily bars 14/01…20/01 (MWh) | 52,1 · 55,3 · 56,7 · 58,9 · 60,1 · 61,5 · 61,2 | authored · F4c | **S1**. Σ = 405,8 ✓. The 20/01 bar is a full-day figure although demo_now is 12:45; only an authored series can show it (contradiction C3) |
| PR line (axis 70–100 %) | 85,4 · 86,8 · 86,4 · 88,0 · 89,5 · 89,8 · 90,5 (%) | authored · F4c | **S1**. Read from marker pixel positions, ±0,5 pt (est.). Does not equal the 78,4 % shown on 06 and in the AI box (C4) |
| Axes / legend | "Sản lượng (MWh)" 0–70, "Hiệu suất (PR)" 70–100 %, legend "Sản lượng (MWh)" / "Hiệu suất (PR)", x labels dd/MM | UI | out of seed scope |
| Donut title | "Trạng thái công trình", centre "158 công trình" | domain · F4b | counts section 3.1 |
| Donut legend | "Đang hoạt động 130 (82,3%)", "Giảm hiệu suất 20 (12,7%)", "Sự cố 8 (5,0%)" | counts domain; percent labels authored (**S2**) | 5,06 → 5,0 (C5) |
| "Cảnh báo gần đây", link "Xem tất cả" | the 4 newest alerts | domain · F4d | alerts #1–#4 of section 6; columns Công trình / Mức độ / Mô tả / Thời gian use `description` and `detected_at` below |
| AI card "Gợi ý phân tích" + chip "AI" | headline "Công trình NM ĐMT Long An 1 đang có dấu hiệu giảm hiệu suất."; paragraph "Sản lượng 7 ngày gần nhất thấp hơn 18,7% so với mức trung bình của 4 tuần trước (61,8 MWh/ngày). Hiệu suất (PR) ở mức 78,4%, thấp hơn ngưỡng thông thường (~86–90%)."; box "Khuyến nghị: Kiểm tra, vệ sinh tấm pin và rà soát inverter (đặc biệt INV-02) trong 1–2 ngày tới." | authored · F4c | **S4**, copied literally. The numbers inside the text do not reconcile with S1 (C6: 405,8 / 7 = 58,0 MWh/day is 6,2 % under 61,8, not 18,7 %) |

Dashboard "Mô tả" texts (alert `description`, copied literally, ASCII hyphen as drawn) `[authored · F4d · 07]`:

| Alert | Công trình | Mức độ | Mô tả | Thời gian |
|---|---|---|---|---|
| #1 | NM ĐMT Long An 1 | Cao | Sản lượng giảm bất thường (-18,7%) so với mức trung bình 7 ngày. | 20/01/2025 09:24 |
| #2 | Kho lạnh Bình Dương | Trung bình | Mất kết nối inverter INV-03. | 20/01/2025 08:57 |
| #3 | Nhà máy Cần Thơ | Trung bình | Nhiệt độ inverter cao (78°C), vượt ngưỡng khuyến nghị. | 19/01/2025 16:12 |
| #4 | Trang trại Tây Ninh | Thấp | Cần bảo trì định kỳ (còn 3 ngày). | 19/01/2025 10:05 |

Not in design 07 (out of scope): impact metrics from CLAUDE.md (sites replaced, staff time saved, cost saved); they stay in /reports.

## 5. Site monitoring, NM ĐMT Long An 1: design 06 (owner F4c)

Site `long-an-1`, day `2025-01-20` (range key `2025-01-20..2025-01-20`, exact match). Domain records: the site row, devices INV-01…INV-07, existing simulated telemetry. The power, today's energy, the day curve, the header capacity, the weather and the events are authored (PR, its delta and the inverter temperature are domain, below), because the domain site is 5,20 MWp and a 61,2 MWp reading is impossible for it, and because a full-day curve and a day total of 405,8 MWh cannot exist at 12:45 (C1, C2).

| Figure | Value | Tag · owner | Row |
|---|---|---|---|
| Date navigator | "Ngày 20/01/2025" | domain (`orgNow`) | – |
| Header chips | "Long An, Việt Nam" (domain: province + country) · "Inverter: Sungrow" (domain: site vendor, section 3.2) · "Đang kết nối" (domain: site/connector connection status, seeded connected) · capacity chip = domain site capacity (S6 retired, #157) | mixed · F4c | — |
| Công suất hiện tại | **61,2 MWp**, `▲ +2,8 MWp (+4,8%)` (previous 58,4; 2.8 / 58.4 = 4,79 %) | design 06 value; now domain data (#157) | **S7** |
| Sản lượng hôm nay | **405,8 MWh**, `▲ +6,2% so với hôm qua` | design 06 value; now domain data (#157) | **S7** |
| PR | **78,4 %**, `▲ +1,3 điểm %` | domain · F4c | daily aggregates seeded by F4c for `long-an-1`: PR 78,4 % on 20/01 and 77,1 % on 19/01 (78,4 − 77,1 = 1,3 points); exact, so no summary field |
| Nhiệt độ inverter | **52,6 °C**, `Ổn định (trung bình)` | domain · F4c | mean of the 7 inverters' temperature at the 20/01/2025 12:30 VN [05:30Z] samples: INV-01…03 = 51,9 / 74,0 / 52,3 (table below) plus INV-04…07 seeded at 47,0 / 48,0 / 47,5 / 47,5, so Σ = 368,2 and 368,2 / 7 = 52,6. The note is the rule "mean below the 75 °C warning threshold → Ổn định (trung bình)" |
| Chart header | "Đường cong sản lượng trong ngày", "Tổng: 405,8 MWh", `▲ +6,2% so với 19/01` (19/01 total therefore 382,1) | design 06 value; now domain data (#157) | **S8** |
| Chart series (MWp, hourly 05:00…18:00) | 0,0 · 5,8 · 17,3 · 32,0 · 44,0 · 51,0 · 58,0 · **61,2 (12:00)** · 57,4 · 51,6 · 35,6 · 20,0 · 5,8 · 0,4 | design 06 value; now domain data (#157) | **S8** (values other than the 12:00 peak are read from the curve, ±1 MWp, est.) |
| Chart tooltip at 12:00 | "Công suất: 61,2 MWp", "PR: 78,4 %" | design 06 value; now domain data (#157) | **S8** |
| Weather "Thời tiết tại công trình" | 32 °C, "Ít mây"; Độ ẩm 62 %; Gió 3,2 m/s (ĐB); Bức xạ 728 W/m² | authored · F4c | **S9** (wind direction has no column today: stored inside the JSON) |
| "Sự kiện gần đây" (4 events) | below | authored · F4c | **S10** |
| "Danh sách inverter (3 thiết bị tiêu biểu)" | below | domain · F4c | telemetry samples, no summary row |

Events (S10), VN [UTC], title / text copied literally, newest first:

| Time VN [UTC] | Tone | Tiêu đề | Nội dung |
|---|---|---|---|
| 20/01/2025 12:36 [05:36Z] | green ✓ | Hệ thống hoạt động ổn định | Công suất đạt 61,2 MWp, PR 78,4%. |
| 20/01/2025 10:15 [03:15Z] | amber ⚠ | Nhiệt độ inverter cao | INV-02: 74 °C (ngưỡng cảnh báo 75 °C). Đang theo dõi. |
| 20/01/2025 08:57 [01:57Z] | blue ⓘ | Kết nối lại thiết bị | INV-03 đã kết nối trở lại sau 2 phút mất kết nối. |
| 20/01/2025 05:32 [19/01 22:32Z] | green ✓ | Bắt đầu phát điện | Hệ thống bắt đầu phát điện lúc 05:32, công suất 0,6 MWp. |

The latest event (12:36) is before demo_now (12:45) as R1 requires. Link text "Xem tất cả →".

Inverters (domain: devices INV-01…INV-03 of Long An 1 with one telemetry sample each at **20/01/2025 12:30 VN [05:30Z]** seeded by F4c with exactly these values; INV-04…INV-07 get samples at the same instant with temperatures 47,0 / 48,0 / 47,5 / 47,5 °C so the site mean is 52,6 °C; status from the device health seeded with the sample), columns Thiết bị (String/Inverter) · Trạng thái · Điện áp (V) · Dòng điện (A) · Nhiệt độ (°C):

| Thiết bị | Trạng thái | Điện áp (V) | Dòng điện (A) | Nhiệt độ (°C) |
|---|---|---|---|---|
| INV-01 (String 1) | Khỏe mạnh | 1.103,4 | 94,8 | 51,9 |
| INV-02 (String 2) | Cảnh báo nhẹ | 1.101,9 | 95,6 | 74,0 |
| INV-03 (String 3) | Khỏe mạnh | 1.104,7 | 93,9 | 52,3 |

Link "Xem chi tiết →". Out of scope: the Tháng/Năm tabs (no design), the "Tạo lại kịch bản sụt giảm" button (moved to /settings per decision 13).

## 6. Alerts and analyses: designs 02, 07 (owner F4d)

All 12 alerts are **authored rows** (`fixture_key` set on #1 = `alert-la1-output-drop`; others `alert-fx-02` … `alert-fx-12`), `simulated = true`, `detector` not involved: severities deliberately disagree with the detector rule (≥ 25 % cao, ≥ 15 % trung bình, < 15 % not raised): #1 −18,7 % is shown Cao (rule: trung bình), #5 −10,3 %, #8 −6,8 % and #10 −12,4 % would not be raised at all. List header "Danh sách cảnh báo (12)"; footer "Hiển thị 1 – 8 trên 12 cảnh báo", pages 1 2, "Số dòng/trang" 8; default sort Thời gian desc; "Cập nhật: 20/01/2025 10:30" is domain: F1's `lastDetectionAt` field (#66), which the seed sets to 2025-01-20T03:30:00Z (20/01/2025 10:30 VN). No summary row.

New alert types needed (decision 6): `inverter_offline` "Mất kết nối inverter", `high_temperature` "Nhiệt độ cao", `scheduled_maintenance` "Bảo trì định kỳ" (existing `output_drop` "Sản lượng giảm"). Per-type `detail` (structured, used by the 02 "type (detail)" cell): `output_drop {dropPercent}`, `inverter_offline {deviceCode, durationMinutes, exceeds?}`, `high_temperature {temperatureC, thresholdC}`, `scheduled_maintenance {dueInDays}`. `alerts.device_id` becomes nullable (F1 #66, decided Q3): site-level alert #4 has no device; "> 15 phút" on #2 is `detail.exceeds = true`.

| # | detected_at VN [UTC] | Công trình | Device | Loại | Chi tiết (02 cell, copied literally) | Mức độ | status | seen_at | Page / source |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 20/01/2025 09:24 [02:24Z] | NM ĐMT Long An 1 | INV-02 | output_drop | (−18,7% so với TB 7 ngày) | Cao | mo | null | 02 p1 (selected row), 07 |
| 2 | 20/01/2025 08:57 [01:57Z] | Kho lạnh Bình Dương | INV-03 | inverter_offline (`exceeds: true`, `durationMinutes: 15`) | (INV-03, > 15 phút) | Trung bình | mo | null | 02 p1, 07 |
| 3 | 19/01/2025 16:12 [09:12Z] | Nhà máy Cần Thơ | INV-01 | high_temperature | (78°C, vượt ngưỡng) | Trung bình | mo | null | 02 p1, 07 |
| 4 | 19/01/2025 10:05 [03:05Z] | Trang trại Tây Ninh | — (null) | scheduled_maintenance | (còn 3 ngày) | Thấp | mo | 20/01 08:00 | 02 p1, 07 |
| 5 | 18/01/2025 14:26 [07:26Z] | NM ĐMT Long An 1 | INV-02 | output_drop | (−10,3% so với TB 7 ngày) | Trung bình | mo | 19/01 08:00 | 02 p1 |
| 6 | 18/01/2025 09:18 [02:18Z] | Kho lạnh Bình Dương | INV-01 | high_temperature | (72°C, tiệm cận ngưỡng) | Thấp | da_xu_ly | 18/01 10:00 | 02 p1 |
| 7 | 17/01/2025 15:40 [08:40Z] | NM ĐMT Long An 1 | INV-07 | inverter_offline | (INV-07, 5 phút) | Thấp | mo | 18/01 08:00 | 02 p1 |
| 8 | 16/01/2025 11:07 [04:07Z] | Nhà máy Cần Thơ | INV-02 | output_drop | (−6,8% so với TB 7 ngày) | Thấp | da_xu_ly | 16/01 12:00 | 02 p1 |
| 9 | 16/01/2025 09:10 [02:10Z] | NM ĐMT Long An 1 | INV-02 | inverter_offline | (INV-02, 45 phút) | Cao | mo | 16/01 09:15 | 02 p2 (authored, not visible); linked ticket BT-250116-0043 |
| 10 | 15/01/2025 13:20 [06:20Z] | Kho lạnh Bình Dương | INV-02 | output_drop | (−12,4% so với TB 7 ngày) | Trung bình | da_xu_ly | 15/01 14:00 | 02 p2 (authored) |
| 11 | 15/01/2025 07:55 [00:55Z] | Nhà máy Cần Thơ | INV-01 | high_temperature | (76°C, vượt ngưỡng) | Thấp | da_xu_ly | 15/01 08:30 | 02 p2 (authored) |
| 12 | 14/01/2025 16:30 [09:30Z] | Trang trại Tây Ninh | INV-01 | inverter_offline | (INV-01, 8 phút) | Thấp | da_xu_ly | 14/01 17:00 | 02 p2 (authored) |

Page-1 rows #1–#8 `[authored · F4d · 02]` (every cell is from the screenshot); #9–#12 `[authored · F4d · none]` (page 2 is not drawn; dates satisfy "14/01 to 16/01 11:07"). Open alerts (`mo`) = #1–#5, #7, #9 = **7** (feeds dashboard S3 current value). Unseen open (`seen_at` null) = #1, #2, #3 = **3** (bell). Seen timestamps are authored, all ≤ demo_now. Dashboard `description` strings for #1–#4: section 4. Descriptions for #5–#12 follow the same pattern (e.g. "Mất kết nối inverter INV-07.", "Nhiệt độ inverter cao (72°C), tiệm cận ngưỡng khuyến nghị."), authored, not visible.

### 6.1 Fixture analysis for alert #1 (version 1, `analyzer_version = "fixture-v1"`)

Right panel "Phân tích sự cố", chip "AI hỗ trợ". `[authored · F4d · 02]`, all texts literal:

| Field | Value |
|---|---|
| Summary header | "NM ĐMT Long An 1" · "Sản lượng giảm bất thường" · chip "Cao" · "20/01/2025 09:24" · "Giảm 18,7% so với mức trung bình 7 ngày" |
| `cause_code` | `soiling` ("Bám bẩn tấm pin"; added to shared `CAUSE_CODES` by F1, decided Q8) |
| `cause` ("Nguyên nhân chính") | Hiệu suất một nhóm chuỗi (string) giảm do bụi bẩn bám trên bề mặt tấm pin. |
| `confidence` | 0.860 → "Độ tin cậy 86%" |
| `evidence_summary` (narrative, doc-icon paragraph) | AI phân tích dữ liệu sản lượng theo chuỗi, bức xạ và hình ảnh gần nhất, phát hiện nhóm chuỗi S3–S4 (khu vực phía Tây) có hiệu suất thấp hơn ~20–24% so với các chuỗi còn lại trong 24 giờ qua. Không ghi nhận lỗi phần cứng hay cảnh báo inverter. |
| `explanation` ("Giải thích ngắn gọn") | Sản lượng toàn công trình giảm 18,7% chủ yếu do suy giảm hấp thụ bức xạ từ bụi bẩn, tập trung tại khu vực chuỗi S3–S4. Dự kiến có thể phục hồi về mức bình thường sau khi vệ sinh tấm pin. |
| `recommendations` ("Khuyến nghị xử lý") | 1. Kiểm tra hiện trạng thực tế tại khu vực chuỗi S3–S4 (mức độ bám bụi, vật cản). 2. Tổ chức vệ sinh tấm pin (ưu tiên S3–S4) trong 1–2 ngày tới. 3. Theo dõi sản lượng sau vệ sinh trong 24–48 giờ để xác nhận hiệu quả (phục hồi ≥ 90% mức trung bình). |
| `evidence` (collapsed "Xem bằng chứng", not in the screenshot, decision 5) | 3 rows authored: strings S3 and S4 output ~20–24 % below the other strings over the last 24 h; irradiance within normal range (no site-wide loss); no inverter fault or alarm in the window |
| Buttons | "Tạo phiếu bảo trì", "Đánh dấu đã xem" |
| `window` / `coverage` | window 19/01/2025 09:24 → 20/01/2025 09:24 VN [02:24Z → 02:24Z]; coverage full (authored) |

The dashboard AI card (S4) and this panel share the topic but not the numbers (C6, C9); both are copied literally and both stay.

### 6.2 Analyses for alerts #2–#12 (fixture-v1, authored, not visible in any design)

Every alert must open with an analysis (gap 02-28). Short fixtures:

| # | cause_code | cause | Confidence | Recommendations (2 each) |
|---|---|---|---|---|
| 2 | undetermined | Mất kết nối truyền thông của inverter INV-03, chưa rõ nguyên nhân. | 0.640 | Kiểm tra cáp mạng và bộ chuyển đổi truyền thông. Khởi động lại bộ thu thập dữ liệu. |
| 3 | thermal_derating | Nhiệt độ inverter vượt ngưỡng khuyến nghị do thông gió kém. | 0.780 | Kiểm tra quạt tản nhiệt và lưu thông gió. Theo dõi nhiệt độ trong 24 giờ. |
| 4 | undetermined | Đến hạn bảo trì định kỳ theo kế hoạch. | 0.950 | Lập lịch vệ sinh và kiểm tra định kỳ. Chuẩn bị vật tư thay thế. |
| 5 | low_irradiation | Sản lượng giảm nhẹ chủ yếu do bức xạ thấp. | 0.720 | Đối chiếu bức xạ ngày với trung bình. Theo dõi thêm 48 giờ. |
| 6 | thermal_derating | Nhiệt độ inverter tiệm cận ngưỡng. | 0.690 | Kiểm tra quạt tản nhiệt. Theo dõi nhiệt độ. |
| 7 | undetermined | Mất kết nối ngắn của INV-07, tự khôi phục. | 0.600 | Theo dõi tần suất mất kết nối. Kiểm tra tín hiệu truyền thông. |
| 8 | low_irradiation | Sản lượng giảm nhẹ do bức xạ thấp. | 0.700 | Đối chiếu bức xạ. Theo dõi thêm. |
| 9 | undetermined | INV-02 mất kết nối kéo dài, nghi lỗi cáp mạng. | 0.810 | Kiểm tra và thay cáp mạng. Kiểm tra kết nối SCADA. |
| 10 | site_wide_loss | Sản lượng toàn công trình giảm nhẹ so với trung bình 7 ngày. | 0.660 | Kiểm tra bụi bẩn và vật cản. Theo dõi sản lượng. |
| 11 | thermal_derating | Nhiệt độ inverter vượt ngưỡng trong giờ cao điểm. | 0.740 | Kiểm tra thông gió. Giảm tải tạm thời nếu cần. |
| 12 | undetermined | Mất kết nối ngắn của INV-01. | 0.580 | Theo dõi tần suất. Kiểm tra cáp mạng. |

`evidence_summary`, `explanation`, `evidence` for these follow the same shape; their text is free (authored, not visible), as long as it is non-empty and Vietnamese.

## 7. Maintenance: design 05 (owner F4d)

### 7.1 Technicians (6, plus the existing one)

Users with role TECHNICIAN in DTSOLAR (demo values; password = the demo password of the existing seed, nothing new): Nguyễn Văn Hưng `hung.nguyen@dtsolar.vn`, Phạm Quốc Duy `duy.pham@dtsolar.vn`, Võ Đức Hải `hai.vo@dtsolar.vn`, Trần Minh Tâm `tam.tran@dtsolar.vn`, Đỗ Thành Nam `nam.do@dtsolar.vn`, Lê Hoàng Phúc `phuc.le@dtsolar.vn`. The existing Phạm Văn Đức (`tech@dtsolar.vn`) stays and is assigned no ticket. `[domain · F4d · 05]`

### 7.2 Semantics (as decided) and the ticket set

- **open** (Phiếu mở) = tickets that exist at `as_of` and are not `hoan_thanh`; **in progress** (Đang xử lý) = status `dang_xu_ly` at `as_of`; **overdue** (Quá hạn) = open with `due_date < VN date of as_of`, strict (due == today is not overdue; it renders red "(Hôm nay)"); **completed** (Hoàn thành tuần này) = `completed_at` in `[from, to)`. Status at `as_of` is reconstructed from `ticket_events` (last `toStatus` with `created_at ≤ as_of`); `due_date` is the stored value. Delta line: `cur − prev` and `(cur − prev) / prev` in vi-VN with the Unicode minus.
- **Board** (header range): non-completed tickets whose `created_at` is in the range, plus completed tickets whose `completed_at` is in the range. Column counts therefore 6 / 12 / 4 / 38 = 60.
- Event model per ticket: `created` (toStatus `moi_tao`) at `created_at`, `assigned` at the same instant, then one `status_changed` per later transition (`moi_tao → dang_xu_ly → cho_khach_xac_nhan → hoan_thanh`); `completed_at` = the `hoan_thanh` event time; `updated_at` = last event time unless the table gives an explicit value. Tickets are inserted directly (not via `create()`); `ticket_sequences(day, last_value)` is seeded with the highest sequence per creation day (20/01/2025 → 78, so the next ticket created live is BT-250120-0079).

**Deviation from "62 tickets"** (accepted, Q4; supersedes R4's 62): previous completed = 32 needs 32 tickets whose `completed_at` falls in 07–13/01, and those cannot also be the 38 completed in 14–20/01. The set is therefore **94 rows = 62 + 32 older completed**. Nothing on screen changes: the 32 are outside the board range and inside no visible count except the previous "Hoàn thành" figure.

| Group | Rows | Definition | Appears in |
|---|---|---|---|
| **A** | 2 | open, created before 14/01, never completed, due in the past (11/01, 12/01): #1 `moi_tao`, #2 `cho_khach_xac_nhan` | open (cur and prev), overdue (cur and prev); not on the board |
| **P** | 32 | created 05–11/01, completed 07–13/01 (5, 5, 4, 5, 4, 5, 4 per day) | previous completed only |
| **K** | 19 | created before 14/01, completed in 14–20/01 (6, 3, 2, 2, 2, 2, 2 per day). K1–K11 are `dang_xu_ly` at 14/01 00:00 (started before it, their `cho_khach_xac_nhan` event is on/after it); K12–K19 are still `moi_tao` at 14/01 00:00. K1–K4 have `due < 14/01` | previous open (all 19), previous in progress (K1–K11), previous overdue (K1–K4), current completed; board "Hoàn thành" |
| **M** | 19 | created and completed inside the window (done per day 2, 3, 3, 3, 3, 3, 2) | current completed; board "Hoàn thành" |
| **C** | 22 | created in the window, not completed: 6 `moi_tao`, 12 `dang_xu_ly`, 4 `cho_khach_xac_nhan` | current open, in progress; board columns 1–3 |

### 7.3 KPI arithmetic

Current, `as_of` = 20/01/2025 12:45 VN [05:45Z], today = 20/01:

| KPI | Computation | Value |
|---|---|---|
| Phiếu mở | A 2 + C 22 (K and M are completed, P completed) | **24** |
| Đang xử lý | C `dang_xu_ly` 12 (A is `moi_tao`/`cho_khach_xac_nhan`) | **12** |
| Quá hạn | `due < 20/01` among the 24 open: A1 (11/01), A2 (12/01), BT-250114-0031 (due 18/01), BT-250114-0032 (due 19/01). Every other C ticket is due ≥ 20/01 (BT-250116-0043 due 20/01 = today, not overdue) | **4** |
| Hoàn thành tuần này | `completed_at` in [14/01 00:00, 21/01 00:00) VN: K 19 + M 19 | **38** |

Previous, `as_of` = 14/01/2025 00:00 VN [13/01 17:00Z], today = 14/01, window 07/01–13/01:

| KPI | Computation | Value |
|---|---|---|
| Phiếu mở | exist and not completed at `as_of`: A 2 + K 19 (M, C not created yet; P already completed) | **21** |
| Đang xử lý | K1–K11 (K12–K19 and A are not `dang_xu_ly`) | **11** |
| Quá hạn | `due < 14/01`: A1, A2, K1 (BT-250112-0022, due 13/01), K2 (BT-250113-0026, due 13/01), K3 (BT-250113-0027, due 13/01), K4 (due 12/01); K5–K19 are due 14/01–19/01 (not before 14/01) | **6** |
| Hoàn thành | `completed_at` in [07/01 00:00, 14/01 00:00): P 32 | **32** |

Deltas: open +3 / 21 = +14,3 % ✓; in progress +1 / 11 = +9,1 % ✓; overdue −2 / 6 = −33,3 % ✓ (down is good, shown green); completed +6 / 32 = +18,8 % ✓. Cards read `▲ +3 (+14,3%) so với 7 ngày trước`, `▲ +1 (+9,1%)`, `▼ −2 (−33,3%)`, `▲ +6 (+18,8%)`. Board: 22 non-completed created in the window (6 + 12 + 4) + 38 completed = 60. The generator that produced the table below also reproduced 24 / 12 / 4 / 38, 21 / 11 / 6 / 32 and 6 / 12 / 4 / 38 by recomputing from the event times.

Visible overdue side effect: BT-250114-0031 and BT-250114-0032 sit in "Chờ khách xác nhận" with due 18/01 and 19/01, so they count as overdue under the decided semantics.

### 7.4 The 12 visible cards `[authored · F4d · 05]`

The date on a card is the due date for the first three columns and the completion date for "Hoàn thành". Texts literal (including "IV-0x" in issue text; devices stay INV-0x). All 12 must be the first three of their column under the board's default order, which this spec fixes as **`updated_at desc, id desc`** with the explicit `updated_at` values below; every hidden card has an earlier `updated_at` (its last event time), checked in the generator. (Decided, Q5.)

| Col | Code | Prio | Công trình | Vấn đề | Người phụ trách | Card date | updated_at VN |
|---|---|---|---|---|---|---|---|
| Mới tạo | BT-250120-0078 | Cao | NM ĐMT Long An 1 | Cảnh báo giảm sản lượng bất thường (string 3) | Nguyễn Văn Hưng | 22/01/2025 | 20/01 11:50 |
| Mới tạo | BT-250120-0076 | Trung bình | Kho lạnh Bình Dương | Inverter IV-02 báo lỗi quá nhiệt | Trần Minh Tâm | 23/01/2025 | 20/01 11:20 |
| Mới tạo | BT-250119-0075 | Thấp | Trạm mái Cần Thơ | Vệ sinh tấm pin định kỳ (khu B) | Lê Hoàng Phúc | 24/01/2025 | 19/01 16:00 |
| Đang xử lý | BT-250116-0043 (selected) | Cao | NM ĐMT Long An 1 | Inverter INV-02 ngừng hoạt động (mất kết nối) | Phạm Quốc Duy | 20/01/2025 | 20/01 12:10 |
| Đang xử lý | BT-250118-0067 | Trung bình | Nhà máy Cần Thơ | Sản lượng thấp hơn 15% so với dự báo (khu vực A) | Đỗ Thành Nam | 21/01/2025 | 20/01 10:30 |
| Đang xử lý | BT-250118-0065 | Trung bình | Trang trại Tây Ninh | Kiểm tra và siết lại đầu nối DC (dự phòng) | Võ Đức Hải | 22/01/2025 | 20/01 09:15 |
| Chờ khách xác nhận | BT-250115-0038 | Trung bình | Kho lạnh Bình Dương | Đã thay quạt tản nhiệt inverter IV-03 | Nguyễn Văn Hưng | 20/01/2025 | 20/01 12:00 |
| Chờ khách xác nhận | BT-250114-0032 | Thấp | Nhà máy Cần Thơ | Đã vệ sinh tấm pin và hoàn tất kiểm tra | Lê Hoàng Phúc | 19/01/2025 | 20/01 11:00 |
| Chờ khách xác nhận | BT-250114-0031 | Trung bình | NM ĐMT Long An 1 | Đã thay cầu chì DC string 6 | Phạm Quốc Duy | 18/01/2025 | 20/01 10:00 |
| Hoàn thành | BT-250113-0027 | Cao | Trang trại Tây Ninh | Đã xử lý lỗi chạm đất và hệ thống hoạt động ổn định | Võ Đức Hải | 14/01/2025 | 20/01 12:42 |
| Hoàn thành | BT-250113-0026 | Trung bình | Kho lạnh Bình Dương | Đã cập nhật firmware inverter (IV-01) | Đỗ Thành Nam | 14/01/2025 | 20/01 12:41 |
| Hoàn thành | BT-250112-0022 | Thấp | Trạm mái Cần Thơ | Hoàn tất bảo trì định kỳ Q1: vệ sinh, kiểm tra và siết nối | Nguyễn Văn Hưng | 14/01/2025 | 20/01 12:40 |

The digits of the Chờ and Hoàn thành codes are read from the screenshot by eye (est.; consistent with creation days). Hidden tickets (82 rows): `site` cycles over the 5 named sites by row number, `assignee` over the 6 technicians by row number, `title` = pool[row number mod 10] from: Kiểm tra cảnh báo nhiệt độ inverter · Vệ sinh tấm pin định kỳ · Thay thế cầu chì DC string · Kiểm tra mất kết nối thiết bị giám sát · Siết lại đầu nối DC · Cập nhật firmware inverter · Kiểm tra sụt giảm sản lượng theo chuỗi · Thay quạt tản nhiệt inverter · Kiểm tra hệ thống tiếp địa · Khảo sát bóng che khu vực mái (all authored filler). Due dates of hidden C tickets are ≥ 22/01 (never overdue).

### 7.5 Complete ticket and event timeline (94 rows)

`**V**` = one of the 12 visible cards. Group per 7.2. Times are VN, with the UTC value in brackets (`Z`; a date inside the bracket means the UTC date differs). Codes of hidden tickets are authored but unique `(day, seq)`; seq values below are free numbers on the creation day, chosen so that the visible codes stay as drawn (`BT-<yymmdd of created>-<seq>`). `Due` is a date (VN).

| # | Code | Grp | Prio | Status now | Created | → dang_xu_ly | → cho_khach_xac_nhan | → hoan_thanh | Due | updated_at |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | BT-250108-0002 | A | TB | moi_tao | 08/01 09:10 [02:10Z] | — | — | — | 11/01 | = last event |
| 2 | BT-250109-0003 | A | Thấp | cho_khach_xac_nhan | 09/01 10:00 [03:00Z] | 09/01 11:00 [04:00Z] | 10/01 16:00 [09:00Z] | — | 12/01 | = last event |
| 3 | BT-250105-0001 | P | TB | hoan_thanh | 05/01 08:00 [01:00Z] | 05/01 10:00 [03:00Z] | 06/01 15:05 [08:05Z] | 07/01 09:00 [02:00Z] | 07/01 | = last event |
| 4 | BT-250105-0002 | P | Thấp | hoan_thanh | 05/01 09:10 [02:10Z] | 05/01 11:10 [04:10Z] | 06/01 15:06 [08:06Z] | 07/01 09:07 [02:07Z] | 07/01 | = last event |
| 5 | BT-250105-0003 | P | TB | hoan_thanh | 05/01 10:20 [03:20Z] | 05/01 12:20 [05:20Z] | 06/01 15:07 [08:07Z] | 07/01 09:14 [02:14Z] | 07/01 | = last event |
| 6 | BT-250105-0004 | P | Cao | hoan_thanh | 05/01 11:30 [04:30Z] | 05/01 13:30 [06:30Z] | 06/01 15:08 [08:08Z] | 07/01 09:21 [02:21Z] | 07/01 | = last event |
| 7 | BT-250105-0005 | P | TB | hoan_thanh | 05/01 12:40 [05:40Z] | 05/01 14:40 [07:40Z] | 06/01 15:09 [08:09Z] | 07/01 09:28 [02:28Z] | 07/01 | = last event |
| 8 | BT-250106-0001 | P | Thấp | hoan_thanh | 06/01 08:00 [01:00Z] | 06/01 10:00 [03:00Z] | 07/01 15:05 [08:05Z] | 08/01 09:00 [02:00Z] | 08/01 | = last event |
| 9 | BT-250106-0002 | P | TB | hoan_thanh | 06/01 09:10 [02:10Z] | 06/01 11:10 [04:10Z] | 07/01 15:06 [08:06Z] | 08/01 09:07 [02:07Z] | 08/01 | = last event |
| 10 | BT-250106-0003 | P | Cao | hoan_thanh | 06/01 10:20 [03:20Z] | 06/01 12:20 [05:20Z] | 07/01 15:07 [08:07Z] | 08/01 09:14 [02:14Z] | 08/01 | = last event |
| 11 | BT-250106-0004 | P | TB | hoan_thanh | 06/01 11:30 [04:30Z] | 06/01 13:30 [06:30Z] | 07/01 15:08 [08:08Z] | 08/01 09:21 [02:21Z] | 08/01 | = last event |
| 12 | BT-250106-0005 | P | Thấp | hoan_thanh | 06/01 12:40 [05:40Z] | 06/01 14:40 [07:40Z] | 07/01 15:09 [08:09Z] | 08/01 09:28 [02:28Z] | 08/01 | = last event |
| 13 | BT-250107-0001 | P | TB | hoan_thanh | 07/01 08:00 [01:00Z] | 07/01 10:00 [03:00Z] | 08/01 15:05 [08:05Z] | 09/01 09:00 [02:00Z] | 09/01 | = last event |
| 14 | BT-250107-0002 | P | Cao | hoan_thanh | 07/01 09:10 [02:10Z] | 07/01 11:10 [04:10Z] | 08/01 15:06 [08:06Z] | 09/01 09:07 [02:07Z] | 09/01 | = last event |
| 15 | BT-250107-0003 | P | TB | hoan_thanh | 07/01 10:20 [03:20Z] | 07/01 12:20 [05:20Z] | 08/01 15:07 [08:07Z] | 09/01 09:14 [02:14Z] | 09/01 | = last event |
| 16 | BT-250107-0004 | P | Thấp | hoan_thanh | 07/01 11:30 [04:30Z] | 07/01 13:30 [06:30Z] | 08/01 15:08 [08:08Z] | 09/01 09:21 [02:21Z] | 09/01 | = last event |
| 17 | BT-250108-0001 | P | TB | hoan_thanh | 08/01 08:00 [01:00Z] | 08/01 10:00 [03:00Z] | 09/01 15:05 [08:05Z] | 10/01 09:00 [02:00Z] | 10/01 | = last event |
| 18 | BT-250108-0003 | P | Cao | hoan_thanh | 08/01 09:10 [02:10Z] | 08/01 11:10 [04:10Z] | 09/01 15:06 [08:06Z] | 10/01 09:07 [02:07Z] | 10/01 | = last event |
| 19 | BT-250108-0004 | P | TB | hoan_thanh | 08/01 10:20 [03:20Z] | 08/01 12:20 [05:20Z] | 09/01 15:07 [08:07Z] | 10/01 09:14 [02:14Z] | 10/01 | = last event |
| 20 | BT-250108-0005 | P | Thấp | hoan_thanh | 08/01 11:30 [04:30Z] | 08/01 13:30 [06:30Z] | 09/01 15:08 [08:08Z] | 10/01 09:21 [02:21Z] | 10/01 | = last event |
| 21 | BT-250108-0006 | P | TB | hoan_thanh | 08/01 12:40 [05:40Z] | 08/01 14:40 [07:40Z] | 09/01 15:09 [08:09Z] | 10/01 09:28 [02:28Z] | 10/01 | = last event |
| 22 | BT-250109-0001 | P | Cao | hoan_thanh | 09/01 08:00 [01:00Z] | 09/01 10:00 [03:00Z] | 10/01 15:05 [08:05Z] | 11/01 09:00 [02:00Z] | 11/01 | = last event |
| 23 | BT-250109-0002 | P | TB | hoan_thanh | 09/01 09:10 [02:10Z] | 09/01 11:10 [04:10Z] | 10/01 15:06 [08:06Z] | 11/01 09:07 [02:07Z] | 11/01 | = last event |
| 24 | BT-250109-0006 | P | Thấp | hoan_thanh | 09/01 10:20 [03:20Z] | 09/01 12:20 [05:20Z] | 10/01 15:07 [08:07Z] | 11/01 09:14 [02:14Z] | 11/01 | = last event |
| 25 | BT-250109-0009 | P | TB | hoan_thanh | 09/01 11:30 [04:30Z] | 09/01 13:30 [06:30Z] | 10/01 15:08 [08:08Z] | 11/01 09:21 [02:21Z] | 11/01 | = last event |
| 26 | BT-250110-0001 | P | Cao | hoan_thanh | 10/01 08:00 [01:00Z] | 10/01 10:00 [03:00Z] | 11/01 15:05 [08:05Z] | 12/01 09:00 [02:00Z] | 12/01 | = last event |
| 27 | BT-250110-0005 | P | TB | hoan_thanh | 10/01 09:10 [02:10Z] | 10/01 11:10 [04:10Z] | 11/01 15:06 [08:06Z] | 12/01 09:07 [02:07Z] | 12/01 | = last event |
| 28 | BT-250110-0007 | P | Thấp | hoan_thanh | 10/01 10:20 [03:20Z] | 10/01 12:20 [05:20Z] | 11/01 15:07 [08:07Z] | 12/01 09:14 [02:14Z] | 12/01 | = last event |
| 29 | BT-250110-0008 | P | TB | hoan_thanh | 10/01 11:30 [04:30Z] | 10/01 13:30 [06:30Z] | 11/01 15:08 [08:08Z] | 12/01 09:21 [02:21Z] | 12/01 | = last event |
| 30 | BT-250110-0009 | P | Cao | hoan_thanh | 10/01 12:40 [05:40Z] | 10/01 14:40 [07:40Z] | 11/01 15:09 [08:09Z] | 12/01 09:28 [02:28Z] | 12/01 | = last event |
| 31 | BT-250111-0001 | P | TB | hoan_thanh | 11/01 08:00 [01:00Z] | 11/01 10:00 [03:00Z] | 12/01 15:05 [08:05Z] | 13/01 09:00 [02:00Z] | 13/01 | = last event |
| 32 | BT-250111-0002 | P | Thấp | hoan_thanh | 11/01 09:10 [02:10Z] | 11/01 11:10 [04:10Z] | 12/01 15:06 [08:06Z] | 13/01 09:07 [02:07Z] | 13/01 | = last event |
| 33 | BT-250111-0005 | P | TB | hoan_thanh | 11/01 10:20 [03:20Z] | 11/01 12:20 [05:20Z] | 12/01 15:07 [08:07Z] | 13/01 09:14 [02:14Z] | 13/01 | = last event |
| 34 | BT-250111-0008 | P | Cao | hoan_thanh | 11/01 11:30 [04:30Z] | 11/01 13:30 [06:30Z] | 12/01 15:08 [08:08Z] | 13/01 09:21 [02:21Z] | 13/01 | = last event |
| 35 | BT-250109-0004 | K | TB | hoan_thanh | 09/01 10:11 [03:11Z] | 09/01 11:21 [04:21Z] | 16/01 09:21 [02:21Z] | 16/01 10:21 [03:21Z] | 14/01 | = last event |
| 36 | BT-250109-0005 | K | TB | hoan_thanh | 09/01 10:19 [03:19Z] | 14/01 10:44 [03:44Z] | 20/01 11:29 [04:29Z] | 20/01 12:29 [05:29Z] | 16/01 | = last event |
| 37 | BT-250109-0007 | K | Cao | hoan_thanh | 09/01 11:12 [04:12Z] | 09/01 12:22 [05:22Z] | 16/01 10:22 [03:22Z] | 16/01 11:22 [04:22Z] | 15/01 | = last event |
| 38 | BT-250109-0008 | K | Cao | hoan_thanh | 09/01 11:20 [04:20Z] | 14/01 11:45 [04:45Z] | 20/01 09:30 [02:30Z] | 20/01 10:30 [03:30Z] | 17/01 | = last event |
| 39 | BT-250110-0002 | K | TB | hoan_thanh | 10/01 08:09 [01:09Z] | 10/01 09:19 [02:19Z] | 15/01 10:19 [03:19Z] | 15/01 11:19 [04:19Z] | 18/01 | = last event |
| 40 | BT-250110-0003 | K | TB | hoan_thanh | 10/01 08:17 [01:17Z] | 14/01 08:42 [01:42Z] | 19/01 09:27 [02:27Z] | 19/01 10:27 [03:27Z] | 14/01 | = last event |
| 41 | BT-250110-0004 | K | Thấp | hoan_thanh | 10/01 09:10 [02:10Z] | 10/01 10:20 [03:20Z] | 15/01 11:20 [04:20Z] | 15/01 12:20 [05:20Z] | 19/01 | = last event |
| 42 | BT-250110-0006 | K | Thấp | hoan_thanh | 10/01 09:18 [02:18Z] | 14/01 09:43 [02:43Z] | 19/01 10:28 [03:28Z] | 19/01 11:28 [04:28Z] | 15/01 | = last event |
| 43 | BT-250111-0003 | K | TB | hoan_thanh | 11/01 10:07 [03:07Z] | 11/01 11:17 [04:17Z] | 14/01 08:00 [01:00Z] | 14/01 12:17 [05:17Z] | 16/01 | = last event |
| 44 | BT-250111-0004 | K | TB | hoan_thanh | 11/01 10:15 [03:15Z] | 14/01 10:40 [03:40Z] | 18/01 10:25 [03:25Z] | 18/01 11:25 [04:25Z] | 18/01 | = last event |
| 45 | BT-250111-0006 | K | Cao | hoan_thanh | 11/01 11:08 [04:08Z] | 11/01 12:18 [05:18Z] | 15/01 09:18 [02:18Z] | 15/01 10:18 [03:18Z] | 17/01 | = last event |
| 46 | BT-250111-0007 | K | Cao | hoan_thanh | 11/01 11:16 [04:16Z] | 14/01 11:41 [04:41Z] | 18/01 11:26 [04:26Z] | 18/01 12:26 [05:26Z] | 19/01 | = last event |
| 47 | BT-250112-0001 | K | TB | hoan_thanh | 12/01 08:05 [01:05Z] | 12/01 09:15 [02:15Z] | 14/01 08:00 [01:00Z] | 14/01 10:15 [03:15Z] | 12/01 | = last event |
| 48 | BT-250112-0002 | K | TB | hoan_thanh | 12/01 08:13 [01:13Z] | 14/01 08:38 [01:38Z] | 17/01 11:23 [04:23Z] | 17/01 12:23 [05:23Z] | 16/01 | = last event |
| 49 | BT-250112-0003 | K | Thấp | hoan_thanh | 12/01 09:06 [02:06Z] | 12/01 10:16 [03:16Z] | 14/01 08:00 [01:00Z] | 14/01 11:16 [04:16Z] | 15/01 | = last event |
| 50 | BT-250112-0004 | K | Thấp | hoan_thanh | 12/01 09:14 [02:14Z] | 14/01 09:39 [02:39Z] | 17/01 09:24 [02:24Z] | 17/01 10:24 [03:24Z] | 17/01 | = last event |
| 51 | BT-250112-0022 **V** | K | Thấp | hoan_thanh | 12/01 10:00 [03:00Z] | 12/01 11:00 [04:00Z] | 14/01 08:30 [01:30Z] | 14/01 09:40 [02:40Z] | 13/01 | 20/01 12:40 [05:40Z] |
| 52 | BT-250113-0026 **V** | K | TB | hoan_thanh | 13/01 08:30 [01:30Z] | 13/01 09:30 [02:30Z] | 14/01 07:50 [00:50Z] | 14/01 09:00 [02:00Z] | 13/01 | 20/01 12:41 [05:41Z] |
| 53 | BT-250113-0027 **V** | K | Cao | hoan_thanh | 13/01 09:00 [02:00Z] | 13/01 10:00 [03:00Z] | 14/01 08:10 [01:10Z] | 14/01 09:20 [02:20Z] | 13/01 | 20/01 12:42 [05:42Z] |
| 54 | BT-250114-0030 | M | Thấp | hoan_thanh | 14/01 09:20 [02:20Z] | 14/01 10:20 [03:20Z] | 14/01 12:05 [05:05Z] | 14/01 13:05 [06:05Z] | 15/01 | = last event |
| 55 | BT-250114-0033 | M | TB | hoan_thanh | 14/01 10:21 [03:21Z] | 14/01 11:21 [04:21Z] | 14/01 12:06 [05:06Z] | 14/01 13:06 [06:06Z] | 15/01 | = last event |
| 56 | BT-250114-0034 | M | Cao | hoan_thanh | 14/01 11:22 [04:22Z] | 14/01 12:22 [05:22Z] | 15/01 10:17 [03:17Z] | 15/01 11:17 [04:17Z] | 16/01 | = last event |
| 57 | BT-250115-0039 | M | TB | hoan_thanh | 15/01 09:23 [02:23Z] | 15/01 10:23 [03:23Z] | 15/01 12:08 [05:08Z] | 15/01 13:08 [06:08Z] | 16/01 | = last event |
| 58 | BT-250115-0041 | M | Thấp | hoan_thanh | 15/01 10:24 [03:24Z] | 15/01 11:24 [04:24Z] | 16/01 09:19 [02:19Z] | 16/01 10:19 [03:19Z] | 17/01 | = last event |
| 59 | BT-250116-0045 | M | Cao | hoan_thanh | 16/01 09:26 [02:26Z] | 16/01 10:26 [03:26Z] | 16/01 12:11 [05:11Z] | 16/01 13:11 [06:11Z] | 17/01 | = last event |
| 60 | BT-250116-0047 | M | TB | hoan_thanh | 16/01 10:27 [03:27Z] | 16/01 11:27 [04:27Z] | 17/01 09:22 [02:22Z] | 17/01 10:22 [03:22Z] | 18/01 | = last event |
| 61 | BT-250116-0048 | M | TB | hoan_thanh | 16/01 11:25 [04:25Z] | 16/01 12:25 [05:25Z] | 16/01 13:10 [06:10Z] | 16/01 14:10 [07:10Z] | 17/01 | = last event |
| 62 | BT-250116-0049 | M | Thấp | hoan_thanh | 16/01 11:28 [04:28Z] | 16/01 12:28 [05:28Z] | 17/01 10:23 [03:23Z] | 17/01 11:23 [04:23Z] | 18/01 | = last event |
| 63 | BT-250117-0052 | M | TB | hoan_thanh | 17/01 09:29 [02:29Z] | 17/01 10:29 [03:29Z] | 17/01 12:14 [05:14Z] | 17/01 13:14 [06:14Z] | 18/01 | = last event |
| 64 | BT-250117-0053 | M | Thấp | hoan_thanh | 17/01 09:32 [02:32Z] | 17/01 10:32 [03:32Z] | 18/01 08:27 [01:27Z] | 18/01 09:27 [02:27Z] | 19/01 | = last event |
| 65 | BT-250117-0055 | M | Cao | hoan_thanh | 17/01 10:30 [03:30Z] | 17/01 11:30 [04:30Z] | 18/01 09:25 [02:25Z] | 18/01 10:25 [03:25Z] | 19/01 | = last event |
| 66 | BT-250117-0056 | M | TB | hoan_thanh | 17/01 11:31 [04:31Z] | 17/01 12:31 [05:31Z] | 18/01 10:26 [03:26Z] | 18/01 11:26 [04:26Z] | 19/01 | = last event |
| 67 | BT-250118-0062 | M | TB | hoan_thanh | 18/01 09:35 [02:35Z] | 18/01 10:35 [03:35Z] | 19/01 08:30 [01:30Z] | 19/01 09:30 [02:30Z] | 20/01 | = last event |
| 68 | BT-250118-0063 | M | TB | hoan_thanh | 18/01 10:33 [03:33Z] | 18/01 11:33 [04:33Z] | 18/01 12:18 [05:18Z] | 18/01 13:18 [06:18Z] | 19/01 | = last event |
| 69 | BT-250118-0064 | M | Thấp | hoan_thanh | 18/01 10:36 [03:36Z] | 18/01 11:36 [04:36Z] | 20/01 09:31 [02:31Z] | 20/01 10:31 [03:31Z] | 21/01 | = last event |
| 70 | BT-250118-0066 | M | Cao | hoan_thanh | 18/01 11:34 [04:34Z] | 18/01 12:34 [05:34Z] | 19/01 10:29 [03:29Z] | 19/01 11:29 [04:29Z] | 20/01 | = last event |
| 71 | BT-250119-0072 | M | Cao | hoan_thanh | 19/01 09:38 [02:38Z] | 19/01 10:38 [03:38Z] | 20/01 08:33 [01:33Z] | 20/01 09:33 [02:33Z] | 21/01 | = last event |
| 72 | BT-250119-0074 | M | TB | hoan_thanh | 19/01 11:37 [04:37Z] | 19/01 12:37 [05:37Z] | 19/01 13:22 [06:22Z] | 19/01 14:22 [07:22Z] | 20/01 | = last event |
| 73 | BT-250114-0028 | C | TB | dang_xu_ly | 14/01 08:10 [01:10Z] | 14/01 09:30 [02:30Z] | — | — | 22/01 | = last event |
| 74 | BT-250114-0031 **V** | C | TB | cho_khach_xac_nhan | 14/01 08:15 [01:15Z] | 14/01 09:00 [02:00Z] | 17/01 16:00 [09:00Z] | — | 18/01 | 20/01 10:00 [03:00Z] |
| 75 | BT-250114-0032 **V** | C | Thấp | cho_khach_xac_nhan | 14/01 08:45 [01:45Z] | 14/01 10:00 [03:00Z] | 18/01 15:20 [08:20Z] | — | 19/01 | 20/01 11:00 [04:00Z] |
| 76 | BT-250114-0029 | C | Thấp | cho_khach_xac_nhan | 14/01 09:11 [02:11Z] | 14/01 10:31 [03:31Z] | 16/01 15:05 [08:05Z] | — | 22/01 | = last event |
| 77 | BT-250115-0037 | C | Cao | dang_xu_ly | 15/01 08:13 [01:13Z] | 15/01 09:33 [02:33Z] | — | — | 25/01 | = last event |
| 78 | BT-250115-0038 **V** | C | TB | cho_khach_xac_nhan | 15/01 08:30 [01:30Z] | 15/01 09:45 [02:45Z] | 19/01 16:30 [09:30Z] | — | 20/01 | 20/01 12:00 [05:00Z] |
| 79 | BT-250115-0040 | C | TB | dang_xu_ly | 15/01 10:12 [03:12Z] | 15/01 11:32 [04:32Z] | — | — | 24/01 | = last event |
| 80 | BT-250116-0044 | C | TB | dang_xu_ly | 16/01 09:14 [02:14Z] | 16/01 10:34 [03:34Z] | — | — | 22/01 | = last event |
| 81 | BT-250116-0043 **V** | C | Cao | dang_xu_ly | 16/01 09:24 [02:24Z] | 16/01 10:15 [03:15Z] | — | — | 20/01 | 20/01 12:10 [05:10Z] |
| 82 | BT-250116-0046 | C | Thấp | dang_xu_ly | 16/01 10:15 [03:15Z] | 16/01 11:35 [04:35Z] | — | — | 23/01 | = last event |
| 83 | BT-250117-0050 | C | TB | dang_xu_ly | 17/01 08:16 [01:16Z] | 17/01 09:36 [02:36Z] | — | — | 24/01 | = last event |
| 84 | BT-250117-0051 | C | Cao | moi_tao | 17/01 09:17 [02:17Z] | — | — | — | 26/01 | = last event |
| 85 | BT-250117-0054 | C | TB | moi_tao | 17/01 10:18 [03:18Z] | — | — | — | 27/01 | = last event |
| 86 | BT-250118-0065 **V** | C | TB | dang_xu_ly | 18/01 08:05 [01:05Z] | 18/01 09:30 [02:30Z] | — | — | 22/01 | 20/01 09:15 [02:15Z] |
| 87 | BT-250118-0060 | C | Thấp | dang_xu_ly | 18/01 08:19 [01:19Z] | 18/01 09:39 [02:39Z] | — | — | 23/01 | = last event |
| 88 | BT-250118-0061 | C | TB | dang_xu_ly | 18/01 09:20 [02:20Z] | 18/01 10:40 [03:40Z] | — | — | 24/01 | = last event |
| 89 | BT-250118-0067 **V** | C | TB | dang_xu_ly | 18/01 09:40 [02:40Z] | 18/01 11:00 [04:00Z] | — | — | 21/01 | 20/01 10:30 [03:30Z] |
| 90 | BT-250119-0071 | C | TB | moi_tao | 19/01 08:22 [01:22Z] | — | — | — | 25/01 | = last event |
| 91 | BT-250119-0073 | C | Cao | dang_xu_ly | 19/01 10:21 [03:21Z] | 19/01 11:41 [04:41Z] | — | — | 25/01 | = last event |
| 92 | BT-250119-0075 **V** | C | Thấp | moi_tao | 19/01 15:10 [08:10Z] | — | — | — | 24/01 | 19/01 16:00 [09:00Z] |
| 93 | BT-250120-0076 **V** | C | TB | moi_tao | 20/01 07:50 [00:50Z] | — | — | — | 23/01 | 20/01 11:20 [04:20Z] |
| 94 | BT-250120-0078 **V** | C | Cao | moi_tao | 20/01 08:20 [01:20Z] | — | — | — | 22/01 | 20/01 11:50 [04:50Z] |

### 7.6 Drawer for BT-250116-0043 `[authored · F4d · 05]`

| Field | Value |
|---|---|
| Header | "BT-250116-0043", chip "Cao" |
| Stepper (events, dd/MM HH:mm VN) | Mới tạo ✓ **16/01 09:24** [02:24Z]; Đang xử lý (current) **16/01 10:15** [03:15Z]; "Chờ xác nhận" —; Hoàn thành —. Short label "Chờ xác nhận" for `cho_khach_xac_nhan` |
| Thông tin chung | Công trình NM ĐMT Long An 1; Vấn đề "Inverter INV-02 ngừng hoạt động (mất kết nối)"; Người phụ trách Phạm Quốc Duy; Hạn xử lý "20/01/2025 (Hôm nay)" in red (due == today, not overdue); Trạng thái chip "Đang xử lý" |
| Thông tin khách hàng | Khách hàng "Công ty CP DT Solar Long An"; Liên hệ "Anh Trần Quốc Bảo – 0912 345 678"; Email "bao.tran@dtsolar.com.vn" (customer KH-0009, section 2.3, through the ticket's site Long An 1) |
| Checklist công việc (3/5) | ✓ Kiểm tra cảnh báo và log inverter · ✓ Kiểm tra nguồn DC (điện áp, dòng) · ✓ Kiểm tra nguồn AC và CB · ☐ Xử lý nguyên nhân (khởi động lại / thay thế) · ☐ Kiểm tra vận hành sau xử lý (≥ 30 phút) |
| Ghi chú | "Đã kiểm tra log: lỗi mất truyền thông. Đang thay cáp mạng và kiểm tra lại kết nối với SCADA." Counter drawn "93/500"; the literal text is 92 characters (decided, Q7: stored literally, the counter shows the real length, a 1–2 character deviation from the mock) |
| Tệp đính kèm (2) | two `files` rows with `entity_type = 'ticket'`, `entity_id` = this ticket (needs the `ticket` registration of the core file-link registry, gap 05-15, a core issue, not this one): `BT-250116-0043-log-inverter-INV-02.txt` (text/plain), `BT-250116-0043-anh-hien-truong.jpg` (image/jpeg); small demo contents, file names invented (the design hides them) |
| Footer | split button "Cập nhật trạng thái" |
| Alert link | `alert_id` = alert #9 of section 6 (INV-02 mất kết nối, detected 16/01 09:10, ticket created 09:24) |

Every other ticket gets a one-line `notes` (or none) and a 5-item default checklist, authored filler.

## 8. `demo_screen_summaries` rows (the full list)

Columns: **screen · metric key · scope · range (exact window) · value JSON · why authored**. Organisation scope = the DTSOLAR organization id; site scope = site `long-an-1`. Rows exist only for DTSOLAR (`demo_now` set). A row is served only on an exact window match (section 4: the request's resolved `[from, to)` instants equal the row's instants on both bounds); the response then carries `authored: true`. Numbers use `.` as the JSON decimal; the UI formats vi-VN. A row is kept only where a same-scope domain figure conflicts or no domain model exists (R2); derivable figures stay domain.

Range keys: **W7** = `2025-01-14..2025-01-20` = `[2025-01-13T17:00:00Z, 2025-01-20T17:00:00Z)`; **D20** = `2025-01-20..2025-01-20` = `[2025-01-19T17:00:00Z, 2025-01-20T17:00:00Z)` (inclusive Vietnam days → `[VN midnight of first day, VN midnight of the day after the last)`).

| Row | screen | metric key | scope | range | value JSON | Why authored (same-scope conflict) |
|---|---|---|---|---|---|---|
| S1 | dashboard | `production.series` | org | W7 | `{"days":["2025-01-14","2025-01-15","2025-01-16","2025-01-17","2025-01-18","2025-01-19","2025-01-20"],"mwh":[52.1,55.3,56.7,58.9,60.1,61.5,61.2],"prPct":[85.4,86.8,86.4,88.0,89.5,89.8,90.5],"totalMwh":405.8,"previousTotalMwh":382.1,"deltaPct":6.2}` | org telemetry exists only for the named sites, and the 20/01 bar is a full day while demo_now is 12:45: the domain org series for W7 differs |
| S2 | dashboard | `siteStatus.labels` | org | W7 | `{"dang_hoat_dong":"82,3","giam_hieu_suat":"12,7","su_co":"5,0"}` (counts stay domain) | domain 8/158 = 5,06 % rounds to 5,1, the card draws 5,0 |
| S3 | dashboard | `kpi.openIncidents.previous` | org | W7 | `{"previous":11}` (current 7 stays domain) | domain previous = 0 (no pre-window alert seeded) vs the drawn -4 / -36,4 % |
| S4 | dashboard | `ai.suggestion` | org | W7 | `{"siteName":"NM ĐMT Long An 1","headline":"Công trình NM ĐMT Long An 1 đang có dấu hiệu giảm hiệu suất.","body":"Sản lượng 7 ngày gần nhất thấp hơn 18,7% so với mức trung bình của 4 tuần trước (61,8 MWh/ngày). Hiệu suất (PR) ở mức 78,4%, thấp hơn ngưỡng thông thường (~86–90%).","recommendation":"Kiểm tra, vệ sinh tấm pin và rà soát inverter (đặc biệt INV-02) trong 1–2 ngày tới."}` | no dashboard-level analysis model exists; its Long An 1 figures (61,8 MWh/day, 7-day vs 4-week baseline) conflict with the same site's analysis #1 (24 h, 7-day mean) and 06 day total (S7) |
| S5 | customers | `kpi.active.previous` | org | W7 | `{"previous":107}` (current 113 stays domain) | domain previous = 109 (new rows 1, 2, 3, 5 active) vs the drawn +6; no status-history table |
| ~~S6~~ | monitoring | `site.header.capacityKwp` | site `long-an-1` | D20 | `{"capacityKwp":86240}` | domain capacity of Long An 1 is 5.200 kWp (C1) · **Retired (#157):** the site shows its own capacity/energy/curve; the org-wide design-06 value is no longer authored onto it. |
| ~~S7~~ | monitoring | `kpi.today` | site `long-an-1` | D20 | `{"powerMwp":61.2,"powerDeltaMwp":2.8,"powerDeltaPct":4.8,"energyMwh":405.8,"energyDeltaPct":6.2,"energyDeltaLabel":"so với hôm qua"}` | power and today's energy only: domain site is 5,2 MWp (61,2 MWp impossible) and a day total of 405,8 MWh cannot exist at 12:45. PR, its delta, inverter temperature and its note are **not** authored (section 5) · **Retired (#157):** the site shows its own capacity/energy/curve; the org-wide design-06 value is no longer authored onto it. |
| ~~S8~~ | monitoring | `curve.day` | site `long-an-1` | D20 | `{"unit":"MWp","hours":["05:00","06:00","07:00","08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00"],"values":[0.0,5.8,17.3,32.0,44.0,51.0,58.0,61.2,57.4,51.6,35.6,20.0,5.8,0.4],"totalMwh":405.8,"deltaPct":6.2,"compareDate":"2025-01-19","tooltip":{"hour":"12:00","powerMwp":61.2,"prPct":78.4}}` | same as S7, and the curve runs past demo_now · **Retired (#157):** the site shows its own capacity/energy/curve; the org-wide design-06 value is no longer authored onto it. |
| S9 | monitoring | `weather` | site `long-an-1` | D20 | `{"tempC":32,"condition":"Ít mây","humidityPct":62,"windMs":3.2,"windDir":"ĐB","irradianceWm2":728}` | **explicit R2 exception**. Lead decision 2026-12-10: weather is an explicit R2 exception because no weather domain model exists; F7 serves it from this row for demo orgs |
| S10 | monitoring | `events.recent` | site `long-an-1` | D20 | the 4 events of section 5 as `[{"at":"2025-01-20T05:36:00Z","tone":"ok","title":"Hệ thống hoạt động ổn định","text":"Công suất đạt 61,2 MWp, PR 78,4%."}, {"at":"2025-01-20T03:15:00Z","tone":"warn","title":"Nhiệt độ inverter cao","text":"INV-02: 74 °C (ngưỡng cảnh báo 75 °C). Đang theo dõi."}, {"at":"2025-01-20T01:57:00Z","tone":"info","title":"Kết nối lại thiết bị","text":"INV-03 đã kết nối trở lại sau 2 phút mất kết nối."}, {"at":"2025-01-19T22:32:00Z","tone":"ok","title":"Bắt đầu phát điện","text":"Hệ thống bắt đầu phát điện lúc 05:32, công suất 0,6 MWp."}]` | no event/timeline model is planned; the texts quote 61,2 MWp / PR 78,4 % which conflict with the domain site |

7 live rows (S1–S5, S9, S10); S6–S8 are retired (#157), and the seed step deletes their leftovers. Removed from the earlier draft because they are derivable: current open incidents (domain count), current active customers (domain count), site connection status (domain), the three featured inverters (telemetry samples at 20/01/2025 12:30 VN [05:30Z]) and the alert list "Cập nhật" time (F1's `lastDetectionAt`, set by the seed to 2025-01-20T03:30:00Z). Rows S1–S5 are served by F4c (S5 seeded by F4b), S9–S10 by F4c. Anything not listed is computed from domain rows, including every non-matching window.

## 9. Projects/add defaults: design 01

The form defaults are UI state, not seed data, except the two lookups that must exist. The save flow itself is a feature (P-issues).

| Figure | Value | Tag · owner |
|---|---|---|
| Tên công trình | "NM ĐMT Long An 2" (decided, Q9: F4b renames the seeded `long-an-2` to "NM ĐMT Long An 3", so saving this default creates a new, unique site) | UI default |
| Khách hàng | "Công ty CP Năng Lượng Long An" must exist as an option: KH-0001, capitalisation updated | domain · F4b |
| Địa chỉ | "Xã Tân Lập, Huyện Thủ Thừa, Tỉnh Long An" | UI default |
| Loại hệ thống | "Điện mặt trời áp mái" | UI default (shared enum) |
| Công suất (kWp) | "1.000,00" | UI default |
| Ngày vận hành | "20/01/2025" (= `orgNow` date) | UI default from the demo clock |
| Hãng inverter / Số lượng inverter | "Huawei" / 10 | UI default; vendor option exists in the connector registry |
| Trạng thái kết nối | "Đã kết nối" | UI default |
| Ghi chú | "Công trình giai đoạn 1, sử dụng inverter Huawei SUN2000-100KTL-M1." counter drawn "68 / 500" (literal text is 66 characters; counter is computed by the UI) | UI default |
| Adapter | "Huawei (FusionSolar)" + info text "Kết nối trực tiếp với nền tảng FusionSolar của Huawei để tự động thu thập dữ liệu sản lượng, hiệu suất và trạng thái thiết bị." | domain (connector registry) · P-issue |
| Map | pin "NM ĐMT Long An 2" near Thủ Thừa; address line repeats the address | out of seed scope (web) |
| Checklist "Thông tin cần chuẩn bị" | 6 items, 3 checked (computed from the form) | out of seed scope (web) |
| Buttons | "Lưu công trình", "Lưu nháp", "Hủy" | out of seed scope |

## 10. Contradiction log

| # | Contradiction | Resolution |
|---|---|---|
| C1 | 86,24 MWp is the org total (07) and the capacity of Long An 1 (06) | org total = domain Σ of 158 sites (section 3); Long An 1 domain capacity 5.200 kWp, the 06 chip is no longer authored (S6 retired, #157) |
| C2 | 405,8 MWh is a 7-day sum (07) and one day's site total (06) | 07 = **S1** (+ domain none); 06 = domain data since S7/S8 were retired (#157) |
| C3 | the 20/01 bar (07) and the 06 curve run to 18:00 while demo_now is 12:45 | authored rows; any other range or day computes from telemetry up to demo_now |
| C4 | the dashboard PR line (≈ 85–90 %, org, 14–20/01) and PR 78,4 % (Long An 1, 06 and its AI text) | not a same-scope conflict: independently authored scoped values (org series **S1** vs site PR (domain telemetry)); both literal |
| C5 | donut 8 / 158 = 5,06 % drawn as 5,0 % | labels **S2** |
| C6 | the 07 AI text (Long An 1: 18,7 % below 61,8 MWh/day) and the org 7-day series | not a same-scope conflict (site text vs org series); the text is copied literally (**S4**); it conflicts only with the same site's 06 day total, which is why it is authored |
| C7 | customers active +6 while total +5 | **S5** |
| C8 | 06 "Inverter: Sungrow" vs seed Huawei for Long An 1 | domain: vendor = Sungrow |
| C9 | 02 analysis says no inverter alert; 07 AI text and 06 mention INV-02 (74 °C, "Cảnh báo nhẹ"); ticket 0043 says INV-02 is offline while 06 shows it connected | texts literal in each place; no reconciliation attempted |
| C10 | 62 tickets (issue) vs previous completed 32 | 94 rows, section 7.2 (accepted, Q4) |
| C11 | Chờ cards due 18/01 and 19/01 are overdue under strict `due < today` | accepted: they are 2 of the 4 overdue |
| C12 | note counters 93/500 and 68/500 vs literal 92 and 66 characters | literal text stored (accepted, Q7) |
| C13 | 04 lists "Kho lạnh Bình Dương", "Nhà máy Cần Thơ", "Trang trại Tây Ninh" as customers; 02/05/07 use the same names as sites | separate customer and site records with the same display name |

## 11. Coverage and decisions

**Coverage by design** (every visible number lands in a section above): 07 → 4, 3.1, 6; 04 → 2, 3; 05 → 7; 06 → 5; 02 → 6; 01 → 9. **Explicitly out of scope** (UI/layout figures, not fixture data): axis ranges and tick values, chart colours, map tile and zoom, checklist ticks on 01, pagination controls beyond the totals, sidebar art, 03 (demo script, not a screen), the bell/tenant dropdown contents beyond the count and the org name.

**Could not place exactly (estimates, ±):** the 7-point PR series (S1, ±0,5 pt), the 13 intermediate curve values (S8, ±1 MWp), the digits of the Chờ and Hoàn thành ticket codes (est.). No figure is unplaced.

**Decisions (Lead answers, 2026-12-10), all folded into the sections above**
- Q1: customers default sort = `created_at desc` for all orgs (2.2).
- Q2: `contact_salutation = "Anh"` (new column, F2 #67), `contact_title` = the role, `contact_name` = the bare name (2.2, 2.3).
- Q3: `alerts.device_id` nullable (F1 #66); "> 15 phút" = `detail.exceeds: true` (6).
- Q4: 94 tickets accepted, R4's 62 superseded (7.2).
- Q5: board order = `updated_at desc`, explicit seed timestamps (7.4).
- Q6: capacity re-basing and re-parenting accepted; Long An 1 vendor Sungrow (3.2).
- Q7: note counters show the real length of the literal text; 1–2 character deviation from the mock (7.6, 9).
- Q8: `soiling` cause code added by F1 and used by the fixture analysis (6.1).
- Q9: F4b renames the seeded `long-an-2` to "NM ĐMT Long An 3" (3.2, 9).
- Overdue "Chờ khách xác nhận" cards BT-250114-0031/0032 count as overdue (7.3).
