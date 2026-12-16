import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { FILE_MAX_BYTES } from '@dt/shared';
import type { Observable } from 'rxjs';
import { FileStorageService } from './file-storage.service';

/**
 * Multipart `file` part streamed straight to the staging dir (multer disk storage via `dest`; nothing is buffered in
 * memory). Nest's FileInterceptor removes the staged file when multer aborts (oversize, malformed) and when a pipe
 * rejects. It does NOT clean up when the handler itself throws: the controller's try/catch discards the staged file
 * (`FileStorageService.discardStaged`), and anything left by a crash is aged out by the staging sweep (#15).
 * The handler moves accepted files with `FileStorageService.commitUpload`. Built here (not as a static `FileInterceptor(...)`) because the staging dir comes
 * from the injected storage root.
 */
@Injectable()
export class StreamingUploadInterceptor implements NestInterceptor {
  private readonly inner: NestInterceptor;
  constructor(storage: FileStorageService) {
    const Inner = FileInterceptor('file', { dest: storage.uploadTmpDir, limits: { fileSize: FILE_MAX_BYTES, files: 1 } });
    this.inner = new Inner();
  }
  intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    return this.inner.intercept(ctx, next) as Promise<Observable<unknown>>;
  }
}
