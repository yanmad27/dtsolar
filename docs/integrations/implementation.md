# Kết nối inverter: triển khai và pilot

Tracking: #248. PR #249 đã merge (`1eff367`) và deploy lên demo ngày 14/12/2026. CI đã qua migration, API/web tests và build; smoke test trình duyệt demo/health đã qua. Chưa kiểm thử credential hoặc thiết bị hãng. Đọc cùng [nghiên cứu nguồn chính thức](inverter-api-research.md).

## Phạm vi đã viết

| Hãng | API cloud trực tiếp | Nhận dữ liệu chuẩn hóa từ bridge |
|---|---|---|
| Deye | Có code: account token → station/device → device/latest | Có |
| Solis | Có code: HMAC global, stationDetail + inverterList, cursor | Có |
| Huawei | Chưa có adapter Northbound | Có |
| Sungrow | Chưa có adapter iSolarCloud | Có |
| SolaX | Chưa có adapter Developer Portal | Có |
| LuxPower | Chưa có adapter cloud/local gateway | Có |
| GoodWe | Chưa có adapter SEMS/real-time | Có |
| Growatt (vendor cũ) | Chưa có adapter cloud | Có |

Bridge là API nhận dữ liệu đã chuẩn hóa, **không phải adapter gọi cloud tự động**. Cần một tiến trình phía đối tác/operator đọc nguồn được cấp quyền và gửi dữ liệu vào API này. Chưa có tiến trình bridge của từng hãng trong repository. Các native adapter cần API reference được cấp + fixture/pilot rồi mới mở tiếp; không dùng endpoint đoán hoặc scrape portal.

## Chuẩn bị khi đến giai đoạn test

1. Dùng môi trường pilot có PostgreSQL 17 + TimescaleDB, Redis và tổ chức riêng; demo org không nhận dữ liệu thật, trừ ngoại lệ PoC bên dưới.
2. Chạy `npm run db:migrate` để áp dụng `VendorIntegrations1797500000000`; deployment demo đã áp dụng migration này.
3. Với native, đặt `INTEGRATIONS_ENCRYPTION_KEY` là 64 ký tự hex ngẫu nhiên, cùng giá trị trên API và worker. Có thể tạo bằng `openssl rand -hex 32`. Không dùng JWT secret làm khóa. Sao lưu khóa qua kênh quản lý secret; mất/đổi khóa yêu cầu nhập lại credential. Biến đã được chuyển tiếp qua shared env trong compose Dokploy; không có thay đổi deployment đang chạy.
4. Khởi động API, worker và web; vào **Cài đặt → Kết nối inverter**. OWNER/MANAGER có `sites:write` tạo/sửa; người có `sites:read` xem trạng thái. Có thể chọn công trình đã xuất bản.
5. Chọn hãng, mode, external plant ID; nhập config và credential được cấp. Secret được mã hóa AES-256-GCM ở DB, AAD gắn org/site; API chỉ trả cờ hasCredentials. Không log response lỗi từ hãng hoặc gửi credential vào connectorConfig công khai.
6. Bấm **Đồng bộ ngay** (202 đưa vào queue), xem trạng thái sau khoảng 10 giây; worker tự chọn kết nối native đủ điều kiện mỗi phút, khoảng cách hai lần thử ít nhất 5 phút.

Khi tạo kết nối, site chuyển `telemetry_source=vendor`. Dữ liệu mô phỏng cũ được giữ nhưng không đưa vào live monitoring/dashboard. Simulator kiểm tra source dưới site lock từng chunk; thao tác mô phỏng và detector sụt giảm kiểu simulator bị chặn với site thật. Tạm dừng kết nối **không** bật lại simulator. Không có delete connection/source reset để tránh vô tình trộn lịch sử.

Chỉ có một connection/site. Không đổi plant hoặc region sau khi đã có reading; hãy dùng công trình riêng cho một trạm khác. Config mapping và credential có thể cập nhật khi không có lease đồng bộ. Thiết bị live được discovery/import tạo và quản lý; API sửa/xóa thiết bị thủ công bị chặn. Serial đã thuộc site/hãng khác hoặc soft-deleted gây conflict, không âm thầm tái sử dụng.

