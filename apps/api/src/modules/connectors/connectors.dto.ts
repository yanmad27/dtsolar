import { IsDefined, IsIn } from 'class-validator';
import { CONNECTOR_VENDORS, type ConnectorConfig, type ConnectorVendor } from '@dt/shared';
import { IsConnectorConfig } from './connector-config';

export class TestConnectorDto {
  @IsIn(CONNECTOR_VENDORS as unknown as string[], { message: 'Nhà cung cấp không hợp lệ' }) vendor: ConnectorVendor;
  @IsDefined({ message: 'Thiếu cấu hình kết nối' }) @IsConnectorConfig() config: ConnectorConfig;
}
