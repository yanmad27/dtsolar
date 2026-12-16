import { Module } from '@nestjs/common';
import { FileStorageService } from '../file-storage.service';
import { OrphanSweepProcessor } from './orphan-sweep.processor';

/** Worker-side file maintenance (`files.orphan-sweep`). Imported by WorkerModule. */
@Module({ providers: [FileStorageService, OrphanSweepProcessor] })
export class FilesWorkerModule {}
