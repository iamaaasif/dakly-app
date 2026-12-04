import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Logger, Module, type INestApplicationContext } from '@nestjs/common';
import { DiscoveryModule, NestFactory } from '@nestjs/core';
import { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { DaklyEvent } from '@dakly/contracts/events/dakly-event';
import { createDatabase } from '@dakly/db/client';

import { loadEnv, resetEnvForTests } from '../config/env';
import { DatabaseModule } from '../database/database.module';
import { StoreTransaction } from '../database/store-transaction';
import { ErrorReportingModule } from '../logging/error-reporting.module';
import { BulkJobDispatcher, TransactionalJobDispatcher } from '../queue/job-dispatcher';
import type { JobHandler } from '../queue/job-handler';
import { QUEUES } from '../queue/queues';
import { toRedisConnection } from '../queue/redis-connection';
import { HandlesEvent } from './handles-event';
import { OutboxRelayModule } from './outbox-relay.module';
import { OutboxRelayService } from './outbox-relay.service';
import { OutboxModule } from './outbox.module';
import { OutboxRepository } from './outbox.repository';
import { OutboxService } from './outbox.service';

class TagAddedProbe implements JobHandler {
  async handle() {}
}
HandlesEvent('contact.tag_added', { queue: QUEUES.transactional })(TagAddedProbe);

class CardPostbackProbe implements JobHandler {
  async handle() {}
}
HandlesEvent('message.postback_received', { queue: QUEUES.inbound })(CardPostbackProbe);

class WorkflowPostbackProbe implements JobHandler {
  async handle() {}
}
HandlesEvent('message.postback_received', { queue: QUEUES.inbound })(WorkflowPostbackProbe);

type Handled = { subscriber: string; contactId: string };
const handled: Handled[] = [];
let workflowFailuresLeft = 0;

function contactIdOf(data: unknown) {
  return (data as { payload: { contactId: string } }).payload.contactId;
}

// Bulk runs one job at a time on this one worker, so the subscriber sees events in queued order.
class RefreshContactStats implements JobHandler {
  async handle(data: unknown) {
    handled.push({ subscriber: 'RefreshContactStats', contactId: contactIdOf(data) });
  }
}
HandlesEvent('contact.created', { queue: QUEUES.bulk })(RefreshContactStats);

class StartContactWorkflow implements JobHandler {
  async handle(data: unknown) {
    if (workflowFailuresLeft > 0) {
      workflowFailuresLeft -= 1;
      throw new Error('Workflow store unavailable');
    }
    handled.push({ subscriber: 'StartContactWorkflow', contactId: contactIdOf(data) });
  }
}
HandlesEvent('contact.created', { queue: QUEUES.transactional, retryBackoffMs: 60_000 })(
  StartContactWorkflow,
);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [];
let application: INestApplicationContext;
let outbox: OutboxService;
let relay: OutboxRelayService;
let storeTransaction: StoreTransaction;
let queues: Queue[];

function contactCreated(storeId: string): DaklyEvent {
  return {
    type: 'contact.created',
    storeId,
    occurredAt: new Date().toISOString(),
    payload: { contactId: randomUUID() },
  };
}

async function publishCommitted() {
  const storeId = randomUUID();
  storeIds.push(storeId);
  const event = contactCreated(storeId);
  await storeTransaction.run(storeId, () => outbox.publish(event));
  return { storeId, contactId: contactIdOf(event) };
}

async function until(condition: () => boolean | Promise<boolean>) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await condition()) return;
    await setTimeout(25);
  }
  throw new Error('Condition not reached');
}

async function jobsFor(contactId: string) {
  const jobs = await Promise.all(
    queues.map((queue) =>
      queue.getJobs(['waiting', 'active', 'delayed', 'completed', 'failed', 'prioritized']),
    ),
  );
  return jobs
    .flat()
    .filter(
      (job) =>
        (job.name === 'RefreshContactStats' || job.name === 'StartContactWorkflow') &&
        contactIdOf(job.data) === contactId,
    );
}

