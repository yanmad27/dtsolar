import { Module } from '@nestjs/common';

/** Owned by L1: worker-side log persistence and the `logs.purge` job. Empty stub from S0; imported by WorkerModule. */
@Module({})
export class LogsWorkerModule {}
