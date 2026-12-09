import { registerDecorator, type ValidationOptions } from 'class-validator';

/** Connector settings are non-secret by contract: keys that look like credentials are rejected. */
export const SECRET_KEY_RE = /pass|secret|token|key/i;
const MAX_KEYS = 20;

/** Returns an error message or null when `v` is an acceptable connector_config value. */
export function connectorConfigError(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object' || Array.isArray(v)) return 'Cấu hình kết nối phải là một đối tượng';
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > MAX_KEYS) return `Cấu hình kết nối tối đa ${MAX_KEYS} mục`;
  for (const [k, val] of entries) {
    if (SECRET_KEY_RE.test(k)) return `Cấu hình kết nối không được chứa thông tin bí mật (khóa "${k}")`;
    if (!['string', 'number', 'boolean'].includes(typeof val) || (typeof val === 'string' && val.length > 300)) return `Giá trị cấu hình "${k}" không hợp lệ`;
  }
  return null;
}

export function IsConnectorConfig(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyKey) => registerDecorator({
    name: 'isConnectorConfig', target: target.constructor, propertyName: propertyKey as string, options,
    validator: {
      validate: (v: unknown) => connectorConfigError(v) === null,
      defaultMessage: (a) => connectorConfigError(a?.value) ?? 'Cấu hình kết nối không hợp lệ',
    },
  });
}
