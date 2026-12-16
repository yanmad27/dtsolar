import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottleModule } from '../../throttle/throttle.module';
import { RedisThrottlerStorage } from '../../throttle/redis-throttler-storage';
import { SolaxOauthService } from './solax-oauth.service';
import { CredentialVault } from './credential-vault';
import { NativeAdapters } from './native-adapters';
import { IntegrationsService } from './integrations.service';
import { IntegrationsQueue } from './integrations.queue';
import { IntegrationsController } from './integrations.controller';
import { VendorMonitoringService } from './vendor-monitoring.service';

/** Shared by API and worker; consumer is registered in WorkerModule only. */
@Module({ providers: [CredentialVault, SolaxOauthService, NativeAdapters, IntegrationsService, IntegrationsQueue, VendorMonitoringService], exports: [SolaxOauthService, IntegrationsService, IntegrationsQueue, VendorMonitoringService] })
export class IntegrationsDataModule {}
@Module({ imports: [IntegrationsDataModule, ThrottlerModule.forRootAsync({ imports: [ThrottleModule], inject: [RedisThrottlerStorage], useFactory: (storage: RedisThrottlerStorage) => ({ throttlers: [{ ttl: 60_000, limit: 30 }], storage }) })], controllers: [IntegrationsController] })
export class IntegrationsModule {}
