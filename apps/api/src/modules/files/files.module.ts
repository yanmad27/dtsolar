import { Global, Module, OnModuleInit } from '@nestjs/common';
import { FileLinkRegistry, FileLinkService } from '../../core/file-links';
import { Customer } from '../../database/entities/customer.entity';
import { FileStorageService } from './file-storage.service';
import { FilesController } from './files.controller';
import { StreamingUploadInterceptor } from './upload-multer';

@Global()
@Module({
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
