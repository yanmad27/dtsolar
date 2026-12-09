import { Injectable } from '@nestjs/common';
import type { ConnectorVendor } from '@dt/shared';
import { appError } from '../../core/errors';
import { connectorConfigError } from './connector-config';
import type { InverterConnector } from './connector.interface';
import { MOCK_CONNECTORS } from './mock-connectors';

@Injectable()
export class ConnectorRegistry {
  private readonly map = new Map<string, InverterConnector>(MOCK_CONNECTORS.map((c) => [c.vendor, c]));
  get(vendor: string): InverterConnector | undefined { return this.map.get(vendor); }
  list(): InverterConnector[] { return [...this.map.values()]; }
  vendors(): ConnectorVendor[] { return [...this.map.keys()] as ConnectorVendor[]; }

  /** The registered connector, or 400 (never a non-null assertion): used for request-supplied vendors. */
  require(vendor: string): InverterConnector {
    const c = this.map.get(vendor);
    if (!c) throw appError('VALIDATION', 'Nhà cung cấp không hợp lệ');
    return c;
  }

  /**
   * 400 unless `config` is structurally valid and every key is a field the vendor's connector declares in
   * `describe().configFields` (unknown key -> 400). A config without a vendor is rejected; both null is fine.
   */
  assertConfig(vendor: string | null, config: unknown): void {
    if (config === null || config === undefined) return;
    const structural = connectorConfigError(config);
    if (structural) throw appError('VALIDATION', structural);
    if (!vendor) throw appError('VALIDATION', 'Cấu hình kết nối cần chọn nhà cung cấp');
    const allowed = new Set(this.require(vendor).describe().configFields.map((f) => f.key));
    for (const k of Object.keys(config as object)) {
      if (!allowed.has(k)) throw appError('VALIDATION', `Cấu hình "${k}" không được hỗ trợ cho nhà cung cấp này`);
    }
  }
}
