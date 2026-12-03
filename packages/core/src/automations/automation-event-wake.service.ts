import { Inject, Injectable } from '@nestjs/common';

import type { AutomationStep } from '@dakly/contracts/automations/graph';

import { MessagingService } from '../messaging/messaging.service';
import { MINUTE_MS } from '../platform/time';
import { AutomationEventWaitsRepository } from './automation-event-waits.repository';
import { goOn, type RunFacts, type StepResult } from './automation-step-rules';

@Injectable()
export class AutomationEventWakeService {
  constructor(
    @Inject(AutomationEventWaitsRepository) private readonly waits: AutomationEventWaitsRepository,
    @Inject(MessagingService)
    private readonly messaging: Pick<MessagingService, 'hasInboundReplyAfterOutbound'>,
  ) {}

  async scheduleEventWait({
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
    if (wait.until !== 'event') return undefined;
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

  async wakeMatchingReplies(
    storeId: string,
    {
      contactId,
      conversationId,
      messageId,
      receivedAt,
    }: { contactId: string; conversationId: string; messageId: string; receivedAt: Date },
  ): Promise<void> {
    const waiting = await this.waits.listWaiting(storeId, contactId, receivedAt, {
      kind: 'replied',
    });
    for (const replyWait of waiting) {
      if (
        replyWait.providerMessageId &&
        (await this.messaging.hasInboundReplyAfterOutbound(
          storeId,
          conversationId,
          replyWait.providerMessageId,
          messageId,
        ))
      )
        await this.waits.wake(storeId, replyWait);
    }
  }

  async wakeOnTap(
    storeId: string,
    tap: { contactId: string; sendStepId: string; tappedAt: Date },
  ): Promise<void> {
    await this.waits.recordLinkTap(storeId, tap);
    const { contactId, sendStepId, tappedAt } = tap;
    const [wait] = await this.waits.listWaiting(storeId, contactId, tappedAt, {
      kind: 'tapped',
      sendStepId,
    });
    if (wait) await this.waits.wake(storeId, wait);
  }
}
