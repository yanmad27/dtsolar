import { Module } from '@nestjs/common';
import { ROOT_CAUSE_ANALYZER } from './root-cause-analyzer';
import { RuleBasedRootCauseAnalyzer } from './rule-based-root-cause-analyzer';

@Module({
  providers: [{ provide: ROOT_CAUSE_ANALYZER, useClass: RuleBasedRootCauseAnalyzer }],
  exports: [ROOT_CAUSE_ANALYZER],
})
export class AiModule {}
