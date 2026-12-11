import { Injectable } from '@nestjs/common';
import type { BugSummary } from '@dt/shared';
import { templateSummary } from './bug-summary';
import { BugSummarizer, type BugBundle } from './bug-summarizer';

@Injectable()
export class TemplateBugSummarizer extends BugSummarizer {
  async summarize(bundle: BugBundle): Promise<BugSummary> { return templateSummary(bundle); }
}
