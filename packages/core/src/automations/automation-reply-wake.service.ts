import { Inject, Injectable } from '@nestjs/common';

import type { AutomationStep } from '@dakly/contracts/automations/graph';

import { MessagingService } from '../messaging/messaging.service';
import { MINUTE_MS } from '../platform/time';
import { AutomationReplyWaitsRepository } from './automation-reply-waits.repository';
import { goOn, type RunFacts, type StepResult } from './automation-step-rules';

@Injectable()
export class AutomationReplyWakeService {
  constructor(
    @Inject(AutomationReplyWaitsRepository) private readonly waits: AutomationReplyWaitsRepository,
    @Inject(MessagingService)
    private readonly messaging: Pick<MessagingService, 'hasInboundReplyAfterOutbound'>,
  ) {}

  async scheduleReplyWait({
    stepKey,
    step,
    now,
    facts: { storeId, runId },
  }: {
    stepKey: string;
    step: Extract<AutomationStep, { kind: 'wait' }>;
    now: Date;
    facts: Pick<RunFacts, 'storeId' | 'runId'>;
  }): Promise<StepResult | undefined> {
    const { wait } = step;
    if (wait.until !== 'event' || wait.event !== 'replied') return undefined;
    if (await this.waits.hasScheduledWait(storeId, runId, stepKey)) return goOn(step.next, now);
    return {
      run: {
        status: 'waiting',
        currentStepKey: stepKey,
        wakeAt: new Date(now.getTime() + wait.timeoutMinutes * MINUTE_MS),
      },
      step: { stepKey, kind: 'wait', outcome: 'scheduled' },
    };
  }

  async wakeMatchingWaits(
    storeId: string,
    {
      contactId,
      conversationId,
      messageId,
      receivedAt,
    }: { contactId: string; conversationId: string; messageId: string; receivedAt: Date },
  ): Promise<void> {
    const waiting = await this.waits.listWaiting(storeId, contactId, receivedAt);
    for (const replyWait of waiting) {
      if (
        await this.messaging.hasInboundReplyAfterOutbound(
          storeId,
          conversationId,
          replyWait.providerMessageId,
          messageId,
        )
      )
        await this.waits.wake(storeId, replyWait);
    }
  }
}
