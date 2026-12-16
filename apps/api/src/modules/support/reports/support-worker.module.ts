import { Module } from '@nestjs/common';
import { SupportAiModule } from '../ai/support-ai.module';
import { GithubAuthProvider } from './github-auth.provider';
import { GithubClient } from './github.client';
import { SupportIssueService } from './support-issue.service';
import { SupportProcessor } from './support.processor';
import { SupportQueue } from './support.queue';

/** Owned by H2: the `support` queue processor (issue creation, sweeper). Imported by WorkerModule. */
@Module({ imports: [SupportAiModule], providers: [GithubAuthProvider, GithubClient, SupportQueue, SupportIssueService, SupportProcessor] })
export class SupportWorkerModule {}
