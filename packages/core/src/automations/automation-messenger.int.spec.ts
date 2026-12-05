import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';

import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { type INestApplicationContext, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AutomationGraph, AutomationStep } from '@dakly/contracts/automations/graph';
import { automationTemplates, type TemplateKey } from '@dakly/contracts/automations/templates';
import { releaseOneMessagingChannels } from '@dakly/contracts/channels';
import { createDatabase } from '@dakly/db/client';
import { MetaRequestError } from '@dakly/providers/channel/channel-driver';
import { FakeMetaChannelDriver } from '@dakly/providers/channel/meta/fake-meta-channel-driver';
import { MailpitSmsDriver } from '@dakly/providers/sms/mailpit/mailpit-sms-driver';

import { BillingModule } from '../billing/billing.module';
import { LinksService } from '../links/links.service';
import { OrdersService } from '../orders/orders.service';
import { Clock } from '../platform/clock';
import { loadEnv, resetEnvForTests } from '../platform/config/env';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { DatabaseModule } from '../platform/database/database.module';
import { runWithJobContext } from '../platform/logging/job-context';
import { QUEUES } from '../platform/queue/queues';
import { toRedisConnection } from '../platform/queue/redis-connection';
import { AutomationPriorityRepository } from './automation-priority.repository';
import { AutomationReviewService } from './automation-review.service';
import { AutomationRunsModule } from './automation-runs.module';
import { AutomationsModule } from './automations.module';
import { AutomationsService } from './automations.service';
import { AnswerAutomationConfirmationTap } from './jobs/answer-automation-confirmation-tap.job';
import { ContinueAutomationRunJob } from './jobs/continue-automation-run.job';
import { WakeDueRunsJob } from './jobs/wake-due-runs.job';

class TestModule {}
Module({
  imports: [
    DatabaseModule,
    AutomationRunsModule,
    AutomationsModule,
    BillingModule,
    BullModule.forRoot({
      connection: toRedisConnection(loadEnv().REDIS_URL),
      prefix: `${loadEnv().QUEUE_PREFIX}-workflow-messenger-${randomUUID()}`,
    }),
    BullModule.registerQueue({ name: QUEUES.workflow }),
  ],
  providers: [WakeDueRunsJob, ContinueAutomationRunJob],
})(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeId = randomUUID();
const storefrontUrl = 'https://shop.example.com/collection';
const otherStoreId = randomUUID();
const ownerId = randomUUID();
const HOUR = 60 * 60 * 1000;
// Tomorrow at 12:00 in Dhaka (UTC+6): outside quiet hours.
const today = new Date();
const noon = new Date(
  Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1, 6),
);
const end: AutomationStep = { kind: 'exit' };
const pages = { older: randomUUID(), newer: randomUUID(), instagram: randomUUID() };
let app: INestApplicationContext;

async function connect(id: string, shop = storeId, kind = 'facebook_page') {
  const secret = app
    .get(EnvelopeEncryption)
    .encrypt(
      { owner: 'store', storeId: shop, purpose: 'channel-access-token' },
      Buffer.from('fixture-page-credential'),
    );
  await admin.pool.query(
    `insert into channel_connections(id,store_id,kind,external_account_id,display_name,connected_at,
      access_token_ciphertext,key_version)
     values($1::uuid,$2,$5,$1::text,'পেজ', now() - interval '30 days',$3,$4)`,
    [id, shop, secret.ciphertext, secret.keyVersion, kind],
  );
}

// A contact who wrote to `pageId` `hoursAgo` hours before the mocked now.
async function shopper(
  writes: {
    pageId: string;
    psid: string;
    hoursAgo: number;
    channel?: 'messenger' | 'instagram';
  }[],
  shop = storeId,
  hasConsent = true,
) {
  const contactId = randomUUID();
  await admin.pool.query(
    "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'সুমি আক্তার',$3,'messenger','customer')",
    [contactId, shop, `0171${Math.floor(Math.random() * 1e7)}`.padEnd(11, '0')],
  );
  for (const channel of hasConsent ? ['messenger', 'instagram', 'sms'] : [])
    await admin.pool.query(
      "insert into consents(id,store_id,contact_id,channel,status,source) values(gen_random_uuid(),$1,$2,$3,'granted','checkout')",
      [shop, contactId, channel],
    );
  for (const { pageId, psid, hoursAgo, channel = 'messenger' } of writes) {
    await admin.pool.query(
      'insert into contact_identities(id,store_id,contact_id,channel_connection_id,channel,external_id) values(gen_random_uuid(),$1,$2,$3,$5,$4)',
      [shop, contactId, pageId, `${psid}-${contactId}`, channel],
    );
    await admin.pool.query(
      'insert into conversations(id,store_id,contact_id,channel_connection_id,channel,last_inbound_at) values(gen_random_uuid(),$1,$2,$3,$5,$4)',
      [shop, contactId, pageId, new Date(noon.getTime() - hoursAgo * HOUR), channel],
    );
  }
  return contactId;
}

function sendStep(
  channels: ('messenger' | 'instagram' | 'sms')[],
): Extract<AutomationStep, { kind: 'send' }> {
  return {
    kind: 'send',
    category: 'marketing',
    channels,
    message: { text: 'নতুন কালেকশন এসেছে', buttons: [{ key: 'yes', label: 'দেখুন' }] },
    ifNotReachable: 'skip',
    reviewBeforeSending: false,
    next: 'end',
  };
}

// A run due on the send step now; returns what the worker needs to run it.
async function dueRun(
  step: AutomationStep,
  contactId: string,
  orderId?: string,
  {
    templateKey,
    runId = randomUUID(),
    enteredAt,
  }: {
    templateKey?: TemplateKey;
    runId?: string;
    enteredAt?: Date;
  } = {},
) {
  const orderGraph = automationTemplates[templateKey ?? 'cod_order_confirmation'].graph;
  const graph: AutomationGraph = orderId
    ? {
        ...orderGraph,
        firstStepKey: 'first',
        steps: { ...orderGraph.steps, first: step },
      }
    : {
        trigger: { key: 'consent_given', filters: [] },
        reEntry: { rule: 'once' },
        workflowFilters: [],
        goal: null,
        exitConditions: [],
        firstStepKey: 'first',
        steps: { first: step, end },
      };
  const automationId = randomUUID();
  const versionId = randomUUID();
  await admin.pool.query(
    "insert into automations(id,store_id,name,trigger_type,draft_graph,status,template_key) values($1,$2,'স্বাগতম',$3,'{}','active',$4)",
    [
      automationId,
      storeId,
      graph.trigger.key,
      templateKey ?? (orderId ? 'cod_order_confirmation' : null),
    ],
  );
  await admin.pool.query(
    'insert into automation_versions(id,store_id,automation_id,version,graph) values($1,$2,$3,1,$4)',
    [versionId, storeId, automationId, JSON.stringify(graph)],
  );
  await admin.pool.query('update automations set published_version_id=$1 where id=$2', [
    versionId,
    automationId,
  ]);
  await admin.pool.query(
    `insert into automation_runs(id,store_id,automation_id,version_id,contact_id,trigger_key,current_step_key,status,wake_at,trigger_order_id,entered_at)
     values($1,$2,$3,$4,$5,$6,'first','waiting',now() - interval '1 minute',$7,coalesce($8,now()))`,
    [
      runId,
      storeId,
      automationId,
      versionId,
      contactId,
      `event-${runId}`,
      orderId ?? null,
      enteredAt ?? null,
    ],
  );
  return runId;
}

