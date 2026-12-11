import type { BugSummary, ClientEvent, LogEntryDto } from '@dt/shared';

export interface BugBundle {
  description: string;
  route?: string;
  clientEvents?: ClientEvent[];
  serverTrace?: LogEntryDto[];
}

/** Turns a bug report bundle into a validated BugSummary. Never throws: falls back to the template summary. */
export abstract class BugSummarizer {
  abstract summarize(bundle: BugBundle): Promise<BugSummary>;
}
