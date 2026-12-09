import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { SitePermission as P, type ConnectorInfo, type ConnectorTestResult } from '@dt/shared';
import { RequirePermissions } from '../../common/decorators';
import { ConnectorRegistry } from './connector.registry';
import { TestConnectorDto } from './connectors.dto';

@Controller('connectors')
export class ConnectorsController {
  constructor(private readonly registry: ConnectorRegistry) {}

  @Get() @RequirePermissions(P.READ)
  list(): ConnectorInfo[] { return this.registry.list().map((c) => c.describe()); }

  @Post('test') @HttpCode(200) @RequirePermissions(P.WRITE)
  test(@Body() dto: TestConnectorDto): Promise<ConnectorTestResult> {
    const connector = this.registry.require(dto.vendor); // 400 for an unregistered vendor
    this.registry.assertConfig(dto.vendor, dto.config); // unknown/secret-looking keys -> 400
    return connector.testConnection(dto.config);
  }
}