## Deye native

- Chỉ host cố định `eu1-developer.deyecloud.com` hoặc `us1-developer.deyecloud.com`; config region là `eu|us`. Chưa hỗ trợ India/custom host.
- Credential: appId, appSecret, email, password; companyId nếu dùng ngữ cảnh doanh nghiệp. Password được SHA-256 khi gửi theo sample hãng, token dùng trong một lượt đồng bộ, không lưu vào DTO/log.
- Config: powerKey bắt buộc; dayEnergyKey, totalEnergyKey, temperatureKey tùy chọn. Lấy tên key chính xác từ measurement points/API reference của model; không dùng tên suy đoán. Power cần đơn vị W/kW/MW; energy cần Wh/kWh/MWh. Thiếu key/đơn vị năng lượng → null; thiếu công suất ở thiết bị online → báo lỗi cấu hình.
- Gọi station/detail trước; nếu dùng dayEnergyKey, regionTimezone phải là Asia/Ho_Chi_Minh hoặc Asia/Bangkok. Chưa có adapter timezone tùy ý. Chỉ discovery INVERTER/MICRO_INVERTER, tối đa 20 trang × 100; latest tối đa 10 SN/request.
- Chưa có cơ chế chia chunk/checkpoint cho trạm lớn; lượt vượt ngân sách thời gian sẽ báo lỗi và không ingest dở dang.

## Solis native

- Dùng API global HMAC tại `https://www.soliscloud.com:13333`, credential keyId/keySecret. Chưa có OAuth, CN hoặc forwarding.
- Ký byte body thực gửi với MD5/Base64 + HMAC-SHA1 theo công thức tài liệu; cần kiểm chứng chữ ký ở pilot vì sample tài liệu có khác biệt khoảng trắng.
- Kiểm tra stationDetail đúng trạm và timezone Asia/Ho_Chi_Minh/Asia/Bangkok trước khi dùng bộ đếm ngày. Discovery bằng inverterList với stationId; cursor từ ID cuối + 1, không dùng total=0 để dừng.
- Chuẩn hóa pac/pacStr, etoday/etodayStr, etotal/etotalStr; đơn vị không rõ không tự coi là kW/kWh. Chưa gọi inverterDetail để bổ sung nhiệt độ/điện áp/hybrid; các field đó là null.
- ID API dạng number vượt Number.MAX_SAFE_INTEGER bị từ chối, không làm tròn ngầm. Cần kiểm chứng kiểu/đơn vị/timestamp/status thực tế trên account được cấp.

## Bridge API

Tạo connection mode `bridge`, config `{}`, credentials `{}`; không cần encryption key vì không lưu credential hãng. Bridge dùng tài khoản riêng trong cùng organization có quyền `sites:write` và `monitoring:read`. Dùng login/refresh API hiện có; chưa có service-account/API key mới.

`POST /api/v1/integrations/:id/readings`, Bearer access token, body ví dụ (timestamp thay bằng thời điểm dữ liệu thật):

```json
{
  "readings": [{
    "serial": "REAL-INVERTER-SN",
    "model": "MODEL",
    "recordedAt": "2026-12-14T03:00:00Z",
    "status": "online",
    "powerKw": 12.5,
    "energyTodayKwh": 38.2,
    "energyTotalKwh": 12345.6,
    "voltageV": 230.1,
    "currentA": 18.2,
    "temperatureC": 43,
    "batterySocPercent": null,
    "batteryPowerKw": null,
    "gridPowerKw": null,
    "loadPowerKw": null
  }]
}
```