async function confirmationRun(
  number: number,
  hoursAgo = 2,
  step = automationTemplates.cod_order_confirmation.graph.steps.ask!,
) {
  const contactId = await shopper([{ pageId: pages.newer, psid: 'cod', hoursAgo }]);
  const orderId = await seedOrder(contactId, number, 'to_confirm');
  const runId = await dueRun(step, contactId, orderId);
  return { contactId, orderId, runId };
}

async function seedOrder(contactId: string, number: number, stage: 'to_confirm' | 'with_courier') {
  const orderId = randomUUID();
  await admin.pool.query(
    `insert into orders(id,store_id,number,buyer_contact_id,source,created_by_type,stage,recipient_name,
      recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,delivery_charge_poisha,cod_amount_poisha)
     values($1,$2,$3,$4,'manual','user',$5,'সুমি','01811000001','Mirpur','Dhaka',120000,6000,126000)`,
    [orderId, storeId, number, contactId, stage],
  );
  return orderId;
}

async function tapEvent(shop: string, contactId: string, postback: string, pageId = pages.newer) {
  const {
    rows: [conversation],
  } = await admin.pool.query<{ id: string; identityId: string }>(
    `select c.id, i.id as "identityId" from conversations c join contact_identities i
     on i.store_id=c.store_id and i.contact_id=c.contact_id and i.channel_connection_id=c.channel_connection_id
     where c.store_id=$1 and c.contact_id=$2 and c.channel_connection_id=$3`,
    [shop, contactId, pageId],
  );
  return persistTapEvent({
    id: randomUUID(),
    type: 'message.postback_received' as const,
    storeId: shop,
    occurredAt: noon.toISOString(),
    payload: {
      channel: 'messenger',
      contactId,
      conversationId: conversation!.id,
      postback,
      identityId: conversation!.identityId,
      tapKey: randomBytes(32).toString('hex'),
    },
  });
}

async function persistTapEvent<
  T extends {
    id: string;
    storeId: string;
    type: string;
    occurredAt: string;
    payload: object;
  },
>(event: T): Promise<T> {
  const { id, storeId, type, occurredAt, payload } = event;
  await admin.pool.query(
    'insert into outbox_events (id,store_id,type,occurred_at,payload,published_at) values ($1,$2,$3,$4,$5,now())',
    [id, storeId, type, occurredAt, payload],
  );
  return event;
}

async function orderState(orderId: string) {
  const {
    rows: [order],
  } = await admin.pool.query('select stage, confirmation_method from orders where id=$1', [
    orderId,
  ]);
  return order;
}

async function runStep(runId: string) {
  await runSteps([runId]);
}

async function runSteps(runIds: string[]) {
  await app.get(WakeDueRunsJob).handle({});
  const jobs = await app.get<Queue>(getQueueToken(QUEUES.workflow)).getJobs(['waiting']);
  await Promise.all(
    runIds.map(async (runId) => {
      const job = jobs.find((candidate) => candidate.data.automationRunId === runId)!;
      await job.remove();
      await runWithJobContext(() => app.get(ContinueAutomationRunJob).handle(job.data));
    }),
  );
}

async function outcome(runId: string) {
  const run = await admin.pool.query(
    'select status, current_step_key from automation_runs where id=$1',
    [runId],
  );
  const steps = await admin.pool.query(
    "select outcome, channel, skip_reason, provider_message_id from automation_run_steps where run_id=$1 and kind='send'",
    [runId],
  );
  return { run: run.rows[0] as { status: string; current_step_key: string }, steps: steps.rows };
}

function enableSmsFixture() {
  const includes = releaseOneMessagingChannels.includes.bind(releaseOneMessagingChannels);
  vi.spyOn(releaseOneMessagingChannels, 'includes').mockImplementation(
    (channel) => channel === 'sms' || includes(channel),
  );
}

