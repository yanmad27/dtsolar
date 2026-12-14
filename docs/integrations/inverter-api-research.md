# Nghiên cứu API inverter cho DT ENERGY AI

Ghi chú: đây là nghiên cứu trước triển khai. Phạm vi code mới và giới hạn hiện tại ở [implementation.md](implementation.md).

Ngày kiểm tra: 14/12/2026. Tracking: https://github.com/yanmad27/dtsolar/issues/248.

Đã nghiên cứu nguồn chính thức và đối chiếu code. Chưa gọi API có xác thực, chưa có credential/thiết bị pilot, chưa đăng ký hoặc liên hệ thay DTSOLAR. “Có API” không đồng nghĩa đã được cấp quyền tại Việt Nam. Các mục chưa xác minh được ghi rõ; không xem nghiên cứu tài liệu là kiểm thử tích hợp.

## Kết luận và thứ tự đề xuất

| Hãng | Hướng tích hợp | Điều kiện chính | Đánh giá tài liệu / effort tương đối* |
|---|---|---|---|
| Deye | DeyeCloud OpenAPI | App + tài khoản truy cập đúng cloud, company và plant | Có sample chính thức; vừa |
| Solis | SolisCloud HMAC cho installer; OAuth cho SaaS | Xin kích hoạt API; quyền plant hoặc owner consent | Tài liệu công khai khá đầy đủ; vừa |
| SolaX | Developer Portal hiện hành | Cần app/permission và bộ API được cấp | Chưa đủ contract công khai đọc được; vừa–cao |
| LuxPower | Xin API đối tác; local RS485 là phương án riêng | Xác minh cloud API/model; local cần gateway và register map | Chưa xác nhận public cloud API; độ bất định cao |
| Huawei | FusionSolar Northbound | Company admin tạo API account, chọn plant/capability | Quy trình quyền rõ; cần API reference đúng region; vừa–cao |
| Sungrow | iSolarCloud Developer Portal | Duyệt tài khoản/app, OAuth và gói API | Có nền tảng chính thức; cần chi tiết gói; vừa–cao |
| GoodWe | SEMS OpenAPI hoặc Real-time Data Monitoring | Organization account hoặc licensing + whitelist + consent | Có tài liệu phân loại; cần contract kỹ thuật; vừa–cao |

*Effort là suy luận kỹ thuật từ tài liệu và code, không phải báo giá/ngày công. Tất cả đều chưa test live.

Nếu chưa có inventory: chọn **Deye hoặc Solis** để làm mẫu kết nối đầu tiên nhờ nguồn kỹ thuật công khai. Nếu DTSOLAR đã có tài khoản Huawei company admin và trạm thật được cấp quyền, có thể ưu tiên **Huawei** trước. Sungrow tiếp theo khi app được duyệt; SolaX/GoodWe phụ thuộc tài liệu và quyền được cấp; LuxPower chạy một nhánh xác minh đối tác riêng. Thứ tự phải đổi theo số công trình thực tế và credential sẵn có, không dựa riêng vào tên hãng.

## 1. Deye

