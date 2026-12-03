import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AssistantHistoryRetentionService } from '../assistant-history-retention.service';

export const PURGE_ASSISTANT_HISTORY = 'purge-assistant-history';

// This sweep resolves shops inside the worker.
const payload = z.strictObject({});

@HandlesJob({ queue: QUEUES.bulk, name: PURGE_ASSISTANT_HISTORY })
export class PurgeAssistantHistoryJob implements JobHandler {
  constructor(
    @Inject(AssistantHistoryRetentionService)
    private readonly history: AssistantHistoryRetentionService,
  ) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.history.purgeExpired();
  }
}