- 1–500 reading/request; chỉ inverter, không import meter như inverter để tránh cộng đúp. Native nội bộ tối đa 2.000 reading/lượt.
- recordedAt phải có timezone, trong 400 ngày gần đây, tối đa hiện tại +5 phút; timestamp nguồn được lưu tới giây, không thay bằng thời gian fetch. Bộ đếm energyTodayKwh phải thuộc ngày Việt Nam của recordedAt; bridge chịu trách nhiệm chuyển đổi đúng nguồn. Không lấy bộ đếm ngày của timezone khác rồi chỉ đổi timestamp.
- powerKw/energyTodayKwh/energyTotalKwh/voltageV/currentA/loadPowerKw không âm. temperatureC từ -100 đến 300, SOC 0–100. Battery/grid power signed được lưu nguyên; bridge phải thống nhất quy ước chiều với nguồn (chưa dùng để cân bằng năng lượng/UI).
- Không có field → lưu null, không tự tích phân công suất hoặc lấy delta lifetime counter. Bản ghi trùng connection/device/timestamp upsert cả snapshot; gửi đủ metric biết được vì field bỏ qua sẽ thành null. Một request ingest là một transaction.
- Chỉ nhập vào connection bridge đang enabled; native connection từ chối import. Cross-tenant ID không đọc/ghi được (404). JSON/body và giới hạn DTO vẫn áp dụng.

## Monitoring và giới hạn hiện tại

- Live readings có bảng riêng; không ghi vào telemetry_samples/telemetry_daily của simulator.
- Ngày: đường công suất lấy snapshot mới nhất mỗi thiết bị trong bucket 5 phút, chỉ cộng khi đủ các thiết bị đã biết. Bucket thiếu/null được giữ là unknown ở API; day curve hiện bỏ các điểm unknown nên có thể nối qua khoảng thiếu, cần xem thời gian cập nhật.
- Năng lượng ngày: lấy energyTodayKwh của snapshot cuối từng inverter, sau đó cộng; không cộng các snapshot tích lũy. Nếu thiếu năng lượng của thiết bị đã biết, trả null. Ngày thiếu hoàn toàn không được dựng dữ liệu bù. Thêm thiết bị mới có thể khiến các ngày cũ chưa có thiết bị đó trở thành unknown theo quy tắc bảo thủ này.
- Tháng/năm cộng các ngày đã ghi nhận, **không đảm bảo đã đủ mọi ngày**. Dashboard hợp nhất sản lượng thật đã biết với simulated sites còn lại; nguồn mixed vẫn có cờ simulated. Chưa có chỉ số completeness ở dashboard, không dùng tổng này để quyết toán điện.
- Latest quá 20 phút được đánh dấu stale; worker cập nhật site status mỗi phút. Site/day source chứa lastSampleAt/stale; metric thời tiết/PR không được mô phỏng cho site thật. Không có irradiance thì PR là null.
- Lưu hybrid metrics nhưng chưa có UI hybrid. Month/year chưa tổng hợp per-inverter energy. Chưa có alarm ingestion, historical cloud backfill, vendor-specific fault mapping hoặc interval-based detector cho live sources. Có thể gửi snapshot lịch sử hợp lệ qua bridge.
- Native poll: một worker concurrency=1; request cách nhau khoảng 1,1 giây; timeout mỗi request 20 giây, ngân sách lượt khoảng 85 giây trước request kế tiếp, lease DB 120 giây chống hai lượt cùng connection. HTTP 429 Retry-After dạng số được tôn trọng tới 1 ngày; lỗi khác đợi poll tối thiểu 5 phút, không retry dồn. Không chạy nhiều worker integration cùng app credential khi chưa có limiter phân tán theo app.
- Chưa có retention/purge cho vendor_readings, chưa có chia lô cho hệ lớn. List UI tối đa 200 connection. API không có quyền remote control.

## API bổ sung

- `GET /integrations/brands`: khả năng native, hướng dẫn, tên trường cấu hình; không chứa secret.
- `GET /integrations`: metadata trạng thái, last attempt/success/sample và stale; không trả credential.
- `POST /integrations`: `{siteId,vendor,mode,externalPlantId,config,credentials}` → `{id}`.
- `PATCH /integrations/:id`: `{enabled}`.
- `PATCH /integrations/:id/config`: `{externalPlantId,config}`.
- `PATCH /integrations/:id/credentials`: `{credentials}` thay toàn bộ credential của native.
- `POST /integrations/:id/sync`: 202 `{jobId}`; chỉ native enabled, job ID gộp trong cửa sổ 5 phút. Trạng thái kết quả đọc qua GET list.
- `POST /integrations/:id/readings`: `{readings}` → `{accepted,lastSampleAt}`.