function handledBy(contactId: string) {
  return handled
    .filter((entry) => entry.contactId === contactId)
    .map((entry) => entry.subscriber)
    .sort();
}

async function outboxRow(contactId: string) {
  const { rows } = await admin.pool.query<{ attempts: number; isPublished: boolean }>(
    `select attempts, published_at is not null as "isPublished"
     from outbox_events where payload->>'contactId'=$1`,
    [contactId],
  );
  return rows;
}

// Lets a claimed row be claimed again without waiting for its one-minute claim to lapse.
async function expireClaim(contactId: string) {
  await admin.pool.query(
    `update outbox_events set claimed_at=now()-interval '2 minutes' where payload->>'contactId'=$1`,
    [contactId],
  );
}

beforeAll(async () => {
  vi.stubEnv('OUTBOX_CONTACT_TAG_REFERENCES', 'true');
  vi.stubEnv('OUTBOX_POSTBACK_REFERENCES', 'true');
  resetEnvForTests();
  class TestModule {}
  Module({
    imports: [
      DiscoveryModule,
      DatabaseModule,
      ErrorReportingModule,
      OutboxModule,
      OutboxRelayModule,
      BullModule.forRoot({
        connection: toRedisConnection(loadEnv().REDIS_URL),
        prefix: `${loadEnv().QUEUE_PREFIX}-${randomUUID()}`,
      }),
      BullModule.registerQueue({ name: QUEUES.transactional }),
      BullModule.registerQueue({ name: QUEUES.bulk }),
    ],
    providers: [
      RefreshContactStats,
      StartContactWorkflow,
      TagAddedProbe,
      CardPostbackProbe,
      WorkflowPostbackProbe,
      TransactionalJobDispatcher,
      BulkJobDispatcher,
    ],
  })(TestModule);
  application = await NestFactory.createApplicationContext(TestModule, { logger: false });
  outbox = application.get(OutboxService);
  relay = application.get(OutboxRelayService);
  storeTransaction = application.get(StoreTransaction);
  queues = [
    application.get<Queue>(getQueueToken(QUEUES.transactional)),
    application.get<Queue>(getQueueToken(QUEUES.bulk)),
  ];
});

afterEach(() => {
  vi.restoreAllMocks();
  workflowFailuresLeft = 0;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  resetEnvForTests();
  await application.close();
  await admin.pool.query('delete from outbox_events where store_id = any($1::uuid[])', [storeIds]);
  await admin.pool.end();
});

