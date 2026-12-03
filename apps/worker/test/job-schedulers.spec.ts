import 'reflect-metadata';
import type { Queue } from 'bullmq';
import { describe, expect, it } from 'vitest';

import { SocialPublishingModule } from '@dakly/core/social/social-publishing.module';

import { JobSchedulers } from '../src/job-schedulers';
import { WorkerModule } from '../src/worker.module';

function recordingQueue() {
  const schedulers: unknown[][] = [];
  const added: unknown[][] = [];
  const queue = {
    add: async (...args: unknown[]) => {
      added.push(args);
    },
    getJobScheduler: async (name: string) => schedulers.findLast(([id]) => id === name)?.[1],
    upsertJobScheduler: async (...args: unknown[]) => {
      schedulers.push(args);
    },
  } as unknown as Queue;
  return { queue, schedulers, added };
}

const scheduler = (name: string, schedule: number | { pattern: string; tz: string } = 30000) => [
  name,
  typeof schedule === 'number' ? { every: schedule } : schedule,
  {
    name,
    data: {},
    opts: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 30000 },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  },
];

describe('Worker job schedulers', () => {
  it('registers social publishing jobs only when Meta is configured', () => {
    expect(WorkerModule.register(undefined).imports).toEqual([]);
    expect(WorkerModule.register('fake').imports).toEqual([
      expect.objectContaining({ module: SocialPublishingModule }),
    ]);
  });

  it('registers post recovery every minute and the metrics sweep every hour under fixed ids', async () => {
    const sync = recordingQueue();
    const publishing = new SocialPublishingModule(sync.queue);
    await publishing.onApplicationBootstrap();
    await publishing.onApplicationBootstrap();
    expect(sync.schedulers).toEqual([
      scheduler('recover-post-targets', 60000),
      scheduler('queue-post-metrics-refreshes', 3600000),
      scheduler('queue-follower-refreshes', 86400000),
      scheduler('recover-post-targets', 60000),
      scheduler('queue-post-metrics-refreshes', 3600000),
      scheduler('queue-follower-refreshes', 86400000),
    ]);
  });

  it('registers each scheduled job on its queue at its interval under a fixed id', async () => {
    const transactional = recordingQueue();
    const bulk = recordingQueue();
    const sync = recordingQueue();
    const payments = recordingQueue();
    const workflow = recordingQueue();
    const campaign = recordingQueue();
    const schedulers = new JobSchedulers(
      transactional.queue,
      bulk.queue,
      sync.queue,
      payments.queue,
      workflow.queue,
      campaign.queue,
    );
    await schedulers.onApplicationBootstrap();
    await schedulers.onApplicationBootstrap();
    // The same fixed id both times, so the queue keeps one backfill start.
    expect(
      bulk.added.map(([name, , options]) => [name, (options as { jobId: string }).jobId]),
    ).toEqual(
      Array(2).fill(['start-product-photo-tag-backfill', 'start-product-photo-tag-backfill']),
    );
    const sweeps = [
      scheduler('send-due-security-notices'),
      scheduler('send-later-lead-follow-ups', 60000),
      scheduler('staff-alert-relay'),
      scheduler('relay-outbox', 1000),
      scheduler('wake-snoozed-notifications'),
      scheduler('remind-due-contact-follow-ups', 300000),
      scheduler('escalate-unopened-fix-now', 60000),
      scheduler('recover-webhook-events', 60000),
    ];
    expect(transactional.schedulers).toEqual([...sweeps, ...sweeps]);
    const bulkIntervals = [
      scheduler('staff-audit-maintenance'),
      scheduler('check-ai-cost-ceiling', 900000),
      scheduler('fail-stuck-imports'),
    ];
    expect(bulk.schedulers).toEqual([
      ...bulkIntervals,
      scheduler('queue-conversation-memories', 600000),
      scheduler('erase-deleted-contacts', { pattern: '30 1 * * *', tz: 'UTC' }),
      scheduler('purge-assistant-history', { pattern: '30 2 * * *', tz: 'UTC' }),
      scheduler('sweep-contact-stats', { pattern: '0 0 * * *', tz: 'UTC' }),
      scheduler('sweep-automation-birthdays', { pattern: '0 * * * *', tz: 'UTC' }),
      scheduler('sweep-customer-insights', { pattern: '0 20 * * *', tz: 'UTC' }),
      scheduler('sweep-analytics', { pattern: '0 0 * * *', tz: 'UTC' }),
      scheduler('purge-webhook-events', { pattern: '0 0 * * *', tz: 'UTC' }),
      scheduler('run-golden-eval', { pattern: '0 20 * * *', tz: 'UTC' }),
      scheduler('run-maintenance', { pattern: '0 19 * * *', tz: 'UTC' }),
      scheduler('start-product-search-backfill', { pattern: '0 21 * * *', tz: 'UTC' }),
      ...bulkIntervals,
      scheduler('queue-conversation-memories', 600000),
    ]);
    expect(sync.schedulers).toEqual([
      scheduler('queue-channel-token-checks', 86400000),
      scheduler('queue-whatsapp-template-syncs', 21600000),
      scheduler('reconcile-meta-page-subscriptions', 86400000),
      scheduler('queue-conversation-returns', 60000),
      scheduler('queue-channel-token-checks', 86400000),
      scheduler('queue-whatsapp-template-syncs', 21600000),
      scheduler('reconcile-meta-page-subscriptions', 86400000),
      scheduler('queue-conversation-returns', 60000),
    ]);
    expect(payments.schedulers).toEqual([
      scheduler('recover-payment-callbacks', 60000),
      scheduler('sweep-payment-checks'),
      scheduler('sweep-subscription-renewals', { pattern: '0 10 * * *', tz: 'Asia/Dhaka' }),
      scheduler('sweep-payment-settlements', { pattern: '0 0 * * *', tz: 'Asia/Dhaka' }),
      scheduler('recover-payment-callbacks', 60000),
      scheduler('sweep-payment-checks'),
    ]);
    expect(workflow.schedulers).toEqual([
      scheduler('wake-due-runs', 60000),
      scheduler('wake-due-runs', 60000),
    ]);
    expect(campaign.schedulers).toEqual([
      scheduler('start-due-campaigns', 60000),
      scheduler('start-due-campaigns', 60000),
    ]);
  });
});
