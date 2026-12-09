import { Injectable } from '@nestjs/common';
import type { ConnectorVendor } from '@dt/shared';
import type { InverterConnector } from './connector.interface';
import { MOCK_CONNECTORS } from './mock-connectors';

@Injectable()
export class ConnectorRegistry {
  private readonly map = new Map<string, InverterConnector>(MOCK_CONNECTORS.map((c) => [c.vendor, c]));
  get(vendor: string): InverterConnector | undefined { return this.map.get(vendor); }
  list(): InverterConnector[] { return [...this.map.values()]; }
  vendors(): ConnectorVendor[] { return [...this.map.keys()] as ConnectorVendor[]; }
}