- Tạo DeyeCloud account và application để lấy AppId/AppSecret theo [sample chính thức](https://github.com/DeyeCloudDevelopers/deye-openapi-client-sample-code). [Sample token](https://raw.githubusercontent.com/DeyeCloudDevelopers/deye-openapi-client-sample-code/master/clientcode/account/obtain_token.py) dùng password SHA-256; companyId phân biệt ngữ cảnh cá nhân và thành viên doanh nghiệp. Đây là sample v1, cần xác nhận contract hiện hành trước triển khai.
- [Tài liệu MCP chính thức](https://developer.deyecloud.com/openmcp/docs/deye-open-mcp-tools.html) mô tả station/device latest, history, alert và measurement points; có dữ liệu PV, battery, grid, load. Lịch sử station theo ngày địa phương; có lựa chọn data center eu/am/india. Đây là bằng chứng độ phủ chức năng, chưa thay thế REST reference được cấp. Không suy region Việt Nam từ vị trí địa lý.
- [Best practices](https://developer.deyecloud.com/best-practices) công bố số dự kiến 100.000 call/tháng, 60 QPM, polling 1–2 phút; ghi rõ quy tắc chưa chốt. Không hard-code chúng thành quota cam kết hay giả định miễn phí vô hạn.
- Cần pilot: app, region, account/company có quyền, 1 plant + device SN; xác minh refresh/expiry, đơn vị measurement, retention và phí. Thiết bị dùng cloud khác phải kiểm tra riêng.

## 2. Solis

- [Quick start](https://developer.soliscloud.com/guide/quick-start.html): phải xin kích hoạt qua sales, third-party có hồ sơ riêng. Installer/owner dùng KeyID/KeySecret; SaaS có luồng owner authorization.
- [Authorization](https://developer.soliscloud.com/guide/authorization.html): HMAC-SHA1 và OAuth dùng hai nhóm endpoint khác nhau. HMAC ký body/path/date; thời gian GMT lệch tối đa 15 phút. Có khác biệt khoảng trắng giữa công thức và code sample trên trang: phải xác minh bằng request pilot, tránh chép sample nguyên trạng.
- [OAuth data access](https://developer.soliscloud.com/guide/data-access-oauth2.html): plant/device, cursor minId, tối đa 100 bản ghi/trang; total không phải tổng thật; 10 request/giây, dữ liệu thiết bị cập nhật 5 phút. [User data access](https://developer.soliscloud.com/guide/data-access-user.html) có thống kê sản lượng tháng/năm và chỉ số vận hành; field coverage tùy thiết bị.
- [FAQ](https://developer.soliscloud.com/guide/faq.html): access token 1 ngày, refresh token 30 ngày; quá hạn cần consent lại. [Forwarding](https://developer.soliscloud.com/guide/realtime-forwarding.html) có HTTP/MQTT/RocketMQ, cần đăng ký riêng; không áp thông số polling cho forwarding.
- [Error codes](https://developer.soliscloud.com/guide/error-codes.html): HTTP thành công vẫn có thể lỗi nghiệp vụ, phải kiểm tra code/success. [Terms](https://developer.soliscloud.com/guide/terms.html) giới hạn việc bán lại dữ liệu; cần làm rõ phạm vi dịch vụ thương mại DTSOLAR với hãng, chưa kết luận về quyền sử dụng.
- Cần pilot: xác nhận bộ API/region/hostname/port, HMAC hoặc OAuth, pricing, retention và consent revoke. Không áp hướng dẫn support cũ cho toàn bộ platform mới.

## 3. SolaX

- [Help Center cập nhật 21/09/2026](https://solaxpowerservice.zendesk.com/hc/en-001/articles/15428897574543-How-can-I-get-the-TokenID-of-SolaX-API): API V2 không mở cho khách mới, hướng sang [Developer Portal](https://developer.solaxcloud.com/). Không xây connector mới theo TokenID cũ.
- Portal công bố khả năng giám sát công suất, trạng thái và lỗi. [Thông tin cloud](https://solaxpowerservice.zendesk.com/hc/en-001/articles/11053403524495-What-kind-of-data-can-I-get-from-solax-cloud) mô tả điện áp/dòng/công suất và dòng năng lượng; cần meter/CT cho một số chỉ số. Không coi mọi field hiển thị trên cloud là đã có trong gói API được cấp.
- [FAQ quota 2025](https://solaxpowerservice.zendesk.com/hc/en-001/articles/13475192215951-Is-there-any-frequence-limitation-for-SolaX-API-interface) nêu installer dưới 100 lần/phút, dưới 100.000/ngày; end user dưới 10/phút. Chưa xác nhận áp dụng cho Developer Portal mới: chỉ dùng để đặt câu hỏi với hãng.
- Chưa xác minh được auth scheme hiện hành, endpoint, token lifetime, lịch sử/backfill, webhook, giá và vùng Việt Nam từ trang công khai đọc được. Cần app + API reference hiện hành, danh sách quyền và mẫu response. Không suy OAuth hoặc auth key từ thư viện cộng đồng.

## 4. LuxPower

- Chưa tìm được cloud developer portal/API reference chính thức đủ để triển khai. Điều này không chứng minh hãng không có API đối tác.
- [Manual GEN-LB-US](https://luxpowertek.com/wp-content/uploads/2026/10/GEN-LB-US-5-13K-User-Manual-2026.09.30-1.pdf), mục third-party RS485, xác nhận giao tiếp Modbus trên model này và ràng buộc dùng chung cổng. Không suy áp dụng cho model bán tại Việt Nam.
- Hướng A: xin cloud partner API, auth, quyền installer/plant, quota, lịch sử và phí. Hướng B: gateway tại công trình + RS485 đọc dữ liệu, chỉ sau khi nhận register map đúng model/firmware; cần xử lý mất mạng và lưu đệm. Local không mặc nhiên có lịch sử cloud.
- [Trang liên hệ chính thức](https://luxpowertek.com/contact_us/) có kênh hỗ trợ Việt Nam và toàn cầu; có thể dùng để xin tài liệu, chưa gửi liên hệ. Cần model/SN/logger, phiên bản cloud và yêu cầu tích hợp để hỏi đúng bộ phận.
- Không chọn tự động login/scrape portal làm kiến trúc mặc định. Chưa xác minh auth, fields, quota hay chi phí cloud.

## 5. Huawei

- [FusionSolar SmartPVMS 26.3.0 Installer Manual](https://info.support.huawei.com/Energy/info/en_US/solar/docView/EDOC1100612098), mục 11.1.6: company admin tạo Northbound account, đặt username/password/deadline, chọn plant và capability. API username khác username đăng nhập hệ thống.
- Khả thi khi DTSOLAR có quyền admin đúng company. Tài khoản thông thường chưa đủ để kết luận có API.
- Manual xác nhận cung cấp dữ liệu plant/device; chưa đủ để chốt endpoint, session/token, quota, chu kỳ và retention. Cần API reference theo region và capability được bật; chưa xác minh unit/field cho công suất, năng lượng, nhiệt độ, alarm/hybrid.
- Cần pilot: URL cloud thực tế, API account riêng qua kênh bảo mật, expiry, plant cho phép và model thiết bị. Theo dõi ngày hết hạn/thu hồi quyền. Chưa xác nhận phí hoặc quyền thương mại Việt Nam; không gán quota phổ biến từ code cộng đồng.

## 6. Sungrow

- [Developer Portal](https://developer-api.isolarcloud.com/) công bố OAuth 2.0, API monitoring, live data qua MQTT; đăng ký tài khoản rồi nộp application, được duyệt mới có AppKey. Có gói basic miễn phí và professional trả phí.
- AppKey không nên được hiểu là đủ quyền xem mọi plant. Cần xác minh owner consent, scope, node/region và API nằm trong gói được cấp.
- Chưa lấy được contract endpoint/field, token expiry, quota từng gói, retention/backfill, chi phí cụ thể hoặc độ phủ model Việt Nam từ nội dung công khai đọc được. Không cam kết MQTT hay thông số phút/giây cho gói basic.
- [Service Agreement](https://developer-api.isolarcloud.com/static/html/service/indexInter.html?lang=_en_US) có điều kiện xác minh doanh nghiệp và sử dụng thương mại; cần xác nhận gói/phạm vi chấp thuận trước pilot thương mại.
- Cần pilot: app được duyệt, OAuth config, 1 plant owner-authorized, API package, region và mẫu dữ liệu.

## 7. GoodWe

Theo [tài liệu chính thức SA-B-20240814-001](https://community.goodwe.com/static/images/2024-08-20597794.pdf):

- SEMS OpenAPI dành cho organization account; có plant/device, sản lượng ngày/tháng/năm và datalogger; mặc định 3.600 call/giờ trong tài liệu này.
- Real-time Data Monitoring API yêu cầu credential, licensing agreement, device whitelist và end-user authorization; có operating/alarm data, khác dịch vụ điều khiển.
- Cần hỏi SEMS team bộ API phù hợp; auth/token, retention, phí, quota hiện hành và Việt Nam chưa xác minh. Không coi endpoint web SEMS là OpenAPI. Tài liệu năm 2024 cần xác nhận lại phiên bản.

## So khớp với code và đề xuất kiến trúc

Đây là đề xuất từ việc đọc code, chưa triển khai:

1. **Credential riêng:** thêm vendor connection theo organization với secret mã hóa/reference; site chỉ lưu connectionId + externalPlantId và config không bí mật. Connector hiện tại không khai báo credential fields nên registry sẽ từ chối chúng. Không sửa bằng cách nhét password vào connectorConfig.
2. **Discovery:** thêm listPlants/listDevices theo connection; map external IDs bằng khóa (organization, connection, externalId). SN dùng để đối chiếu, không thay tenant ownership. Giữ ID vendor dạng string để tránh mất chính xác.
3. **Contract đo lường:** interface hiện chỉ có deviceSerial/recordedAt/powerKw/energyKwh, chưa phân biệt năng lượng. Cần intervalStart/End, energyIntervalKwh, energyTotalKwh, timestamp nguồn, nullable metrics, quality/provenance. Battery/grid/load cần metric riêng và quy ước chiều dấu.
4. **Schema:** telemetry_samples đã có interval/total riêng nhưng bắt buộc cả hai. Nếu hãng chỉ trả snapshot/cumulative/day total, cần raw staging/schema điều chỉnh trước; không điền 0 cho dữ liệu thiếu. Tính delta counter phải xử lý reset, gap và out-of-order. Số ngày tổng hợp không được giả thành đường công suất trong ngày.
5. **Tách nguồn trước khi kết nối:** worker telemetry hiện refresh tất cả site không phải nháp bằng simulator mỗi 15 phút; unique key là device + timestamp. Phải có chế độ simulated/vendor/local và chặn simulator trên site thật trước ingest, tránh ghi đè/trộn dữ liệu. Dữ liệu cũ cần policy chuyển đổi rõ ràng.
6. **Đồng bộ BullMQ:** job discovery, latest, history theo connection; giới hạn tốc độ theo app/account/endpoint, checkpoint và cửa sổ chồng lấn để bù dữ liệu trễ; dedup/upsert; refresh token single-flight; 429/5xx backoff+jitter, lỗi quyền chuyển cần xác thực lại.
7. **Cảnh báo:** tách alarm gốc hãng khỏi detector nội bộ, giữ vendor alarm ID/code, first/last seen và trạng thái. Thiếu sample có thể do API/quota; không tự kết luận inverter hỏng. Thiếu irradiance/cảm biến thì PR/bằng chứng liên quan phải là unavailable, không dùng thời tiết mô phỏng như đo thật.
8. **Giao diện:** hiển thị nguồn, lần cập nhật cuối, dữ liệu stale và lý do mất kết nối; testConnection phải kiểm chứng quyền đọc plant đã chọn, không chỉ đăng nhập thành công.

## Thông tin cần DTSOLAR cung cấp để pilot

- Inventory theo hãng/model/firmware/logger/cloud region và số plant; chọn 1 plant đại diện mỗi hãng.
- Vai trò tài khoản owner/installer/company admin, quyền chia sẻ plant, đầu mối cho owner consent.
- App/partner approval và API reference được cấp; quota, phí, retention và phạm vi thương mại.
- Credential qua kênh bảo mật, không dán issue/repo/chat; response đã ẩn thông tin và dữ liệu đối chiếu từ portal.
- Với LuxPower local: sơ đồ cổng đang dùng, register map và gateway thử nghiệm.

## Các gói triển khai tiếp theo (chưa tạo issue con, phụ thuộc kết quả cấp quyền)

| Gói | Phụ thuộc | Tiêu chí nghiệm thu chính |
|---|---|---|
| Nền tảng vendor connections + nguồn telemetry | Chốt schema/secret storage | Tenant isolation, secrets không lộ, simulator không đụng dữ liệu thật, retry không tạo trùng |
| Deye connector read-only | Nền tảng + app/company/region | Discover plant/device; latest/history; kiểm tra đơn vị và token; so sản lượng với portal |
| Solis connector read-only | Nền tảng + chọn HMAC/OAuth | Ký/consent/refresh; cursor; business errors; quota; latest/history đối chiếu portal |
| Huawei connector read-only | Nền tảng + Northbound reference/account | Chỉ plant được cấp; expiry; mapping metrics/history; so portal |
| Sungrow connector read-only | Nền tảng + application/package | OAuth/revoke, node, monitoring package và history theo quyền |
| SolaX connector read-only | Nền tảng + contract portal mới | Không phụ thuộc TokenID V2; xác minh auth, metrics/history và quota gói |
| GoodWe connector read-only | Nền tảng + chọn OpenAPI/real-time | Organization hoặc whitelist/consent; metrics/history thực có; quota đúng dịch vụ |
| LuxPower xác minh đối tác/local PoC | Model + tài liệu hãng | Chốt cloud API hoặc gateway/register map; đọc an toàn và ghi nhận giới hạn lịch sử |

Mỗi connector cần test mapping bằng response được phép sử dụng, token expiry/revoke, 429, mất dữ liệu, counter reset và ingest trùng; sau đó pilot read-only đối chiếu portal. Chưa đủ điều kiện đóng phần live verification của #248. Không có lệnh điều khiển inverter trong scope.