describe('OutboxRelayService', () => {
  it('never relays an event published in a rolled-back store transaction', async () => {
    const storeId = randomUUID();
    storeIds.push(storeId);
    const event = contactCreated(storeId);
    await expect(
      storeTransaction.run(storeId, async () => {
        await outbox.publish(event);
        throw new Error('Contact save failed');
      }),
    ).rejects.toThrow('Contact save failed');
    const committed = await publishCommitted();

    await relay.relay();

    await until(async () => handledBy(committed.contactId).length === 2);
    expect(await outboxRow(contactIdOf(event))).toEqual([]);
    expect(await jobsFor(contactIdOf(event))).toEqual([]);
  });

  it('rejects an event published outside a store transaction', async () => {
    const storeId = randomUUID();
    await expect(outbox.publish(contactCreated(storeId))).rejects.toMatchObject({
      code: 'STORE_TRANSACTION_REQUIRED',
    });
  });

  it('rejects an event for another store than the open store transaction', async () => {
    const storeId = randomUUID();
    await expect(
      storeTransaction.run(storeId, () => outbox.publish(contactCreated(randomUUID()))),
    ).rejects.toThrow('Cannot change stores inside a transaction');
  });

  it('publishes several events of one store together and rejects a mix of stores', async () => {
    const storeId = randomUUID();
    storeIds.push(storeId);
    const events = [contactCreated(storeId), contactCreated(storeId)];
    await storeTransaction.run(storeId, () => outbox.publishAll(events));
    for (const event of events) expect(await outboxRow(contactIdOf(event))).toHaveLength(1);
    const mixed = [contactCreated(storeId), contactCreated(randomUUID())];
    await expect(
      storeTransaction.run(storeId, () => outbox.publishAll(mixed)),
    ).rejects.toMatchObject({ code: 'OUTBOX_STORE_MISMATCH' });
    for (const event of mixed) expect(await outboxRow(contactIdOf(event))).toEqual([]);
  });

  it('queues each subscriber job once when two relays run at the same time', async () => {
    const events = [await publishCommitted(), await publishCommitted(), await publishCommitted()];
    // Both relays reach the claim before either runs it.
    const claim = OutboxRepository.prototype.claim;
    let claims = 0;
    let bothClaiming!: () => void;
    const overlap = new Promise<void>((resolve) => (bothClaiming = resolve));
    vi.spyOn(OutboxRepository.prototype, 'claim').mockImplementation(async function (
      this: OutboxRepository,
      limit,
    ) {
      if (++claims === 2) bothClaiming();
      await overlap;
      return claim.call(this, limit);
    });

    await Promise.all([relay.relay(), relay.relay()]);

    for (const { contactId } of events) {
      await until(() => handledBy(contactId).length === 2);
      expect((await jobsFor(contactId)).length).toBe(2);
      expect(await outboxRow(contactId)).toEqual([{ attempts: 1, isPublished: true }]);
    }
    await setTimeout(200);
    for (const { contactId } of events)
      expect(handledBy(contactId)).toEqual(['RefreshContactStats', 'StartContactWorkflow']);
  });

  it('queues no duplicate when a relay stopped after queueing and before marking', async () => {
    const { contactId } = await publishCommitted();
    vi.spyOn(OutboxRepository.prototype, 'markPublished').mockRejectedValueOnce(
      new Error('Connection lost'),
    );

    await expect(relay.relay()).rejects.toThrow('Connection lost');
    await until(() => handledBy(contactId).length === 2);
    expect(await outboxRow(contactId)).toEqual([{ attempts: 1, isPublished: false }]);
    await expireClaim(contactId);
    await relay.relay();

    expect(await outboxRow(contactId)).toEqual([{ attempts: 2, isPublished: true }]);
    await setTimeout(200);
    expect((await jobsFor(contactId)).length).toBe(2);
    expect(handledBy(contactId)).toEqual(['RefreshContactStats', 'StartContactWorkflow']);
  });

  it('queues an id only when erasure commits after a tag claim and skips a relay retry', async () => {
    const storeId = randomUUID();
    storeIds.push(storeId);
    const contactId = randomUUID();
    const occurredAt = new Date().toISOString();
    await storeTransaction.run(storeId, () =>
      outbox.publish({
        storeId,
        type: 'contact.tag_added',
        occurredAt,
        payload: { contactId, tag: 'private tag' },
      }),
    );
    const {
      rows: [{ id }],
    } = await admin.pool.query<{ id: string }>('select id from outbox_events where store_id = $1', [
      storeId,
    ]);
    const claim = OutboxRepository.prototype.claim;
    vi.spyOn(OutboxRepository.prototype, 'claim').mockImplementationOnce(async function (
      this: OutboxRepository,
      limit,
    ) {
      const claimed = await claim.call(this, limit);
      expect(claimed.find((row) => row.id === id)?.payload).toEqual({
        contactId,
        tag: 'private tag',
      });
      await storeTransaction.run(storeId, () =>
        outbox.publish({
          storeId,
          type: 'contact.erased',
          occurredAt,
          payload: { contactId, conversationIds: [], attachmentKeys: [] },
        }),
      );
      return claimed;
    });
    vi.spyOn(OutboxRepository.prototype, 'markPublished').mockRejectedValueOnce(
      new Error('Connection lost'),
    );

    await expect(relay.relay()).rejects.toThrow('Connection lost');
    const job = await queues[0]!.getJob(`${id}-TagAddedProbe`);
    expect(job?.data).toEqual({ id, storeId, type: 'contact.tag_added' });
    await expireClaim(contactId);
    await relay.relay();

    const row = await admin.pool.query(
      'select attempts, payload from outbox_events where id = $1',
      [id],
    );
    expect(row.rows).toEqual([{ attempts: 1, payload: { contactId } }]);
  });

  it('scrubs exact legacy postback jobs and never copies a stale claimed payload', async () => {
    const storeId = randomUUID();
    storeIds.push(storeId);
    const contactId = randomUUID();
    const conversationId = randomUUID();
    const occurredAt = new Date().toISOString();
    const payload = {
      contactId,
      conversationId,
      channel: 'messenger',
      postback: 'private text',
    } as const;
    const type = 'message.postback_received' as const;
    await storeTransaction.run(storeId, () =>
      outbox.publish({ storeId, type, occurredAt, payload }),
    );
    const {
      rows: [event],
    } = await admin.pool.query<{ id: string }>(
      'select id from outbox_events where store_id=$1 and type=$2',
      [storeId, type],
    );
    const reference = { id: event!.id, storeId, type };
    const inbound = application.get<Queue>(getQueueToken(QUEUES.inbound));
    const old = { ...reference, occurredAt, payload };
    const wrongShop = { ...old, storeId: randomUUID() };
    const unrelated = { ...old, id: randomUUID() };
    const add = (name: string, data: typeof old) =>
      inbound.add(name, data, { jobId: `${data.id}-${name}` });
    const legacy = await add('CardPostbackProbe', old);
    const wrong = await add('WorkflowPostbackProbe', wrongShop);
    const other = await add('CardPostbackProbe', unrelated);
    const queued = vi.spyOn(inbound, 'addBulk');
    const claim = OutboxRepository.prototype.claim;
    vi.spyOn(OutboxRepository.prototype, 'claim').mockImplementationOnce(async function (
      this: OutboxRepository,
      limit,
    ) {
      const claimed = await claim.call(this, limit);
      expect(claimed.find(({ id }) => id === reference.id)?.payload).toEqual(payload);
      await storeTransaction.run(storeId, () =>
        outbox.publish({
          storeId,
          type: 'contact.erased',
          occurredAt,
          payload: { contactId, conversationIds: [conversationId], attachmentKeys: [] },
        }),
      );
      return claimed;
    });
    await relay.relay();
    expect(queued).toHaveBeenCalledWith([
      expect.objectContaining({ name: 'CardPostbackProbe', data: reference }),
      expect.objectContaining({ name: 'WorkflowPostbackProbe', data: reference }),
    ]);
    expect(await outbox.readPostbackJob(old)).toBeUndefined();
    await relay.scrubLegacyPostbacks();
    await relay.scrubLegacyPostbacks();
    expect((await inbound.getJob(legacy.id!))?.data).toEqual(reference);
    expect(await (await inbound.getJob(legacy.id!))?.getState()).toBe('waiting');
    expect((await inbound.getJob(wrong.id!))?.data).toEqual(wrongShop);
    expect((await inbound.getJob(other.id!))?.data).toEqual(unrelated);
  });

  it('keeps only exact cleanup identity after replay expiry until Redis cleanup succeeds', async () => {
    const storeId = randomUUID();
    storeIds.push(storeId);
    const type = 'message.postback_received' as const;
    const id = randomUUID();
    const payload = {
      contactId: randomUUID(),
      conversationId: randomUUID(),
      channel: 'messenger',
      postback: 'expired private text',
    };
    await admin.pool.query(
      `insert into outbox_events(id, store_id, type, payload, occurred_at, published_at)
       values ($1,$2,$3,$4,now() - interval '8 days',now() - interval '8 days')`,
      [id, storeId, type, payload],
    );
    const inbound = application.get<Queue>(getQueueToken(QUEUES.inbound));
    const reference = { id, storeId, type };
    const legacy = await inbound.add(
      'CardPostbackProbe',
      { ...reference, payload, occurredAt: new Date().toISOString() },
      { jobId: `${id}-CardPostbackProbe` },
    );
    const row = () => admin.pool.query('select payload from outbox_events where id = $1', [id]);

    await outbox.purgePublished();
    expect((await row()).rows).toEqual([{ payload: { postbackQueueCleanup: true } }]);
    expect(await outbox.readPostbackJob(legacy.data)).toBeUndefined();

    const getJob = inbound.getJob.bind(inbound);
    const cleanup = vi.spyOn(inbound, 'getJob').mockImplementation(async (jobId) => {
      if (jobId === legacy.id) throw new Error('Redis unavailable');
      return getJob(jobId);
    });
    await expect(relay.scrubLegacyPostbacks()).rejects.toThrow('Redis unavailable');
    cleanup.mockRestore();
    await outbox.purgePublished();
    expect((await row()).rows).toEqual([{ payload: { postbackQueueCleanup: true } }]);

    await relay.scrubLegacyPostbacks();
    expect((await inbound.getJob(legacy.id!))?.data).toEqual(reference);
    await outbox.purgePublished();
    expect((await row()).rows).toEqual([]);
  });

  it('retries a failing subscriber without affecting another subscriber of the event', async () => {
    workflowFailuresLeft = 1;
    const { contactId } = await publishCommitted();

    await relay.relay();

    await until(() => handledBy(contactId).includes('RefreshContactStats'));
    const workflowJob = async () =>
      (await jobsFor(contactId)).find((job) => job.name === 'StartContactWorkflow')!;
    await until(async () => (await (await workflowJob()).getState()) === 'delayed');
    expect(handledBy(contactId)).toEqual(['RefreshContactStats']);
    expect((await workflowJob()).opts.backoff).toEqual({ type: 'exponential', delay: 60_000 });
    const unchanged = (await jobsFor(contactId)).find((job) => job.name === 'RefreshContactStats');
    expect(unchanged?.opts.backoff).toEqual({ type: 'exponential', delay: 30_000 });
    await (await workflowJob()).promote();
    await until(() => handledBy(contactId).length === 2);
    expect(handledBy(contactId)).toEqual(['RefreshContactStats', 'StartContactWorkflow']);
    expect((await workflowJob()).attemptsMade).toBe(2);
  });

  it('delivers events from one store to a bulk subscriber in the order they were published', async () => {
    const storeId = randomUUID();
    storeIds.push(storeId);
    const contactIds: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const event = contactCreated(storeId);
      await storeTransaction.run(storeId, () => outbox.publish(event));
      contactIds.push(contactIdOf(event));
      // Ids order by millisecond, so each event gets a later one than the last.
      await setTimeout(2);
    }

    await relay.relay();

    const received = () =>
      handled
        .filter((entry) => entry.subscriber === 'RefreshContactStats')
        .map((entry) => entry.contactId)
        .filter((contactId) => contactIds.includes(contactId));
    await until(() => received().length === 5);
    expect(received()).toEqual(contactIds);
  });

  it('stops claiming a row that failed to relay ten times', async () => {
    const { storeId, contactId } = await publishCommitted();
    const addBulk = vi
      .spyOn(Queue.prototype, 'addBulk')
      .mockRejectedValue(new Error('Valkey unavailable'));
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    for (let failure = 1; failure < 10; failure += 1) {
      await expect(relay.relay()).rejects.toThrow('Valkey unavailable');
      await expireClaim(contactId);
    }
    await expect(relay.relay()).rejects.toMatchObject({ code: 'OUTBOX_EVENTS_PARKED' });
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).toContain('contact.created');
    expect(JSON.stringify(log.mock.calls)).not.toMatch(new RegExp(`${contactId}|${storeId}`));
    await expireClaim(contactId);
    addBulk.mockRestore();

    await relay.relay();

    expect(await outboxRow(contactId)).toEqual([{ attempts: 10, isPublished: false }]);
    expect(await jobsFor(contactId)).toEqual([]);
  });
});
