import { Module } from '@nestjs/common';
import { CredentialVault } from './credential-vault';
import { NativeAdapters } from './native-adapters';
import { IntegrationsService } from './integrations.service';
import { IntegrationsQueue } from './integrations.queue';
import { IntegrationsController } from './integrations.controller';
import { VendorMonitoringService } from './vendor-monitoring.service';

/** Shared by API and worker; consumer is registered in WorkerModule only. */
@Module({ providers: [CredentialVault, NativeAdapters, IntegrationsService, IntegrationsQueue, VendorMonitoringService], exports: [IntegrationsService, IntegrationsQueue, VendorMonitoringService] })
export class IntegrationsDataModule {}
@Module({ imports: [IntegrationsDataModule], controllers: [IntegrationsController] })
export class IntegrationsModule {}