## Kiểm chứng và phần còn lại

Typecheck/lint/build, CI unit/e2e, migration PostgreSQL và smoke test giao diện demo đã qua trước/sau merge. Chưa gọi API hãng có xác thực hoặc thử thiết bị thật. Các kiểm tra riêng cho integration vẫn cần bổ sung trước pilot: test migration trên DB copy, RBAC/tenant isolation, crypto/credential redaction, SQL JSON/null/window functions, duplicate/out-of-order readings, race với simulator, pause/resume, 429/lease, counter reset, chữ ký Solis và Deye measurement keys/timezone. Sau đó đối chiếu plant → device → latest và tổng ngày với portal trên mỗi hãng có quyền được cấp. Không đóng #248 như đã tích hợp native đủ 7 hãng.

## SolaX OAuth2 callback (#274)

Endpoint đã có. SolaX nay là hãng native (xem mục adapter bên dưới); cần tạo kết nối native SolaX và Client ID/Secret trước khi `authorize` dùng được.

- `POST /api/v1/integrations/:id/solax/authorize` (JWT, `sites:write`): kết nối phải thuộc org, đang bật, vendor `solax`, mode `native`, đã có `clientId`/`clientSecret` (credential vault) và `config.region` là `eu`/`cn`/`in` (mặc định `eu`). Tạo `state` ngẫu nhiên 32 byte, lưu Redis 10 phút (khóa là SHA-256 của state) cùng `{orgId, siteId, connectionId, userId}`, trả `{authorizeUrl}`.
- `GET /api/v1/integrations/solax/oauth/callback?code&state` (public, throttle 30/phút/IP): kiểm tra độ dài (≤512) và định dạng trước khi chạm Redis, dùng `GETDEL` để state chỉ dùng một lần, đổi code lấy token (form-encoded, cùng `redirect_uri`), rồi seal lại credential kèm `accessToken`, `refreshToken`, `accessTokenExpiresAt`. Luôn trả 302 tới đường dẫn tương đối do server dựng: `/sites/<siteId>/monitoring?solax=connected` hoặc `/settings?solax=error&reason=<invalid_request|invalid_state|denied|connection_busy|connection_unavailable|oauth_completed|oauth_disabled|exchange_failed|unavailable>`. Sau khi tiêu thụ state, callback kiểm tra lại người khởi tạo vẫn active, cùng org và còn `sites:write` (nếu không: `invalid_state`, không đổi code). `denied`: SolaX trả `error`/`error_code` không kèm code (state vẫn bị tiêu thụ nên không replay được). `connection_busy`: một lần đồng bộ đang giữ lease, kiểm tra trước khi đổi code nên code chưa bị dùng. Vùng (`region`) được tra bằng `Object.hasOwn` và kiểm tra trước khi ghi Redis.
- Không ghi code/state/token/nội dung lỗi của SolaX vào log, response hay exception. Access log chỉ ghi path, không ghi query.
- Env tùy chọn `SOLAX_OAUTH_REDIRECT_URI` (mặc định `https://energy-ai.dtsolar.vn/api/v1/integrations/solax/oauth/callback`, bắt buộc https ở production; ngoài production cho phép `http://localhost`/`127.0.0.1`, khớp URL đã đăng ký trên SolaX developer portal). Không cần đổi Dokploy.
- Làm mới token (refresh_token) và adapter snapshot là việc của task native adapter sau này.
- Giới hạn đã biết:
  - State không gắn với trình duyệt/cookie của người khởi tạo, nên một link authorize bị chuyển cho người khác (consent phishing) vẫn hoàn tất được nếu người đó đăng nhập SolaX và đồng ý; bù lại state chỉ dùng một lần, sống 10 phút và người khởi tạo được kiểm tra lại quyền ở callback.
  - Throttle của callback là bộ nhớ trong từng tiến trình (`ThrottlerModule` mặc định), không chia sẻ giữa các worker PM2/replica.
  - Access log của proxy/CDN/Nginx phía host có thể ghi query string của callback (chứa code và state). Code chỉ dùng được một lần trong 10 phút và state đã bị tiêu thụ; access log của app chỉ ghi path.

