import { registerDecorator, type ValidationOptions } from 'class-validator';

const MAX_KEYS = 20;
export const MAX_KEY_LENGTH = 64;
const MAX_VALUE_LENGTH = 300;
/** Control (Cc), format/zero-width (Cf) and separator (Z*) code points are never valid in a key. */
const INVISIBLE_RE = /[\p{Cc}\p{Cf}\p{Z}]/u;

/**
 * Structural check of a connector_config (vendor independent): a flat object of scalars with sane keys.
 * Which keys are allowed is decided per vendor by the connector's `configFields` (ConnectorRegistry.assertConfig);
 * credentials are never accepted because no connector declares such a field.
 */
export function connectorConfigError(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object' || Array.isArray(v)) return 'Cấu hình kết nối phải là một đối tượng';
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > MAX_KEYS) return `Cấu hình kết nối tối đa ${MAX_KEYS} mục`;
  for (const [k, val] of entries) {
    if (k.length === 0 || k.length > MAX_KEY_LENGTH || INVISIBLE_RE.test(k) || k.normalize('NFKC') !== k) return 'Khóa cấu hình kết nối không hợp lệ';
    if (!['string', 'number', 'boolean'].includes(typeof val) || (typeof val === 'string' && (val.length > MAX_VALUE_LENGTH || INVISIBLE_RE.test(val.replace(/ /g, ''))))) return `Giá trị cấu hình "${k}" không hợp lệ`;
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
