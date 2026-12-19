import type { ConnectorVendor } from '@dt/shared';

/** Vietnamese hint under each credential input, keyed by vendor then field key. Only statements confirmed from the vendors' official docs. */
export const FIELD_HELP: Partial<Record<ConnectorVendor, Record<string, string>>> = {
  deye: {
    appId: 'App ID (từ Deye Developer Portal → Application)',
    appSecret: 'App Secret (từ Deye Developer Portal → Application)',
    email: 'Email tài khoản Deye Cloud mà ứng dụng API được cấp quyền trên trạm — dùng cho API chính thức của Deye',
    password: 'Mật khẩu tài khoản Deye Cloud theo luồng lấy token của Deye OpenAPI (được băm SHA-256 khi gọi API). Nên dùng tài khoản riêng chỉ để tích hợp.',
    companyId: 'Company ID nếu tài khoản thuộc doanh nghiệp; để trống nếu là tài khoản cá nhân',
  },
  solis: {
    keyId: 'Key ID (SolisCloud → Dịch vụ → Quản lý API; cần Solis kích hoạt quyền API)',
    keySecret: 'Key Secret cấp cùng Key ID — không phải mật khẩu đăng nhập SolisCloud',
  },
  solax: {
    clientId: 'Client ID của ứng dụng trên SolaX Developer Portal',
    clientSecret: 'Client Secret của ứng dụng trên SolaX Developer Portal — không phải mật khẩu đăng nhập SolaX Cloud',
  },
};
export const fieldHelp = (vendor: ConnectorVendor, key: string): string | undefined => FIELD_HELP[vendor]?.[key];