## SolaX native snapshot adapter (#278)

SolaX Cloud là hãng native thứ ba (cùng Deye, Solis). Hiển thị là dữ liệu hãng (SolaX Cloud / API trực tiếp), không phải "mô phỏng".

- Kết nối: Client ID/Secret của ứng dụng SolaX developer (cùng khóa `clientId`/`clientSecret` mà OAuth callback dùng), `region` (`eu`/`cn`/`in`, mặc định `eu`), `businessType` (`1` hộ gia đình mặc định, `4` C&I) và mã trạm = SolaX plantId (chuỗi số, tối đa 30 chữ số; quy tắc Deye/Solis không đổi). Chủ trạm phải ủy quyền thiết bị/trạm cho ứng dụng.
- Luồng đồng bộ (dưới lease đồng bộ hiện có): lấy app token (`client_credentials`) → `GET /openapi/v2/device/page_device_info` (phân trang theo `pages`) → `GET /openapi/v2/device/realtime_data` theo lô ≤10 SN. Công suất = tổng `acPower1..3` (fallback `totalActivePower`), đơn vị W với businessType 1 (chia 1000) và kW với 4; sản lượng ngày/tổng = `dailyYield`/`totalYield` (fallback `dailyACOutput`/`totalACOutput`); nhiệt độ = `inverterTemperature`. Bản ghi không có `dataTime` hợp lệ bị bỏ qua, không bao giờ tự đặt thời gian. Trạng thái: 102 và các chế độ chờ/vận hành = online, 103/104 = warning, `onlineStatus` 0 = offline, mã lạ = warning (không lỗi).
- Token ứng dụng (khoảng 30 ngày) được cache đã mã hóa ngay trong credential của kết nối (`appAccessToken`, `appAccessTokenExpiresAt`), dùng lại cho tới khi còn <1 ngày; gặp mã 10400/10402 thì cấp lại đúng 1 lần và thử lại 1 lần. Lưu ý token theo ứng dụng, mỗi kết nối giữ token riêng; chưa kiểm chứng việc cấp token mới có vô hiệu hóa token đang giữ ở nơi khác hay không (nhiều kết nối dùng chung một ứng dụng).
- Duy trì quan hệ OAuth: nếu kết nối có `refreshToken` (do callback lưu) và access token đã hết hạn hoặc còn <2 giờ, đồng bộ sẽ làm mới theo `refresh_token` (Basic auth) và mã hóa lại. Lỗi mạng/HTTP chỉ ghi log cố định, không làm hỏng snapshot. Nếu SolaX từ chối làm mới (mã lỗi nghiệp vụ), kết nối được đánh dấu `refreshFailed` và bỏ qua các lần làm mới sau (không thử lại mỗi lần đồng bộ) cho tới khi ủy quyền lại qua `authorize`. Nếu SolaX đã chấp nhận nhưng không lưu được credential (ví dụ lease hết hạn), đồng bộ thất bại có thông báo cố định `cần ủy quyền lại SolaX` vì refresh token cũ có thể đã bị thay.
- Giới hạn gói: 100 lượt gọi/phút (1.000.000/ngày). Adapter nghỉ ~0,7 giây giữa các lần gọi và dừng sau 85 giây. Mã 10406/11500 hoãn 2 phút, 10405 hoãn 1 giờ.
- Đã kiểm chứng trên production ngày 18/12/2026 với công trình 159 (một lần đồng bộ thủ công: trạng thái connected, Monitoring hiển thị "Dữ liệu thật · SolaX Cloud" với số liệu thật); pull chỉ lấy snapshot mới nhất, không backfill lịch sử.
- Công suất âm (nạp pin) được ghi nhận bằng 0; thay thế credential (`PATCH /integrations/:id/credentials`) xóa mọi token đã cache và token OAuth, nên phải ủy quyền lại (`authorize`) sau khi đổi Client ID/Secret. Ghi credential trong lúc đồng bộ chỉ thực hiện khi lease còn hiệu lực.


## Ngoại lệ PoC: một kết nối thật trong org demo DTSOLAR (#284)

