import { CONNECTOR_VENDOR_LABELS, type IntegrationBrand } from '@dt/shared';

const field = (key: string, label: string, secret = true, required = true) => ({ key, label, secret, required });
export const INTEGRATION_BRANDS: IntegrationBrand[] = [
  {
    vendor: 'deye', label: 'Deye Cloud', native: true,
    note: 'Đồng bộ API trực tiếp. Chọn đúng máy chủ eu/us; khóa chỉ số phải khớp measurement points của model. Chưa kiểm chứng thiết bị thật.',
    credentialFields: [field('appId', 'App ID', false), field('appSecret', 'App Secret'), field('email', 'Email Deye Cloud', false), field('password', 'Mật khẩu Deye Cloud'), field('companyId', 'Company ID (nếu có)', false, false)],
    configFields: [{ key: 'region', label: 'Máy chủ (eu hoặc us)', required: true }, { key: 'powerKey', label: 'Measurement key công suất AC', required: true }, { key: 'dayEnergyKey', label: 'Measurement key sản lượng ngày', required: false }, { key: 'totalEnergyKey', label: 'Measurement key sản lượng tổng', required: false }, { key: 'temperatureKey', label: 'Measurement key nhiệt độ', required: false }],
  },
  {
    vendor: 'solis', label: 'SolisCloud', native: true,
    note: 'API global cho owner/installer, ký HMAC. Cần KeyID/KeySecret đã được Solis kích hoạt. Chưa kiểm chứng thiết bị thật.',
    credentialFields: [field('keyId', 'Key ID', false), field('keySecret', 'Key Secret')], configFields: [],
  },
  {
    vendor: 'solax', label: 'SolaX Cloud', native: true,
    note: 'API trực tiếp SolaX Cloud (ứng dụng developer, client_credentials). Cần Client ID/Secret của ứng dụng, máy chủ eu/cn/in, businessType 1 (hộ gia đình) hoặc 4 (C&I) và plantId; chủ trạm phải ủy quyền thiết bị cho ứng dụng. Giới hạn 100 lượt/phút. Chưa kiểm chứng thiết bị thật.',
    credentialFields: [field('clientId', 'Client ID', false), field('clientSecret', 'Client Secret')],
    configFields: [{ key: 'region', label: 'Máy chủ (eu, cn hoặc in; mặc định eu)', required: false }, { key: 'businessType', label: 'Loại hình (1 = hộ gia đình, 4 = C&I; mặc định 1)', required: false }],
  },
  ...(['huawei_fusionsolar', 'sungrow', 'luxpower', 'goodwe', 'growatt'] as const).map((vendor): IntegrationBrand => ({
    vendor, label: CONNECTOR_VENDOR_LABELS[vendor], native: false,
    note: 'Nhận dữ liệu qua bridge có xác thực. Adapter cloud trực tiếp cần API reference và quyền đối tác trước khi triển khai.',
    credentialFields: [], configFields: [],
  })),
];
