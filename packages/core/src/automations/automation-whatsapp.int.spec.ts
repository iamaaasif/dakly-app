import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { type INestApplicationContext, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AutomationGraph, AutomationStep } from '@dakly/contracts/automations/graph';
import { createDatabase } from '@dakly/db/client';
import { FakeMetaChannelDriver } from '@dakly/providers/channel/meta/fake-meta-channel-driver';

import { BillingModule } from '../billing/billing.module';
import { Clock } from '../platform/clock';
import { loadEnv, resetEnvForTests } from '../platform/config/env';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { DatabaseModule } from '../platform/database/database.module';
import { runWithJobContext } from '../platform/logging/job-context';
import { QUEUES } from '../platform/queue/queues';
import { toRedisConnection } from '../platform/queue/redis-connection';
import { AutomationRunsModule } from './automation-runs.module';
import { AutomationsModule } from './automations.module';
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
      prefix: `${loadEnv().QUEUE_PREFIX}-workflow-whatsapp-${randomUUID()}`,
    }),
    BullModule.registerQueue({ name: QUEUES.workflow }),
  ],
  providers: [WakeDueRunsJob, ContinueAutomationRunJob],
})(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeId = randomUUID();
const storefrontUrl = 'https://shop.example.com/collection';
const connectionId = randomUUID();
const HOUR = 60 * 60 * 1000;
const noon = new Date(Date.UTC(2031, 5, 10, 6));
const orderTemplate = {
  id: randomUUID(),
  name: 'order_ready',
  paused: randomUUID(),
  marketing: randomUUID(),
};
let app: INestApplicationContext;
let contactCount = 0;

async function seedTemplate(id: string, name: string, category: string, status = 'approved') {
  const components = {
    headerText: null,
    hasMediaHeader: false,
    body: 'হ্যালো {{1}}, আপনার অর্ডার {{2}} প্রস্তুত।',
    bodyExamples: ['রিনা', '#1042'],
    footer: null,
    buttons: [],
  };
  await admin.pool.query(
    `insert into whatsapp_templates(id,store_id,channel_connection_id,name,language,category,components,meta_template_id,status)
     values($1,$2,$3,$4,'bn',$5,$6,$7,$8)`,
    [id, storeId, connectionId, name, category, JSON.stringify(components), `meta-${name}`, status],
  );
}

// A contact who last wrote on WhatsApp `hoursAgo` hours before the mocked now.
async function shopper(hoursAgo: number, consent: 'granted' | 'not_answered' = 'granted') {
  const contactId = randomUUID();
  const phone = `0171${String(++contactCount).padStart(7, '0')}`;
  await admin.pool.query(
    "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'সুমি আক্তার',$3,'whatsapp','customer')",
    [contactId, storeId, phone],
  );
  await admin.pool.query(
    "insert into consents(id,store_id,contact_id,channel,status,source) values(gen_random_uuid(),$1,$2,'whatsapp',$3,'checkout')",
    [storeId, contactId, consent],
  );
  await admin.pool.query(
    "insert into contact_identities(id,store_id,contact_id,channel_connection_id,channel,external_id) values(gen_random_uuid(),$1,$2,$3,'whatsapp',$4)",
    [storeId, contactId, connectionId, `88${phone}`],
  );
  await admin.pool.query(
    "insert into conversations(id,store_id,contact_id,channel_connection_id,channel,last_inbound_at) values(gen_random_uuid(),$1,$2,$3,'whatsapp',$4)",
    [storeId, contactId, connectionId, new Date(noon.getTime() - hoursAgo * HOUR)],
  );
  return contactId;
}

function whatsappStep(
  category: 'marketing' | 'transactional',
  templateId?: string,
): AutomationStep {
  return {
    kind: 'send',
    category,
    channels: ['whatsapp'],
    message: {
      text: 'আপনার অর্ডার প্রস্তুত',
      buttons: [],
      ...(templateId && { whatsappTemplate: { templateId, variables: ['রিনা', '#1042'] } }),
    },
    ifNotReachable: 'skip',
    reviewBeforeSending: false,
    next: 'end',
  };
}

async function dueRun(step: AutomationStep, contactId: string) {
  const graph: AutomationGraph = {
    trigger: { key: 'consent_given', filters: [] },
    reEntry: { rule: 'once' },
    workflowFilters: [],
    goal: null,
    exitConditions: [],
    firstStepKey: 'first',
    steps: { first: step, end: { kind: 'exit' } },
  };
  const [automationId, versionId, runId] = [randomUUID(), randomUUID(), randomUUID()];
  await admin.pool.query(
    "insert into automations(id,store_id,name,trigger_type,draft_graph,status) values($1,$2,'স্বাগতম','consent_given','{}','active')",
    [automationId, storeId],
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
    `insert into automation_runs(id,store_id,automation_id,version_id,contact_id,trigger_key,current_step_key,status,wake_at)
     values($1,$2,$3,$4,$5,$6,'first','waiting',now() - interval '1 minute')`,
    [runId, storeId, automationId, versionId, contactId, `event-${runId}`],
  );
  return runId;
}

async function runStep(runId: string) {
  await app.get(WakeDueRunsJob).handle({});
  const jobs = await app.get<Queue>(getQueueToken(QUEUES.workflow)).getJobs(['waiting']);
  const job = jobs.find((candidate) => candidate.data.automationRunId === runId)!;
  await job.remove();
  await runWithJobContext(() => app.get(ContinueAutomationRunJob).handle(job.data));
  const { rows } = await admin.pool.query(
    "select outcome, channel, skip_reason, rendered_text from automation_run_steps where run_id=$1 and kind='send'",
    [runId],
  );
  return rows as {
    outcome: string;
    channel: string;
    skip_reason: string | null;
    rendered_text: string | null;
  }[];
}

describe('Workflow WhatsApp send steps (Postgres and Valkey)', () => {
  beforeAll(async () => {
    vi.stubEnv('META_CHANNEL_DRIVER', 'fake');
    vi.stubEnv('META_OAUTH_REDIRECT_URI', 'http://localhost:3000/integrations/meta');
    vi.stubEnv('CODE_HASH_KEY', Buffer.alloc(32, 5).toString('base64'));
    resetEnvForTests();
    await admin.pool.query("insert into stores(id,name,website_url) values($1,'রিনার দোকান',$2)", [
      storeId,
      storefrontUrl,
    ]);
    app = await NestFactory.createApplicationContext(TestModule, {
      logger: false,
      abortOnError: false,
    });
    const secret = app
      .get(EnvelopeEncryption)
      .encrypt(
        { owner: 'store', storeId, purpose: 'channel-access-token' },
        Buffer.from('fake-whatsapp-business-credential'),
      );
    await admin.pool.query(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name,connected_at,access_token_ciphertext,key_version)
       values($1,$2,'whatsapp','2002001','রিনার দোকান', now() - interval '30 days',$3,$4)`,
      [connectionId, storeId, secret.ciphertext, secret.keyVersion],
    );
    await seedTemplate(orderTemplate.id, orderTemplate.name, 'utility');
    await seedTemplate(orderTemplate.paused, 'order_paused', 'utility', 'paused');
    await seedTemplate(orderTemplate.marketing, 'winback', 'marketing');
  });

  beforeEach(() => {
    vi.spyOn(Clock.prototype, 'now').mockReturnValue(noon);
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    try {
      await app?.close();
      for (const table of [
        'automation_runs',
        'messages',
        'conversations',
        'contact_identities',
        'consents',
      ])
        await admin.pool.query(`delete from ${table} where store_id=$1`, [storeId]);
      await admin.pool.query('update automations set published_version_id=null where store_id=$1', [
        storeId,
      ]);
      for (const table of [
        'automation_versions',
        'automations',
        'whatsapp_templates',
        'outbox_events',
        'channel_connections',
        'contacts',
      ])
        await admin.pool.query(`delete from ${table} where store_id=$1`, [storeId]);
      await admin.pool.query('delete from stores where id=$1', [storeId]);
    } finally {
      vi.unstubAllEnvs();
      resetEnvForTests();
      await admin.pool.end();
    }
  });

  it('sends the text on WhatsApp while the 24-hour window is open', async () => {
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockResolvedValue({ externalMessageId: 'wamid.TEXT1' });
    const runId = await dueRun(whatsappStep('transactional'), await shopper(2));

    expect(await runStep(runId)).toEqual([
      expect.objectContaining({ outcome: 'sent', channel: 'whatsapp' }),
    ]);
    expect(provider.mock.lastCall?.[1]).toMatchObject({
      channel: 'whatsapp',
      externalConversationId: expect.stringMatching(/^880171\d{7}$/),
      text: 'আপনার অর্ডার প্রস্তুত',
    });
  });

  it('skips a text step once the window has closed', async () => {
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const runId = await dueRun(whatsappStep('transactional'), await shopper(30));

    expect(await runStep(runId)).toEqual([
      expect.objectContaining({ outcome: 'skipped', skip_reason: 'window_closed' }),
    ]);
    expect(provider).not.toHaveBeenCalled();
  });

  it.each([
    ['সুমি আক্তার', 'সুমি'],
    [null, 'বন্ধু'],
  ])(
    'sends an approved template after the window has closed with name %s',
    async (name, expected) => {
      const externalMessageId = `wamid.${randomUUID()}`;
      const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockResolvedValue({
        externalMessageId,
      });
      const contactId = await shopper(30);
      await admin.pool.query('update contacts set name=$2 where id=$1', [contactId, name]);
      const step = whatsappStep('transactional', orderTemplate.id);
      if (step.kind !== 'send' || !step.message.whatsappTemplate)
        throw new Error('expected a template send step');
      step.message.whatsappTemplate.variables[0] = '{first_name}';
      const runId = await dueRun(step, contactId);

      expect(await runStep(runId)).toEqual([expect.objectContaining({ outcome: 'sent' })]);
      const { rows } = await admin.pool.query(
        'select body from messages where store_id=$1 and external_id=$2',
        [storeId, externalMessageId],
      );
      expect(rows).toEqual([{ body: `হ্যালো ${expected}, আপনার অর্ডার #1042 প্রস্তুত।` }]);
      expect(provider.mock.lastCall?.[1]).toMatchObject({
        channel: 'whatsapp',
        template: { name: 'order_ready', language: 'bn', parameters: [expected, '#1042'] },
      });
    },
  );

  it('fills the storefront link used in an approved WhatsApp template', async () => {
    const externalMessageId = `wamid.${randomUUID()}`;
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockResolvedValue({
      externalMessageId,
    });
    const step = whatsappStep('transactional', orderTemplate.id);
    if (step.kind !== 'send' || !step.message.whatsappTemplate)
      throw new Error('expected a template send step');
    step.message.whatsappTemplate.variables[1] = '{link}';
    const runId = await dueRun(step, await shopper(30));

    expect(await runStep(runId)).toEqual([expect.objectContaining({ outcome: 'sent' })]);
    expect(provider.mock.lastCall?.[1]).toMatchObject({
      channel: 'whatsapp',
      template: { name: 'order_ready', language: 'bn', parameters: ['রিনা', storefrontUrl] },
    });
  });

  it('fails the step, without sending, when Meta has paused the template', async () => {
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const runId = await dueRun(
      whatsappStep('transactional', orderTemplate.paused),
      await shopper(30),
    );

    expect(await runStep(runId)).toEqual([expect.objectContaining({ outcome: 'failed' })]);
    expect(provider).not.toHaveBeenCalled();
  });

  it('skips a marketing template for a contact who has not agreed to WhatsApp offers', async () => {
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const runId = await dueRun(
      whatsappStep('marketing', orderTemplate.marketing),
      await shopper(30, 'not_answered'),
    );

    expect(await runStep(runId)).toEqual([
      expect.objectContaining({ outcome: 'skipped', skip_reason: 'no_consent' }),
    ]);
    expect(provider).not.toHaveBeenCalled();
  });
});
