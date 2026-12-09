import { Module, OnModuleInit } from '@nestjs/common';
import { FileLinkRegistry } from '../../core/file-links';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { ConnectorsModule } from '../connectors/connectors.module';
import { DevicesModule } from '../devices/devices.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { SitesController } from './sites.controller';
import { SitesService } from './sites.service';

@Module({ imports: [DevicesModule, ConnectorsModule, TelemetryModule], controllers: [SitesController], providers: [SitesService], exports: [SitesService] })
export class SitesModule implements OnModuleInit {
  constructor(private readonly links: FileLinkRegistry) {}
  onModuleInit() {
    this.links.register('site', Site);
    this.links.register('device', Device);
  }
}