describe('Workflow Messenger send steps (Postgres and Valkey)', () => {
  beforeAll(async () => {
    vi.stubEnv('META_CHANNEL_DRIVER', 'fake');
    vi.stubEnv('META_OAUTH_REDIRECT_URI', 'http://localhost:3000/integrations/meta');
    vi.stubEnv('CODE_HASH_KEY', Buffer.alloc(32, 5).toString('base64'));
    resetEnvForTests();
    await admin.pool.query("insert into stores(id,name,website_url) values($1,'রিনার দোকান',$2)", [
      storeId,
      storefrontUrl,
    ]);
    await admin.pool.query("insert into users(id,name,email) values($1,'রিনা',$2)", [
      ownerId,
      `${ownerId}@example.test`,
    ]);
    await admin.pool.query(
      "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,'owner','active')",
      [storeId, ownerId],
    );
    await admin.pool.query(
      "insert into wallet_ledger(id,store_id,wallet,revision,kind,quantity_delta,balance_quantity_after,idempotency_key,actor_type) values(gen_random_uuid(),$1,'sms_credits',1,'top_up',1000,1000,$2,'system')",
      [storeId, `seed-${storeId}`],
    );
    app = await NestFactory.createApplicationContext(TestModule, { logger: false });
    await connect(pages.older);
    await connect(pages.newer);
    await connect(pages.instagram, storeId, 'instagram');
  });

  beforeEach(() => {
    vi.spyOn(Clock.prototype, 'now').mockReturnValue(noon);
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    try {
      await app?.close();
      await admin.pool.query('delete from automation_runs where store_id=$1', [storeId]);
      await admin.pool.query('delete from notifications where store_id=$1', [storeId]);
      await admin.pool.query('delete from memberships where store_id=$1', [storeId]);
      await admin.pool.query('delete from users where id=$1', [ownerId]);
      await admin.pool.query('delete from order_confirmations where store_id=$1', [storeId]);
      await admin.pool.query('delete from orders where store_id=$1', [storeId]);
      await admin.pool.query('delete from restock_requests where store_id in ($1,$2)', [
        storeId,
        otherStoreId,
      ]);
      await admin.pool.query('delete from product_variants where store_id in ($1,$2)', [
        storeId,
        otherStoreId,
      ]);
      await admin.pool.query('delete from products where store_id in ($1,$2)', [
        storeId,
        otherStoreId,
      ]);
      await admin.pool.query('delete from product_categories where store_id=$1', [storeId]);
      await admin.pool.query('delete from audit_log where store_id=$1', [storeId]);
      await admin.pool.query('delete from messages where store_id=$1', [storeId]);
      await admin.pool.query('delete from conversations where store_id=$1', [storeId]);
      await admin.pool.query('delete from contact_identities where store_id=$1', [storeId]);
      await admin.pool.query('update automations set published_version_id=null where store_id=$1', [
        storeId,
      ]);
      await admin.pool.query('delete from automation_versions where store_id=$1', [storeId]);
      await admin.pool.query('delete from automations where store_id=$1', [storeId]);
      await admin.pool.query('delete from wallet_ledger where store_id=$1', [storeId]);
      await admin.pool.query('delete from outbox_events where store_id in ($1,$2)', [
        storeId,
        otherStoreId,
      ]);
      await admin.pool.query('delete from tracked_links where store_id=$1', [storeId]);
      await admin.pool.query('delete from channel_connections where store_id=$1', [storeId]);
      await admin.pool.query('delete from contacts where store_id=$1', [storeId]);
      await admin.pool.query('delete from stores where id=$1', [storeId]);
      await admin.pool.query('delete from conversations where store_id=$1', [otherStoreId]);
      await admin.pool.query('delete from contact_identities where store_id=$1', [otherStoreId]);
      await admin.pool.query('delete from channel_connections where store_id=$1', [otherStoreId]);
      await admin.pool.query('delete from consents where store_id=$1', [otherStoreId]);
      await admin.pool.query('delete from contacts where store_id=$1', [otherStoreId]);
      await admin.pool.query('delete from stores where id=$1', [otherStoreId]);
    } finally {
      vi.unstubAllEnvs();
      resetEnvForTests();
      await admin.pool.end();
    }
  });

  it.each([false, true])(
    'sends Abandoned over Welcome over other due workflows regardless of job order (%s)',
    async (winnerFirst) => {
      const contactId = await shopper([
        { pageId: pages.newer, psid: 'priority', hoursAgo: 1 },
        { pageId: pages.instagram, psid: 'priority', hoursAgo: 1, channel: 'instagram' },
      ]);
      const provider = vi
        .spyOn(FakeMetaChannelDriver.prototype, 'send')
        .mockImplementation(async () => ({ externalMessageId: randomUUID() }));
      const step = sendStep(['messenger']);
      const other = await dueRun({ ...step, ifNotReachable: 'exit' }, contactId);
      const welcome = await dueRun(sendStep(['instagram']), contactId, undefined, {
        templateKey: 'welcome_new_subscriber',
      });
      const abandoned = await dueRun(step, contactId, undefined, { templateKey: 'chat_follow_up' });

      for (const id of winnerFirst ? [abandoned, welcome, other] : [other, welcome, abandoned]) {
        await runStep(id);
      }

      expect(provider).toHaveBeenCalledOnce();
      expect((await outcome(abandoned)).steps).toMatchObject([{ outcome: 'sent' }]);
      for (const id of [other, welcome]) {
        expect(await outcome(id)).toMatchObject({
          run: { current_step_key: 'end' },
          steps: [{ outcome: 'lower_priority' }],
        });
      }
    },
  );

  it.each([false, true])(
    'uses entry time before run ID and breaks exact entry ties by run ID (%s)',
    async (sameEntry) => {
      const contactId = await shopper([{ pageId: pages.newer, psid: 'priority-tie', hoursAgo: 1 }]);
      const provider = vi
        .spyOn(FakeMetaChannelDriver.prototype, 'send')
        .mockImplementation(async () => ({ externalMessageId: randomUUID() }));
      const step = sendStep(['messenger']);
      const entry = new Date(Date.now() - 5 * 60_000);
      const smaller = await dueRun(step, contactId, undefined, {
        runId: `00000000-${randomUUID().slice(9)}`,
        enteredAt: entry,
      });
      const larger = await dueRun(step, contactId, undefined, {
        runId: `ffffffff-${randomUUID().slice(9)}`,
        enteredAt: new Date(entry.getTime() - (sameEntry ? 0 : 1000)),
      });
      const [winner, loser] = sameEntry ? [smaller, larger] : [larger, smaller];

      await runSteps([loser, winner]);

      expect(provider).toHaveBeenCalledOnce();
      expect((await outcome(winner)).steps).toMatchObject([{ outcome: 'sent' }]);
      expect((await outcome(loser)).steps).toMatchObject([{ outcome: 'lower_priority' }]);
    },
  );

  it('ignores waits, future sends, pending reviews and an unreachable higher-priority send', async () => {
    const contactId = await shopper([
      { pageId: pages.newer, psid: 'priority-eligible', hoursAgo: 1 },
    ]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockImplementation(async () => ({ externalMessageId: randomUUID() }));
    const step = sendStep(['messenger']);
    const template = { templateKey: 'chat_follow_up' } as const;
    const higher = await dueRun(sendStep(['instagram']), contactId, undefined, template);
    await dueRun({ ...step, reviewBeforeSending: true }, contactId, undefined, template);
    const future = await dueRun(step, contactId, undefined, template);
    await admin.pool.query(
      "update automation_runs set wake_at=now()+interval '1 hour' where id=$1",
      [future],
    );
    await dueRun(
      automationTemplates.chat_follow_up.graph.steps[
        automationTemplates.chat_follow_up.graph.firstStepKey
      ]!,
      contactId,
      undefined,
      template,
    );
    const current = await dueRun(step, contactId);

    await runStep(current);

    expect(provider).toHaveBeenCalledOnce();
    expect((await outcome(current)).steps).toMatchObject([{ outcome: 'sent' }]);
    expect((await outcome(higher)).steps).toEqual([]);
  });

  it('sends two transactional order updates while marketing competes and the marketing cap is full', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'priority-order', hoursAgo: 1 }]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockImplementation(async () => ({ externalMessageId: randomUUID() }));
    const marketing = sendStep(['messenger']);
    const prior = await dueRun(marketing, contactId);
    await runStep(prior);
    await dueRun(marketing, contactId, undefined, { templateKey: 'chat_follow_up' });
    const transactional = automationTemplates.shipped_order.graph.steps.shipped!;
    const orderA = await seedOrder(contactId, 9001, 'with_courier');
    const orderB = await seedOrder(contactId, 9002, 'with_courier');
    const first = await dueRun(transactional, contactId, orderA, { templateKey: 'shipped_order' });
    const second = await dueRun(transactional, contactId, orderB, { templateKey: 'shipped_order' });

    await runSteps([first, second]);

    expect(provider).toHaveBeenCalledTimes(3);
    expect((await outcome(first)).steps).toMatchObject([{ outcome: 'sent' }]);
    expect((await outcome(second)).steps).toMatchObject([{ outcome: 'sent' }]);
  });

  it('sends the next transactional update after priority skips marketing set to exit when unreachable', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'priority-mixed', hoursAgo: 1 }]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockImplementation(async () => ({ externalMessageId: randomUUID() }));
    const marketing = sendStep(['messenger']);
    const orderId = await seedOrder(contactId, 9003, 'with_courier');
    const mixed = await dueRun(
      { ...marketing, ifNotReachable: 'exit', next: 'shipped' },
      contactId,
      orderId,
      { templateKey: 'shipped_order' },
    );
    const higher = await dueRun(marketing, contactId, undefined, { templateKey: 'chat_follow_up' });

    const workflows = app.get(AutomationsService);
    const date = noon.toISOString().slice(0, 10);
    const range = { from: date, through: date, timeZone: 'UTC' };
    const before =
      (await workflows.messageTotals(storeId, range)).find((row) => row.channel === 'messenger')
        ?.sent ?? 0;

    await runStep(higher);
    await runStep(mixed);

    expect(provider).toHaveBeenCalledOnce();
    expect(await outcome(mixed)).toMatchObject({
      run: { status: 'running', current_step_key: 'shipped' },
      steps: [{ outcome: 'lower_priority', skip_reason: null }],
    });

    // The first job queues the next step. This runs that job under its renewed claim.
    await runStep(mixed);

    expect(provider).toHaveBeenCalledTimes(2);
    expect(provider.mock.lastCall?.[1].text).toContain('#9003');
    expect(await outcome(mixed)).toMatchObject({
      run: { status: 'running', current_step_key: 'end' },
      steps: expect.arrayContaining([
        expect.objectContaining({ outcome: 'lower_priority', skip_reason: null }),
        expect.objectContaining({ outcome: 'sent', skip_reason: null }),
      ]),
    });
    const {
      rows: [{ automation_id: automationId }],
    } = await admin.pool.query<{ automation_id: string }>(
      'select automation_id from automation_runs where store_id=$1 and id=$2',
      [storeId, mixed],
    );
    expect(await workflows.stepStats(storeId, automationId)).toMatchObject({
      steps: {
        first: { reached: 1, skipped: 1, sent: 0, delivered: 0, read: 0, tapped: 0, orders: 0 },
        shipped: { reached: 1, skipped: 0, sent: 1 },
      },
    });
    expect(await workflows.messageTotals(storeId, range)).toContainEqual(
      expect.objectContaining({ channel: 'messenger', sent: before + 1 }),
    );
  });

  it('uses Welcome ahead of other due sends and keeps both candidate reads in the shop and contact', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'priority-scope', hoursAgo: 1 }]);
    const otherContact = await shopper([
      { pageId: pages.newer, psid: 'priority-other', hoursAgo: 1 },
    ]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockImplementation(async () => ({ externalMessageId: randomUUID() }));
    const step = sendStep(['messenger']);
    const other = await dueRun(step, contactId);
    const welcome = await dueRun(step, contactId, undefined, {
      templateKey: 'welcome_new_subscriber',
    });
    await dueRun(step, otherContact, undefined, { templateKey: 'chat_follow_up' });
    const repository = app.get(AutomationPriorityRepository);

    expect(await repository.dueMarketingSteps(storeId, contactId, other, new Date())).toMatchObject(
      [{ runId: welcome }],
    );
    expect(await repository.dueMarketingSteps(otherStoreId, contactId, other, new Date())).toEqual(
      [],
    );
    expect(await repository.dueMarketingSteps(storeId, otherContact, other, new Date())).toEqual(
      [],
    );

    await runStep(other);
    await runStep(welcome);

    const range = new Date(0);
    expect(
      await repository.committedMarketingSteps(storeId, contactId, other, range),
    ).toMatchObject([{ templateKey: 'welcome_new_subscriber' }]);
    expect(await repository.committedMarketingSteps(otherStoreId, contactId, other, range)).toEqual(
      [],
    );
    expect(await repository.committedMarketingSteps(storeId, otherContact, other, range)).toEqual(
      [],
    );
    expect(provider).toHaveBeenCalledOnce();
    expect((await outcome(other)).steps).toMatchObject([{ outcome: 'lower_priority' }]);
    expect((await outcome(welcome)).steps).toMatchObject([{ outcome: 'sent' }]);
  });

  it('honors a cross-channel reservation while the winning provider call is still in flight', async () => {
    const contactId = await shopper([
      { pageId: pages.newer, psid: 'priority-in-flight', hoursAgo: 1 },
      { pageId: pages.instagram, psid: 'priority-in-flight', hoursAgo: 1, channel: 'instagram' },
    ]);
    const lower = await dueRun(sendStep(['instagram']), contactId);
    const higher = await dueRun(sendStep(['messenger']), contactId, undefined, {
      templateKey: 'chat_follow_up',
    });
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<{ externalMessageId: string }>();
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockImplementation(async () => {
        started.resolve();
        return release.promise;
      });
    const winner = runStep(higher);
    try {
      await Promise.race([started.promise, winner]);
      expect((await outcome(higher)).steps).toMatchObject([{ outcome: 'sending' }]);
      await runStep(lower);
      expect((await outcome(lower)).steps).toMatchObject([{ outcome: 'lower_priority' }]);
      expect(provider).toHaveBeenCalledOnce();
    } finally {
      release.resolve({ externalMessageId: randomUUID() });
      await winner;
    }
    expect((await outcome(higher)).steps).toMatchObject([{ outcome: 'sent' }]);
  });

  it.each(['literal', 'field'])('tracks workflow links from %s', async (source) => {
    const contactId = await shopper([{ pageId: pages.newer, psid: `link-${source}`, hoursAgo: 2 }]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: `tracked-workflow-send-${source}` });
    const step = sendStep(['messenger']);
    if (step.kind !== 'send') throw new Error('Expected a send step');
    const linkText = source === 'field' ? '{link}' : storefrontUrl;
    const runId = await dueRun(
      {
        ...step,
        message: { text: `দেখুন: ${linkText}`, trackLinks: true, buttons: [] },
      },
      contactId,
    );

    await runStep(runId);

    const {
      rows: [link],
    } = await admin.pool.query<{ id: string; code: string; source_id: string }>(
      `select l.id, l.code, l.source_id
       from tracked_links l
       join automation_run_steps s on s.store_id=l.store_id and s.id=l.source_id
       where s.run_id=$1 and l.contact_id=$2 and l.source_type='automation'`,
      [runId, contactId],
    );
    expect(link).toBeDefined();
    expect(provider.mock.lastCall?.[1].text).toContain(
      app.get(LinksService).redirectUrl(link!.code),
    );
    const visitor = { ip: '198.51.100.31', userAgent: 'workflow-integration-fixture' };
    await expect(app.get(LinksService).redirect(link!.code, visitor)).resolves.toBe(storefrontUrl);
    await expect(app.get(LinksService).redirect(link!.code, visitor)).resolves.toBe(storefrontUrl);
    const { rows } = await admin.pool.query(
      `select payload from outbox_events where store_id=$1 and type='message.tapped'
       and payload->>'trackedLinkId'=$2`,
      [storeId, link!.id],
    );
    expect(rows).toEqual([
      {
        payload: {
          trackedLinkId: link!.id,
          contactId,
          sourceType: 'automation',
          sourceId: link!.source_id,
        },
      },
    ]);
  });

  it.each([true, false])(
    'sends the cross-sell link only with marketing consent (%s)',
    async (consent) => {
      expect(automationTemplates).toHaveProperty('cross_sell_after_delivery');
      const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockResolvedValue({
        externalMessageId: `cross-sell-${consent}`,
      });
      const contactId = await shopper(
        [{ pageId: pages.newer, psid: 'cross-sell', hoursAgo: 2 }],
        storeId,
        consent,
      );
      const recipe = automationTemplates.cross_sell_after_delivery.graph;
      const runId = await dueRun(recipe.steps.recommend!, contactId);
      await runStep(runId);
      const result = await outcome(runId);
      if (!consent) {
        expect(provider).not.toHaveBeenCalled();
        expect(result.steps).toEqual([expect.objectContaining({ outcome: 'skipped' })]);
        return;
      }
      expect(result.steps).toEqual([
        expect.objectContaining({ outcome: 'sent', channel: 'messenger' }),
      ]);
      const {
        rows: [link],
      } = await admin.pool.query<{ code: string; target_url: string }>(
        `select l.code, l.target_url from tracked_links l
       join automation_run_steps s on s.store_id=l.store_id and s.id=l.source_id
       where s.run_id=$1 and l.contact_id=$2 and l.source_type='automation'`,
        [runId, contactId],
      );
      expect(link?.target_url).toBe(storefrontUrl);
      expect(provider.mock.lastCall?.[1].text).toContain(
        app.get(LinksService).redirectUrl(link!.code),
      );
    },
  );

  it.each([
    {
      key: 'confirm',
      number: 1043,
      stage: 'to_pack',
      reply: 'অর্ডার নিশ্চিত হয়েছে। দোকান শীঘ্রই পাঠানোর ব্যবস্থা করবে।',
    },
    {
      key: 'cancel',
      number: 1044,
      stage: 'cancelled',
      reply: 'অর্ডার বাতিল হয়েছে। দোকানকে জানিয়ে দেওয়া হয়েছে।',
    },
  ])(
    'answers $key in Messenger and leaves a repeated tap idempotent',
    async ({ key, number, stage, reply }) => {
      const { orderId, contactId, runId } = await confirmationRun(number);
      const provider = vi
        .spyOn(FakeMetaChannelDriver.prototype, 'send')
        .mockResolvedValue({ externalMessageId: `cod-${number}` });
      await runStep(runId);
      const sent = provider.mock.lastCall?.[1];
      expect(sent?.text).toContain(`#${number}`);
      expect(sent?.text).not.toContain('/c/');
      expect(sent?.buttons?.map(({ title }) => title)).toEqual(['Confirm order', 'Cancel order']);
      const postback = sent?.buttons?.find(({ payload }) => payload.endsWith(`:${key}`))?.payload;
      expect(postback).toMatch(new RegExp(`^workflow:[0-9a-f-]{36}:${key}$`, 'u'));
      const event = await tapEvent(storeId, contactId, postback!);
      const handler = app.get(AnswerAutomationConfirmationTap);
      await handler.handle(await persistTapEvent({ ...event, id: randomUUID() }));
      const {
        rows: [buttonFact],
      } = await admin.pool.query(
        'select reply_button_keys from automation_run_steps where store_id=$1 and run_id=$2 and id=$3',
        [storeId, runId, postback!.split(':')[1]],
      );
      expect(buttonFact.reply_button_keys).toEqual([key]);
      const result = await orderState(orderId);
      expect(result).toMatchObject({
        stage,
        confirmation_method: key === 'confirm' ? 'chat_reply' : null,
      });
      await handler.handle({ id: event.id, storeId: event.storeId, type: event.type });
      expect(await orderState(orderId)).toEqual(result);
      const { rows } = await admin.pool.query(
        "select body from messages where conversation_id=$1 and direction='out' and status='queued'",
        [event.payload.conversationId],
      );
      expect(rows).toEqual([{ body: reply }]);

      await handler.handle(await tapEvent(storeId, contactId, postback!));
      expect(await orderState(orderId)).toEqual(result);
      const replies = await admin.pool.query(
        "select body from messages where conversation_id=$1 and direction='out' and status='queued'",
        [event.payload.conversationId],
      );
      expect(replies.rows).toEqual([{ body: reply }, { body: reply }]);

      await admin.pool.query(
        "update automation_runs set wake_at=now() - interval '1 minute' where id=$1",
        [runId],
      );
      await runStep(runId);
      expect((await outcome(runId)).run).toMatchObject({ status: 'exited' });
    },
  );

  it('reports the current stage after staff confirmed, and ignores taps from another buyer or shop', async () => {
    const { orderId, contactId, runId } = await confirmationRun(1045);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'cod-staff' });
    await runStep(runId);
    const postback = provider.mock.lastCall?.[1].buttons?.[1]?.payload;
    expect(postback).toMatch(/:cancel$/u);
    const unlocked = await tapEvent(storeId, contactId, postback!);
    const otherBuyer = await shopper([{ pageId: pages.newer, psid: 'other-buyer', hoursAgo: 2 }]);
    const handler = app.get(AnswerAutomationConfirmationTap);
    await handler.handle(await tapEvent(storeId, otherBuyer, postback!));
    const otherPage = randomUUID();
    await admin.pool.query("insert into stores(id,name) values($1,'Other shop')", [otherStoreId]);
    await connect(otherPage, otherStoreId);
    const otherContact = await shopper(
      [{ pageId: otherPage, psid: 'other-shop', hoursAgo: 2 }],
      otherStoreId,
    );
    await handler.handle(await tapEvent(otherStoreId, otherContact, postback!, otherPage));
    await admin.pool.query(
      `insert into contact_identities(id,store_id,contact_id,channel_connection_id,channel,external_id)
       values(gen_random_uuid(),$1,$2::uuid,$3,'messenger',$2::uuid::text)`,
      [storeId, contactId, pages.older],
    );
    await admin.pool.query(
      `insert into conversations(id,store_id,contact_id,channel_connection_id,channel,last_inbound_at)
       values(gen_random_uuid(),$1,$2,$3,'messenger',$4)`,
      [storeId, contactId, pages.older, noon],
    );
    await handler.handle(await tapEvent(storeId, contactId, postback!, pages.older));
    expect(await orderState(orderId)).toMatchObject({ stage: 'to_confirm' });
    const {
      rows: [unmatched],
    } = await admin.pool.query(
      'select reply_button_keys from automation_run_steps where store_id=$1 and id=$2',
      [storeId, postback!.split(':')[1]],
    );
    expect(unmatched.reply_button_keys).toEqual([]);

    await app.get(OrdersService).changeStage(
      storeId,
      orderId,
      { to: 'to_pack' },
      {
        actor: { kind: 'system' },
        access: { seeFullPhone: false },
      },
    );
    await handler.handle(unlocked);
    expect(await orderState(orderId)).toMatchObject({
      stage: 'to_pack',
      confirmation_method: 'staff',
    });
    const { rows } = await admin.pool.query(
      "select body from messages where conversation_id=$1 and status='queued'",
      [unlocked.payload.conversationId],
    );
    expect(rows).toEqual([{ body: 'অর্ডার নিশ্চিত হয়েছে। দোকান শীঘ্রই পাঠানোর ব্যবস্থা করবে।' }]);

    await admin.pool.query("update orders set stage='with_courier', shipped_at=$2 where id=$1", [
      orderId,
      noon,
    ]);
    await handler.handle(unlocked);
    await handler.handle(await tapEvent(storeId, contactId, postback!));
    expect(await orderState(orderId)).toMatchObject({
      stage: 'with_courier',
      confirmation_method: 'staff',
    });
    const laterReplies = await admin.pool.query(
      "select body from messages where conversation_id=$1 and status='queued'",
      [unlocked.payload.conversationId],
    );
    expect(laterReplies.rows).toHaveLength(2);
    expect(laterReplies.rows).toContainEqual({ body: 'অর্ডারটি কুরিয়ারের কাছে দেওয়া হয়েছে।' });
  });

  it('answers on the Page where the contact wrote last, with its buttons', async () => {
    const contactId = await shopper([
      { pageId: pages.older, psid: 'psid-older', hoursAgo: 10 },
      { pageId: pages.newer, psid: 'psid-newer', hoursAgo: 2 },
    ]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'fake-mid-1' });
    const runId = await dueRun(sendStep(['messenger']), contactId);

    await runStep(runId);

    expect(provider).toHaveBeenCalledOnce();
    expect(provider.mock.calls[0]![1]).toMatchObject({
      channel: 'messenger',
      externalConversationId: expect.stringMatching(/^psid-newer-/),
      text: 'নতুন কালেকশন এসেছে',
      buttons: [{ title: 'দেখুন', payload: expect.stringMatching(/^workflow:[0-9a-f-]{36}:yes$/) }],
    });
    expect(await outcome(runId)).toEqual({
      run: expect.objectContaining({ status: 'running', current_step_key: 'end' }),
      steps: [
        {
          outcome: 'sent',
          channel: 'messenger',
          skip_reason: null,
          provider_message_id: 'fake-mid-1',
        },
      ],
    });
  });

  it.each([
    ['সুমি আক্তার', '{first_name}, নতুন কালেকশন এসেছে', 'সুমি, নতুন কালেকশন এসেছে'],
    [null, '{first_name}, নতুন কালেকশন এসেছে', 'বন্ধু, নতুন কালেকশন এসেছে'],
    [null, 'Hi {first_name}, our new collection is here', 'Hi there, our new collection is here'],
    ['https://example.test/', 'Hi {first_name}', 'Hi there'],
  ])('fills the first name in a chat message for %s', async (name, text, expected) => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'first-name', hoursAgo: 2 }]);
    await admin.pool.query('update contacts set name=$2 where id=$1', [contactId, name]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'first-name-message' });
    const step = sendStep(['messenger']);
    if (step.kind !== 'send') throw new Error('expected a send step');
    const runId = await dueRun(
      { ...step, message: { ...step.message, messengerText: text } },
      contactId,
    );

    await runStep(runId);

    expect(provider.mock.lastCall?.[1].text).toBe(expected);
  });

  it('fills the last product from the buyer’s delivered items', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'last-product', hoursAgo: 2 }]);
    const otherBuyer = await shopper([]);
    const productId = randomUUID();
    const variantId = randomUUID();
    await admin.pool.query(
      "insert into products(id,store_id,name) values($1,$2,'Catalogue name')",
      [productId, storeId],
    );
    await admin.pool.query(
      "insert into product_variants(id,store_id,product_id,title) values($1,$2,$3,'Blue')",
      [variantId, storeId, productId],
    );
    const sales = [
      [7001, contactId, 'delivered', null, 'Older purchase'],
      [7002, contactId, 'partially_delivered', 1, 'নীল জামদানি'],
      [7003, contactId, 'partially_delivered', 0, 'Undelivered item'],
      [7004, contactId, 'returned', 1, 'Returned item'],
      [7005, otherBuyer, 'delivered', 1, 'Another buyer’s item'],
    ] as const;
    for (const [number, buyer, stage, delivered, name] of sales) {
      const orderId = randomUUID();
      await admin.pool.query(
        `insert into orders(id,store_id,number,buyer_contact_id,source,created_by_type,stage,
           recipient_name,recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
           delivery_charge_poisha,cod_amount_poisha,delivered_at)
         values($1,$2,$3,$4,'manual','user',$5,'সুমি','01811000001','Mirpur','Dhaka',120000,6000,126000,
           $6::timestamptz + $3::integer * interval '1 second')`,
        [orderId, storeId, number, buyer, stage, new Date(noon.getTime() - 24 * HOUR)],
      );
      await admin.pool.query(
        `insert into order_items(id,store_id,order_id,variant_id,product_name,variant_title,quantity,
           delivered_quantity,unit_price_poisha,is_stock_tracked)
         values(gen_random_uuid(),$1,$2,$3,$4,'Blue',2,$5,60000,false)`,
        [storeId, orderId, variantId, name, delivered],
      );
    }

    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'last-product-message' });
    const step = sendStep(['messenger']);
    if (step.kind !== 'send') throw new Error('expected a send step');
    const runId = await dueRun(
      { ...step, message: { ...step.message, text: '{last_product} কেমন লাগল?' } },
      contactId,
    );
    await runStep(runId);
    expect(provider.mock.lastCall?.[1].text).toBe('নীল জামদানি কেমন লাগল?');
  });

  it('skips dispatch when the last product field has no delivered item', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'no-purchase', hoursAgo: 2 }]);
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const step = sendStep(['messenger']);
    if (step.kind !== 'send') throw new Error('expected a send step');
    const runId = await dueRun(
      { ...step, message: { ...step.message, text: '{last_product} কেমন লাগল?' } },
      contactId,
    );
    await runStep(runId);
    expect(provider).not.toHaveBeenCalled();
    expect(await outcome(runId)).toMatchObject({
      run: { status: 'failed' },
      steps: [{ outcome: 'failed' }],
    });
  });

  it('fills related product names and skips the send when eligible stock is gone', async () => {
    const buyer = await shopper([{ pageId: pages.newer, psid: 'related-customer', hoursAgo: 2 }]);
    const category = randomUUID();
    await admin.pool.query(
      "insert into product_categories(id, store_id, name) values($1,$2,'Jamdani')",
      [category, storeId],
    );
    const anchor = await relatedProduct('নীল জামদানি', category);
    const related = await relatedProduct('সবুজ জামদানি', category);
    const companion = await relatedProduct('Cotton dupatta', null);
    await deliveredBasket(9461, buyer, [anchor]);
    await deliveredBasket(9462, await shopper([]), [anchor, companion]);

    const step = sendStep(['messenger']);
    if (step.kind !== 'send') throw new Error('expected a send step');
    const offer = {
      ...step,
      message: {
        ...step.message,
        text: 'দেখুন {recommended_product} and {bought_together_product}.',
      },
    };
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'related-products' });
    await runStep(await dueRun(offer, buyer));
    expect(provider.mock.lastCall?.[1].text).toBe('দেখুন সবুজ জামদানি and Cotton dupatta.');

    await admin.pool.query(
      'update product_variants set reserved=on_hand where store_id=$1 and id=$2',
      [storeId, related],
    );
    provider.mockClear();
    const freshBuyer = await shopper([
      { pageId: pages.newer, psid: 'related-out-of-stock', hoursAgo: 2 },
    ]);
    await deliveredBasket(9463, freshBuyer, [anchor]);
    const blocked = await dueRun(offer, freshBuyer);
    await runStep(blocked);
    expect(provider).not.toHaveBeenCalled();
    expect(await outcome(blocked)).toMatchObject({ run: { status: 'failed' } });
  });

  it('fails a persisted transactional restock recommendation even if approved', async () => {
    const buyer = await shopper([
      { pageId: pages.newer, psid: 'invalid-restock-offer', hoursAgo: 2 },
    ]);
    await addWaitingRequest(await relatedProduct('নীল শাড়ি', null), buyer);
    const step = sendStep(['messenger']);
    const runId = await dueRun(
      {
        ...step,
        category: 'transactional',
        message: { ...step.message, text: '{back_in_stock_product} আবার আছে।' },
      },
      buyer,
    );
    await admin.pool.query(
      "update automation_runs set review_approved_step_key='first' where id=$1",
      [runId],
    );
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    await runStep(runId);
    expect(provider).not.toHaveBeenCalled();
    expect(await outcome(runId)).toMatchObject({ run: { status: 'failed' } });
  });

  it('fills a back-in-stock product from the recipient’s waiting list and skips an unavailable send', async () => {
    const buyer = await shopper([{ pageId: pages.newer, psid: 'waiting-for-stock', hoursAgo: 2 }]);
    const [older, current, cancelled, hidden] = await Promise.all([
      relatedProduct('পুরনো শাড়ি', null),
      relatedProduct('নীল শাড়ি', null),
      relatedProduct('বাতিল শাড়ি', null),
      relatedProduct('লুকানো শাড়ি', null),
    ]);
    await admin.pool.query(
      `insert into restock_requests(id,store_id,variant_id,contact_id,status,created_at) values
        (gen_random_uuid(),$1,$2,$6,'waiting',now() - interval '4 days'),(gen_random_uuid(),$1,$3,$6,'waiting',now() - interval '3 days'),
        (gen_random_uuid(),$1,$4,$6,'cancelled',now() - interval '2 days'),(gen_random_uuid(),$1,$5,$6,'waiting',now() - interval '1 day')`,
      [storeId, older, current, cancelled, hidden, buyer],
    );
    await admin.pool.query(
      `update products set status='hidden' where store_id=$1 and id=(select product_id from product_variants where id=$2)`,
      [storeId, hidden],
    );
    const otherBuyer = await shopper([]);
    await admin.pool.query(
      'insert into restock_requests(id,store_id,variant_id,contact_id) values(gen_random_uuid(),$1,$2,$3)',
      [storeId, await relatedProduct('অন্যের শাড়ি', null), otherBuyer],
    );
    await admin.pool.query(
      "insert into stores(id,name) values($1,'অন্য দোকান') on conflict do nothing",
      [otherStoreId],
    );
    const foreignBuyer = await shopper([], otherStoreId);
    await admin.pool.query(
      'insert into restock_requests(id,store_id,variant_id,contact_id) values(gen_random_uuid(),$1,$2,$3)',
      [otherStoreId, await relatedProduct('অন্য দোকানের শাড়ি', null, otherStoreId), foreignBuyer],
    );
    const step = sendStep(['messenger']);
    if (step.kind !== 'send') throw new Error('expected a send step');
    const offer = {
      ...step,
      message: { ...step.message, text: '{back_in_stock_product} আবার আছে।' },
    };
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'back-in-stock-product' });
    const eligible = await dueRun(offer, buyer);
    await approveRestockOffer(eligible);
    expect(provider.mock.lastCall?.[1].text).toBe('নীল শাড়ি আবার আছে।');

    provider.mockClear();
    const capped = await dueRun(offer, buyer);
    await approveRestockOffer(capped);
    expect(provider).not.toHaveBeenCalled();
    expect((await outcome(capped)).steps).toMatchObject([
      { outcome: 'skipped', skip_reason: 'frequency_cap' },
    ]);

    const noConsent = await shopper(
      [{ pageId: pages.newer, psid: 'restock-without-consent', hoursAgo: 2 }],
      storeId,
      false,
    );
    await addWaitingRequest(current, noConsent);
    const optedOut = await dueRun(offer, noConsent);
    await approveRestockOffer(optedOut);
    expect(provider).not.toHaveBeenCalled();
    expect((await outcome(optedOut)).steps).toMatchObject([
      { outcome: 'skipped', skip_reason: 'no_consent' },
    ]);

    const stockLost = await shopper([
      { pageId: pages.newer, psid: 'restock-sold-out', hoursAgo: 2 },
    ]);
    await addWaitingRequest(current, stockLost);

    await admin.pool.query(
      'update product_variants set reserved=on_hand where store_id=$1 and id in ($2,$3)',
      [storeId, older, current],
    );
    provider.mockClear();
    const unavailable = await dueRun(offer, stockLost);
    await approveRestockOffer(unavailable);
    expect(provider).not.toHaveBeenCalled();
    expect(await outcome(unavailable)).toMatchObject({ run: { status: 'failed' } });
  });

  async function addWaitingRequest(variantId: string, contactId: string) {
    await admin.pool.query(
      'insert into restock_requests(id,store_id,variant_id,contact_id) values(gen_random_uuid(),$1,$2,$3)',
      [storeId, variantId, contactId],
    );
  }

  async function approveRestockOffer(runId: string) {
    await runStep(runId);
    expect(await outcome(runId)).toMatchObject({ run: { status: 'waiting' }, steps: [] });
    const { rows } = await admin.pool.query<{ automation_id: string }>(
      'select automation_id from automation_runs where store_id=$1 and id=$2 and held_for_review_at is not null',
      [storeId, runId],
    );
    const approved = await app.get(AutomationReviewService).approve(
      storeId,
      rows[0]!.automation_id,
      { runIds: [runId] },
      {
        role: 'owner',
        areas: { automations: 'edit' },
        seeFullPhone: true,
        exportLists: true,
        refund: true,
      },
    );
    expect(approved).toEqual({ count: 1 });
    await runStep(runId);
  }

  async function relatedProduct(name: string, categoryId: string | null, shop = storeId) {
    const productId = randomUUID();
    const variantId = randomUUID();
    await admin.pool.query(
      'insert into products(id,store_id,name,category_id) values($1,$2,$3,$4)',
      [productId, shop, name, categoryId],
    );
    await admin.pool.query(
      "insert into product_variants(id,store_id,product_id,title,on_hand) values($1,$2,$3,'Default',1)",
      [variantId, shop, productId],
    );
    return variantId;
  }

  async function deliveredBasket(number: number, buyer: string, variantIds: string[]) {
    const orderId = randomUUID();
    await admin.pool.query(
      `insert into orders(id,store_id,number,buyer_contact_id,source,created_by_type,stage,
        recipient_name,recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
        delivery_charge_poisha,cod_amount_poisha,delivered_at)
        values($1,$2,$3,$4,'manual','user','delivered','সুমি','01811000001','Mirpur','Dhaka',120000,6000,126000,$5)`,
      [orderId, storeId, number, buyer, new Date(noon.getTime() - HOUR)],
    );
    for (const variantId of variantIds)
      await admin.pool.query(
        `insert into order_items(id,store_id,order_id,variant_id,product_name,variant_title,quantity,
          delivered_quantity,unit_price_poisha,is_stock_tracked)
          values(gen_random_uuid(),$1,$2,$3,'Delivered product','Default',1,1,60000,false)`,
        [storeId, orderId, variantId],
      );
  }

  it('ends a queued automation without sending when the shop is suspended', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'psid-held', hoursAgo: 2 }]);
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const runId = await dueRun(sendStep(['messenger']), contactId);
    await admin.pool.query("update stores set status='suspended' where id=$1", [storeId]);
    try {
      await runStep(runId);
      expect(await outcome(runId)).toMatchObject({ run: { status: 'failed' }, steps: [] });
      expect(provider).not.toHaveBeenCalled();
    } finally {
      await admin.pool.query("update stores set status='active' where id=$1", [storeId]);
    }
  });

  it('sends on the Instagram account where the contact wrote, as text without buttons', async () => {
    const contactId = await shopper([
      { pageId: pages.newer, psid: 'psid-fb', hoursAgo: 10 },
      { pageId: pages.instagram, psid: 'igsid-1', hoursAgo: 2, channel: 'instagram' },
    ]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'fake-ig-1' });
    const runId = await dueRun(sendStep(['instagram']), contactId);

    await runStep(runId);

    expect(provider).toHaveBeenCalledOnce();
    expect(provider.mock.calls[0]![1]).toMatchObject({
      channel: 'instagram',
      externalConversationId: expect.stringMatching(/^igsid-1-/),
      text: 'নতুন কালেকশন এসেছে',
    });
    expect((provider.mock.calls[0]![1] as { buttons?: unknown[] }).buttons ?? []).toEqual([]);
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'sent', channel: 'instagram' }),
    ]);
  });

  it('skips an Instagram step as window_closed after 24 hours, without sending', async () => {
    const contactId = await shopper([
      { pageId: pages.instagram, psid: 'igsid-late', hoursAgo: 24, channel: 'instagram' },
    ]);
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const runId = await dueRun(sendStep(['instagram']), contactId);

    await runStep(runId);

    expect(provider).not.toHaveBeenCalled();
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'skipped', skip_reason: 'window_closed' }),
    ]);
  });

  it('falls from Messenger to Instagram when the contact wrote only on Instagram', async () => {
    const contactId = await shopper([
      { pageId: pages.instagram, psid: 'igsid-2', hoursAgo: 1, channel: 'instagram' },
    ]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'fake-ig-2' });
    const runId = await dueRun(sendStep(['messenger', 'instagram', 'sms']), contactId);

    await runStep(runId);

    expect(provider).toHaveBeenCalledOnce();
    expect(provider.mock.calls[0]![1]).toMatchObject({ channel: 'instagram' });
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'sent', channel: 'instagram' }),
    ]);
  });

  it('skips as window_closed when the window is over, without sending', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'psid-late', hoursAgo: 24 }]);
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const runId = await dueRun(sendStep(['messenger']), contactId);

    await runStep(runId);

    expect(provider).not.toHaveBeenCalled();
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'skipped', skip_reason: 'window_closed' }),
    ]);
  });

  it('skips as no_address when the contact never wrote on Messenger', async () => {
    const contactId = await shopper([]);
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const runId = await dueRun(sendStep(['messenger']), contactId);

    await runStep(runId);

    expect(provider).not.toHaveBeenCalled();
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'skipped', skip_reason: 'no_address' }),
    ]);
  });

  it('falls to SMS when the contact never wrote on Messenger and the step lists SMS', async () => {
    enableSmsFixture();
    const contactId = await shopper([]);
    const messenger = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const sms = vi
      .spyOn(MailpitSmsDriver.prototype, 'send')
      .mockResolvedValue({ providerMessageId: 'fake-sms-2' });
    const runId = await dueRun(sendStep(['messenger', 'sms']), contactId);

    await runStep(runId);

    expect(messenger).not.toHaveBeenCalled();
    expect(sms).toHaveBeenCalledOnce();
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'sent', channel: 'sms' }),
    ]);
  });

  it('falls back to SMS only when the step lists it', async () => {
    enableSmsFixture();
    const contactId = await shopper([{ pageId: pages.newer, psid: 'psid-late', hoursAgo: 30 }]);
    const messenger = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const sms = vi
      .spyOn(MailpitSmsDriver.prototype, 'send')
      .mockResolvedValue({ providerMessageId: 'fake-sms-1' });
    const runId = await dueRun(sendStep(['messenger', 'sms']), contactId);

    await runStep(runId);

    expect(messenger).not.toHaveBeenCalled();
    expect(sms).toHaveBeenCalledOnce();
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'sent', channel: 'sms' }),
    ]);
  });

  it('sends a legacy COD confirmation link when SMS is available and the chat window closed', async () => {
    enableSmsFixture();
    const ask = automationTemplates.cod_order_confirmation.graph.steps.ask!;
    if (ask.kind !== 'send') throw new Error('Expected the first COD step to send');
    const { runId } = await confirmationRun(1046, 30, {
      ...ask,
      channels: ['messenger', 'sms'],
      message: {
        ...ask.message,
        text: 'অর্ডার #{order_number}: {confirm_link}',
        messengerText: ask.message.text,
      },
    });
    const messenger = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const sms = vi
      .spyOn(MailpitSmsDriver.prototype, 'send')
      .mockResolvedValue({ providerMessageId: 'fake-cod-sms' });
    await runStep(runId);
    expect(messenger).not.toHaveBeenCalled();
    expect(sms.mock.lastCall?.[0].text).toMatch(/#1046.*\/c\/[\w-]{43}/u);
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'sent', channel: 'sms' }),
    ]);
  });

  it('skips a legacy SMS-only step without sending or reserving credits', async () => {
    const contactId = await shopper([]);
    const sms = vi
      .spyOn(MailpitSmsDriver.prototype, 'send')
      .mockResolvedValue({ providerMessageId: 'unexpected-sms' });
    const runId = await dueRun(sendStep(['sms']), contactId);

    await runStep(runId);

    expect(sms).not.toHaveBeenCalled();
    expect((await outcome(runId)).steps).toEqual([
      expect.objectContaining({ outcome: 'skipped', skip_reason: 'no_address' }),
    ]);
    const ledger = await admin.pool.query(
      'select id from wallet_ledger where store_id=$1 and idempotency_key like $2',
      [storeId, `run:${runId}:%`],
    );
    expect(ledger.rows).toEqual([]);
  });

  it('keeps a COD order To confirm and notifies staff when the chat window has closed', async () => {
    const { orderId, runId } = await confirmationRun(1048, 30);
    const messenger = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const sms = vi
      .spyOn(MailpitSmsDriver.prototype, 'send')
      .mockResolvedValue({ providerMessageId: 'unexpected-sms' });

    await runStep(runId);

    expect(messenger).not.toHaveBeenCalled();
    expect(sms).not.toHaveBeenCalled();
    expect(await orderState(orderId)).toMatchObject({ stage: 'to_confirm' });
    const notice = await admin.pool.query(
      'select type, category, action_url, user_id from notifications where store_id=$1 and dedupe_key=$2',
      [storeId, `order-confirmation:${orderId}`],
    );
    expect(notice.rows).toEqual([
      {
        type: 'order_confirmation_needs_staff',
        category: 'fix_now',
        action_url: `/orders?selected=${orderId}`,
        user_id: ownerId,
      },
    ]);
  });

  it.each([
    ['buyer deletion', 1047],
    ['replay expiry', 1057],
  ] as const)('ignores a queued tap after %s', async (reason, orderNumber) => {
    const { orderId, contactId, runId } = await confirmationRun(orderNumber);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'cod-deleted-buyer' });
    await runStep(runId);
    const postback = provider.mock.lastCall?.[1].buttons?.[0]?.payload;
    const event = await tapEvent(storeId, contactId, postback!);
    if (reason === 'buyer deletion')
      await admin.pool.query('update contacts set deleted_at=now() where id=$1', [contactId]);
    else
      await admin.pool.query(
        "update outbox_events set published_at=now()-interval '8 days' where id=$1 and store_id=$2",
        [event.id, storeId],
      );
    await app.get(AnswerAutomationConfirmationTap).handle(event);
    expect(await orderState(orderId)).toMatchObject({ stage: 'to_confirm' });
  });

  it('ends the run and never sends again when Meta does not confirm', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'psid-open', hoursAgo: 1 }]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockRejectedValue(new MetaRequestError('unavailable'));
    const runId = await dueRun(sendStep(['messenger']), contactId);

    await runStep(runId);

    expect(provider).toHaveBeenCalledOnce();
    expect(await outcome(runId)).toEqual({
      run: expect.objectContaining({ status: 'failed' }),
      steps: [expect.objectContaining({ outcome: 'unconfirmed', channel: 'messenger' })],
    });
  });

  it('treats a step interrupted after it was written as unconfirmed, not sent again', async () => {
    const contactId = await shopper([{ pageId: pages.newer, psid: 'psid-open', hoursAgo: 1 }]);
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockRejectedValue(new Error('worker lost'));
    const runId = await dueRun(sendStep(['messenger']), contactId);

    await expect(runStep(runId)).rejects.toThrow('worker lost');
    await admin.pool.query(
      "update automation_runs set status='waiting', wake_at=now() - interval '1 minute' where id=$1",
      [runId],
    );
    await runStep(runId);

    expect(provider).toHaveBeenCalledOnce();
    expect(await outcome(runId)).toEqual({
      run: expect.objectContaining({ status: 'failed' }),
      steps: [expect.objectContaining({ outcome: 'unconfirmed', channel: 'messenger' })],
    });
  });
});
