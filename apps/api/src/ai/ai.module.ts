import { Module } from '@nestjs/common';
import { ROOT_CAUSE_ANALYZER } from './root-cause-analyzer';
import { StubRootCauseAnalyzer } from './stub-root-cause-analyzer';

@Module({
  providers: [{ provide: ROOT_CAUSE_ANALYZER, useClass: StubRootCauseAnalyzer }],
  exports: [ROOT_CAUSE_ANALYZER],
})
export class AiModule {}