- Cột `organizations.allow_real_connections` (migration `OrgAllowRealConnections1797700000000`, mặc định 0). Migration đặt 1 cho org `DTSOLAR` (`is_demo = 1`) đã tồn tại; trên DB mới (migration chạy trước khi seed tạo org) seed đặt cờ khi tạo hoặc hội tụ org `DTSOLAR`. Không đặt qua env hoặc API; các demo org khác vẫn bị 409 khi tạo kết nối.
- **Chỉ native**: org demo được phép chỉ nhận `mode = 'native'` (409 `Tổ chức demo chỉ nhận kết nối API trực tiếp, không dùng bridge`), nên bridge ingestion không nhắm được vào kết nối thật.
- **Một kết nối**: kết nối thứ hai trả 409 `Tổ chức demo chỉ được có một kết nối dữ liệu thật` (khóa dòng org, thứ tự organizations → sites như demo-reset).
- **Khóa**: `PATCH /integrations/:id`, `/credentials`, `/config` trả 409 `Kết nối thật trong tổ chức demo đã được khóa; liên hệ quản trị viên để thay đổi`. Xóa công trình vendor trong org có cờ trả 409 `Công trình đang dùng kết nối dữ liệu thật của tổ chức demo nên không thể xóa`; khách hàng sở hữu công trình đó cũng không xóa được (còn công trình).
- **Công tắc OAuth (#295)**: với org demo có cờ, `organizations.solax_oauth_enabled` mặc định false (kiểu boolean Postgres; chỉ migration, seed/demo-reset không bật). Khi false: `solax/authorize` trả 409 `Đăng nhập SolaX (OAuth) đang tắt cho tổ chức demo; liên hệ quản trị viên để bật lại`; callback kiểm lại trước khi đổi code (và trong transaction) rồi chuyển hướng `reason=oauth_disabled`, kể cả với state đã tạo trước đó. Bật lại: `UPDATE organizations SET solax_oauth_enabled = true WHERE code = 'DTSOLAR';` sau khi có tài khoản chủ trạm SolaX (A) hoặc SolaX mở tài khoản installer cho ứng dụng (B); cả hai do chủ trạm (khách hàng của DTSOLAR) hoặc bộ phận hỗ trợ SolaX cung cấp. Kiểm tra lại ngày 18/12/2026 với cờ bật: `authorize` trả đúng redirect_uri/client_id nhưng trang đăng nhập SolaX từ chối tài khoản installer được cấp ("User type is restricted"), không có màn hình đồng ý, callback không được gọi; cờ đã đặt lại false. Org thường không bị ảnh hưởng.
- **OAuth một lần**: `solax/authorize` chỉ dùng được khi kết nối chưa từng hoàn tất OAuth (credentials đã seal chưa có `refreshToken`); callback kiểm lại điều kiện này (trước khi đổi code và lại trong transaction) và chuyển hướng với `reason=oauth_completed`. Sau một lần đăng nhập SolaX thành công, cả hai đều từ chối (authorize 409 `Kết nối thật trong tổ chức demo đã hoàn tất ủy quyền OAuth; không thể ủy quyền lại`).
- Công trình `telemetry_source = 'vendor'` không bao giờ nhận dữ liệu mô phỏng (worker, endpoint simulate, mọi bước seed theo công trình đều bỏ qua).
- `demo-reset` (DEMO_RESET_TOKEN mới) giữ lại trong org demo có cờ: công trình vendor-mode, `vendor_connections`, `devices`, `vendor_readings` và khách hàng của công trình đó; `created_by`/`updated_by` của các dòng giữ lại được đặt NULL (user bị xóa và seed lại với id mới; các cột này không có FK). Ticket, cảnh báo, lịch sử giai đoạn... gắn với công trình vendor vẫn bị xóa. Log ghi số dòng giữ lại theo bảng (không có giá trị). Reset từ chối chạy (không xóa gì) nếu bảng được giữ có FK tới bảng bị xóa; trên schema thật hiện nay các bảng đó chỉ có FK tới `organizations` và nhau.
- **Giới hạn PoC đã biết**: (1) slot duy nhất là first-come cho tới khi vận hành tạo kết nối ngay sau deploy (bất kỳ người dùng demo có `sites:write` nào cũng có thể chiếm slot trước, bằng cách tạo kết nối native với công trình khác); (2) `sync` vẫn mở cho người dùng demo (tốn quota SolaX, giới hạn 5 phút/lần); (3) xoay credential, đổi trạm hoặc ủy quyền lại là bước quản trị trên DB (không có API), ví dụ thay `encrypted_credentials` bằng bản đã seal cho đúng `organization_id`/`site_id`; (4) một lần deploy với DEMO_RESET_TOKEN mới trước khi kết nối tồn tại sẽ xóa công trình simulated đang giữ chỗ cho slot này.
- **Đội kết nối và hồ sơ demo (#411)**: migration `OrgFleetFlags1798400000000` thêm `organizations.max_real_connections` (mặc định 1) và `organizations.demo_profile` (`full`|`minimal`, mặc định `full`); chỉ dòng `DTSOLAR` (`is_demo = true`) đã tồn tại được đặt `demo_profile = 'minimal'`; `max_real_connections` giữ 1 (mở sẵn 7 slot sẽ cho người dùng demo công khai POST được và khóa khiến không gỡ được). Seed và API không bao giờ đặt hai cột này, nên DB mới (CI, dev, e2e) giữ cap 1 / full. Chặn tạo kết nối: số kết nối còn sống (không tính đã xóa mềm) `>= max_real_connections` thì 409 `DEMO_CAP_MESSAGE` (thông điệp vẫn là chuỗi "một kết nối" cũ). Khóa (`assertNotLocked`) giữ nguyên; POST kết nối thứ 2..N vẫn chạy được dưới khóa.
- **Bước vận hành nâng cap** (SQL thuần, không bí mật; chạy ngay trước khi điền đủ slot trong một lượt): `SELECT code, is_demo, max_real_connections, demo_profile FROM organizations WHERE code = 'DTSOLAR';` rồi `UPDATE organizations SET max_real_connections = 8 WHERE code = 'DTSOLAR' AND is_demo;`. Hoàn tác: `UPDATE organizations SET max_real_connections = 1 WHERE code = 'DTSOLAR' AND is_demo;` (không xóa kết nối đang có; chỉ chặn thêm kết nối mới).
- **`demo_profile = 'minimal'`**: seed và demo-reset (reseed) đọc cột từ dòng org; chỉ tạo bộ north-star: khách `KH-0009`, công trình `long-an-1` (thiết bị, telemetry, tổng hợp ngày, cảnh báo `alert-la1-output-drop` + các cảnh báo/phân tích/phiếu của long-an-1, `demo_screen_summaries`, hành trình khách). Công trình tiền vận hành `kcn-da-nang` và mọi công trình/khách/cảnh báo/phiếu mock khác không được tạo; bước thiếu công trình thì bỏ qua thay vì lỗi. User, vai trò, kỹ thuật viên, khảo sát tác động và đồng hồ org giữ nguyên. `full` không đổi. Dữ liệu mock đã xóa tay trên production không quay lại khi deploy/seed/demo-reset. Bước `screen-summaries` dưới `minimal` không còn upsert 4 dòng tổng hợp cấp org S1 (`dashboard/production.series`), S2 (`siteStatus.labels`), S3 (`kpi.openIncidents.previous`) và S5 (`customers/kpi.active.previous`) vì chúng ghi đè số Dashboard/Khách hàng thật bằng số của đội 158 trạm mock; giữ S4 (`ai.suggestion`) và các dòng theo công trình long-an-1 (S9, S10). Seed không xóa: các dòng S1/S2/S3/S5 đã có trên production phải xóa bằng script vận hành. `DEMO_RESET_TOKEN` mới được dùng tiếp theo trên org `minimal` sẽ xóa các dòng mock còn lại và seed lại chỉ bộ minimal (deploy thường chỉ không tạo thêm, không xóa).
- `demo-reset` giữ thêm `site_stage_history` (theo công trình) và `customer_activities` (theo khách hàng) của công trình vendor-mode được giữ. `customer_activities` giữ lại mà `site_id` trỏ tới công trình bị xóa được đặt NULL. Vé/cảnh báo của công trình thật vẫn bị xóa như trước (giới hạn đã biết).
- **Trạng thái production (18/12/2026)**: công trình 477 và kết nối native SolaX của nó bị mất khi cutover MySQL→PostgreSQL (#304, 16/12/2026) theo quyết định D13 của chủ sản phẩm (chấp nhận mất, không copy; dữ liệu cũ chỉ còn trong volume `mysql_data` không dùng, không khôi phục). Đã tạo lại qua ứng dụng bằng tài khoản admin DTSOLAR: công trình 159 (tên "Hệ thống SolaX X1 – dữ liệu thật", khách hàng 10, 11,16 kWp, cùng trạm SolaX với 477 cũ, cho tới 18/12/2026; nay là "Dì Thanh", SOLAX-01, khách hàng 127, tên/công suất/địa chỉ/GPS lấy từ SolaX; khách hàng 10 là khách mock và đã bị xóa) với kết nối native id 1 (region eu, businessType 1, client_credentials). Client Secret của ứng dụng SolaX developer đã được xoay ngày 18/12/2026; giá trị chỉ nằm trong credential đã seal và cấu hình deploy riêng. URL redirect đã đăng ký khớp `SOLAX_DEFAULT_REDIRECT_URI` (env production không đặt) nên không cần đổi Dokploy.
- **Đội SolaX thật của DTSOLAR (18/12/2026)**: 8 trạm của tài khoản installer SolaX là công trình thật 159–166 (khách `SOLAX-01..08`), mỗi công trình một kết nối native riêng (`client_credentials`, region eu, dùng chung một ứng dụng developer). **OAuth không cần cho tài khoản này**: SolaX từ chối OAuth cho tài khoản installer ("User type is restricted") còn `client_credentials` đã thấy đủ 8 trạm, khớp SolaX Cloud; `solax_oauth_enabled` giữ false. Tên, công suất, địa chỉ, GPS lấy từ SolaX; giai đoạn vòng đời, trạng thái, loại khách là mặc định của app (ghi chú "ước tính"); tỉnh để trống; trạm 0 kWp lưu 0; không lưu tên đăng nhập chủ trạm. Muốn làm thô vị trí (chỉ tỉnh) thì sửa address/lat/lon của 8 công trình, không có gì khác phụ thuộc.
- **Token ứng dụng dùng chung (#412)**: các kết nối cùng một ứng dụng developer dùng chung một app token cache trong Redis. Khóa là HMAC của clientId, region và secret; giá trị được seal. Khóa single-flight để các kết nối không làm mất hiệu lực token của nhau và nằm trong giới hạn tốc độ SolaX. Redis lỗi thì quay về token theo từng kết nối.
- **Đồng hồ demo (#416)**: công trình vendor đang sống, và khách sở hữu chúng, được tính trong cửa sổ hiện tại của Dashboard, KPI Khách hàng và tác động Báo cáo (`sitesManaged`, `platformsReplaced`) dù tạo sau đồng hồ demo của org. Cửa sổ quá khứ tường minh vẫn theo đồng hồ demo; delta, "mới 7 ngày" và sự cố mở vẫn theo đồng hồ demo. "Nền tảng thay thế" đếm số hãng khác nhau của công trình thật nên hiện là 1 (SolaX).
- **Xóa mock trên production (18/12/2026)**: một script vận hành đã duyệt, sau khi sao lưu (riêng tư, ngoài repo), xóa mềm (`deleted_at = created_at`) khách/công trình/thiết bị/cảnh báo/phiếu mock và xóa cứng dữ liệu simulator cùng 4 dòng tổng hợp org. Giữ bộ Long An 1 mô phỏng (`alert-la1-output-drop`, phân tích AI, phiếu) và 8 công trình SolaX → 9 công trình, 9 khách sống; org khác không đổi. Seed bỏ qua dòng đã xóa mềm nên không quay lại; thùng rác khách hàng (khôi phục) vẫn có thể hồi sinh khách mock đã xóa, không kèm công trình. Giới hạn: giờ công/chi phí tiết kiệm vẫn là ước tính "mô phỏng"; cảnh báo hãng và backfill chưa có (#248).
