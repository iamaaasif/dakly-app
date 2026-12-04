import { expect, it, vi } from 'vitest';

import type { OutboxService } from '../../platform/outbox/outbox.service';
import type { AiAgentService } from '../ai-agent.service';
import { AnswerCardTap } from './answer-card-tap.job';

it('uses the stored tap and event age for the recovery cutoff and skips an erased event', async () => {
  const data = { id: 'event', storeId: 'store', type: 'message.postback_received' };
  const occurredAt = '2026-11-20T10:00:00.000Z';
  const readPostbackJob = vi
    .fn()
    .mockResolvedValueOnce({
      ...data,
      occurredAt,
      payload: { conversationId: 'conversation', postback: 'card:human' },
    })
    .mockResolvedValue(undefined);
  const answerCardTap = vi.fn();
  const handler = new AnswerCardTap(
    { answerCardTap } as unknown as AiAgentService,
    { readPostbackJob } as unknown as OutboxService,
  );

  await handler.handle(data);
  await handler.handle(data);

  expect(answerCardTap).toHaveBeenCalledExactlyOnceWith(data.storeId, {
    conversationId: 'conversation',
    tapId: data.id,
    postback: 'card:human',
    occurredAt: new Date(occurredAt),
  });
});
