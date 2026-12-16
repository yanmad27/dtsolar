import { Global, Module, OnModuleInit } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { FileLinkRegistry, FileLinkService } from '../../core/file-links';
import { Customer } from '../../database/entities/customer.entity';
import { ThrottleModule } from '../../throttle/throttle.module';
import { RedisThrottlerStorage } from '../../throttle/redis-throttler-storage';
import { FileStorageService } from './file-storage.service';
import { FilesController } from './files.controller';
import { StreamingUploadInterceptor } from './upload-multer';

@Global()
@Module({
  imports: [ThrottlerModule.forRootAsync({
    imports: [ThrottleModule], inject: [RedisThrottlerStorage],
    useFactory: (storage: RedisThrottlerStorage) => ({ throttlers: [{ ttl: 60_000, limit: 60 }], storage }), // per-route limits come from @Throttle on the controller
  })],
  controllers: [FilesController],
  providers: [StreamingUploadInterceptor, FileStorageService, FileLinkRegistry, FileLinkService],
  exports: [FileStorageService, FileLinkRegistry, FileLinkService],
})
export class FilesModule implements OnModuleInit {
  constructor(private readonly links: FileLinkRegistry) {}
  onModuleInit() {
    // Features register their own linkable entities (FileLinkRegistry.register); customers is the existing one.
    this.links.register('customer', Customer);
  }
}
