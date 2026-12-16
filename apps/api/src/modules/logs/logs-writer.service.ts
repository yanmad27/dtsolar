import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../config/config.module';
import { AppLog } from '../../database/entities/app-log.entity';
import { logBuffer } from './log-buffer';

/** Connects the process-wide buffer to PostgreSQL (api and worker both provide it). Does nothing when LOG_PERSIST=false. */
@Injectable()
export class LogsWriterService implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(AppConfig) private readonly cfg: AppConfig, private readonly ds: DataSource) {}
  onModuleInit(): void {
    if (!this.cfg.logPersist) return;
    logBuffer.start(async (rows) => { await this.ds.createQueryBuilder().insert().into(AppLog).values(rows as never).execute(); });
  }
  async onModuleDestroy(): Promise<void> {
    if (this.cfg.logPersist) await logBuffer.stop();
  }
  /** For tests and shutdown. */
  flush(): Promise<void> { return logBuffer.flush(); }
}
