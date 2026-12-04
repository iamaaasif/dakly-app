import 'reflect-metadata';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomInt, randomUUID } from 'node:crypto';

import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { type INestApplicationContext, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import { automationTemplates } from '@dakly/contracts/automations/templates';
import {
  chatClassificationSchema,
  type ChatClassification,
} from '@dakly/contracts/chat-classification';
import { createDatabase } from '@dakly/db/client';
import { FakeLlmDriver } from '@dakly/providers/llm/fake-llm-driver';
import type { LlmResult } from '@dakly/providers/llm/llm-driver';

import { AiService } from '../ai/ai.service';
import { BillingService } from '../billing/billing.service';
import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { CommentsService } from '../comments/comments.service';
import { ConsentService } from '../consents/consent.service';
import { KillSwitchesService } from '../kill-switches/kill-switches.service';
import { ChannelDispatchService } from '../messaging/channel-dispatch.service';
import { ConversationIntentService } from '../messaging/conversation-intent.service';
import { InboxService } from '../messaging/inbox.service';
import { MessagingService } from '../messaging/messaging.service';
import { WebsiteVisitorMessagingService } from '../messaging/website-visitor-messaging.service';
import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { DatabaseModule } from '../platform/database/database.module';
import { QUEUES } from '../platform/queue/queues';
import { toRedisConnection } from '../platform/queue/redis-connection';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../platform/time';
import { PublishedPostsService } from '../social/published-posts.service';
import { AiAgentModule } from './ai-agent.module';
import { AiAgentService } from './ai-agent.service';
import { ReplyToFacebookCommentJob } from './jobs/reply-to-facebook-comment.job';
import { LaterLeadFollowUpService } from './later-lead-follow-up.service';
import { ProductCardRepliesService } from './product-card-replies.service';
import { ReplyDraftsService } from './reply-drafts.service';
import { ReplyToolsModule } from './reply-tools.module';
import { SuggestedReplyService } from './suggested-reply.service';

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [];
const userIds: string[] = [];
const planIds: string[] = [];
const fakeRespond = FakeLlmDriver.prototype.respond;

class TestModule {}
Module({
  imports: [
    DatabaseModule,
    AiAgentModule,
    ReplyToolsModule,
    BullModule.forRoot({
      connection: toRedisConnection(loadEnv().REDIS_URL),
      prefix: `agent-int-${randomUUID()}`,
    }),
  ],
})(TestModule);

let app: INestApplicationContext;
let agent: AiAgentService;
let queue: Queue;

beforeAll(async () => {
  app = await NestFactory.createApplicationContext(TestModule, { logger: false });
  agent = app.get(AiAgentService);
  queue = app.get(getQueueToken(QUEUES.aiReply));
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  try {
    await queue?.obliterate();
    await app?.close();
    await admin.pool.query('delete from automation_runs where store_id = any($1::uuid[])', [
      storeIds,
    ]);
    await admin.pool.query(
      'update automations set published_version_id = null where store_id = any($1::uuid[])',
      [storeIds],
    );
    for (const table of [
      'automation_versions',
      'automations',
      'social_comments',
      'post_targets',
      'posts',
      'orders',
      'product_variants',
      'products',
      'delivery_zones',
      'notifications',
      'outbox_events',
      'audit_log',
      'ai_runs',
      'ai_agent_settings',
      'usage_events',
      'subscriptions',
      'memberships',
      'consents',
      'messages',
      'conversations',
      'contact_identities',
      'contacts',
      'whatsapp_templates',
      'channel_connections',
    ])
      await admin.pool.query(`delete from ${table} where store_id = any($1::uuid[])`, [storeIds]);
    await admin.pool.query('delete from stores where id = any($1::uuid[])', [storeIds]);
    await admin.pool.query('delete from plans where id = any($1::uuid[])', [planIds]);
    await admin.pool.query('delete from users where id = any($1::uuid[])', [userIds]);
  } finally {
    await admin.pool.end();
  }
});

async function member(storeId: string, role: 'owner' | 'admin') {
  const userId = randomUUID();
  userIds.push(userId);
  await admin.pool.query(
    'insert into users (id, name, phone, phone_verified_at) values ($1, $2, $3, now())',
    [userId, 'Rina', `018${randomInt(10000000, 99999999)}`],
  );
  await admin.pool.query(
    "insert into memberships (id, store_id, user_id, built_in_role, status) values (gen_random_uuid(), $1, $2, $3, 'active')",
    [storeId, userId, role],
  );
  return userId;
}

it('answers a website visitor and delivers the reply without a vendor', async () => {
  const active = await shop();
  const connectionId = randomUUID();
  await admin.pool.query(
    "insert into channel_connections (id, store_id, kind, external_account_id, display_name, connected_at, is_ai_live, settings) values ($1::uuid, $2, 'website', $1::text, 'Website', now(), true, '{}')",
    [connectionId, active.storeId],
  );
  const now = new Date();
  const outcome = await app.get(WebsiteVisitorMessagingService).receive(
    active.storeId,
    {
      channelConnectionId: connectionId,
      visitorId: randomUUID(),
      clientMessageId: randomUUID(),
      text: 'Hello',
    },
    now,
  );
  expect(outcome).toBe('stored');
  const {
    rows: [message],
  } = await admin.pool.query<{ id: string; conversation_id: string }>(
    "select id, conversation_id from messages where store_id = $1 and direction = 'in'",
    [active.storeId],
  );
  scriptSequence(
    { ...classified, output: classification },
    replyText('Assalamu alaikum, ki lagbe?'),
  );
  await agent.reply(active.storeId, message!.conversation_id, message!.id);
  const { rows: queued } = await admin.pool.query<{ id: string; status: string }>(
    "select id, status from messages where store_id = $1 and direction = 'out' and author_type = 'ai'",
    [active.storeId],
  );
  expect(queued).toMatchObject([{ status: 'queued' }]);
  await app.get(ChannelDispatchService).sendQueuedMessage(active.storeId, queued[0]!.id);
  const { rows: sent } = await admin.pool.query('select status, body from messages where id = $1', [
    queued[0]!.id,
  ]);
  expect(sent).toEqual([{ status: 'sent', body: 'Assalamu alaikum, ki lagbe?' }]);
});

async function shop(allowance = 1, autoReply = true, isLive = true) {
  const storeId = randomUUID();
  const connectionId = randomUUID();
  const planId = randomUUID();
  storeIds.push(storeId);
  planIds.push(planId);
  await admin.pool.query(
    "insert into stores (id, name, extensions) values ($1, 'AI reply test', '{chats}')",
    [storeId],
  );
  await admin.pool.query(
    'insert into ai_agent_settings (store_id, is_auto_reply_on) values ($1, $2)',
    [storeId, autoReply],
  );
  await admin.pool.query(
    "insert into plans (id, code, name, monthly_price_poisha, yearly_price_poisha, limits, is_public) values ($1::uuid, $1::text, 'Reply fixture', 0, 0, $2, false)",
    [planId, { ai_credits: allowance }],
  );
  await admin.pool.query(
    "insert into subscriptions (id, store_id, plan_id, status, current_period_price_poisha, current_period_start, current_period_end) values (gen_random_uuid(), $1, $2, 'active', 0, now(), now() + interval '1 month')",
    [storeId, planId],
  );
  await admin.pool.query(
    "insert into channel_connections (id, store_id, kind, external_account_id, display_name, connected_at, is_ai_live) values ($1::uuid, $2, 'facebook_page', $1::text, 'AI reply test', now() - interval '2 days', $3)",
    [connectionId, storeId, isLive],
  );
  return { storeId, connectionId, owner: await member(storeId, 'owner') };
}

type Shop = Awaited<ReturnType<typeof shop>>;

async function receive(
  shop: Shop,
  content: string,
  sender = 'customer',
  at = new Date(),
  kind: 'facebook_page' | 'whatsapp' = 'facebook_page',
) {
  const externalMessageId = randomUUID();
  const outcome = await app.get(MessagingService).receiveInboundMessage(shop.storeId, {
    kind,
    externalAccountId: shop.connectionId,
    externalMessageId,
    externalSenderId: sender,
    content,
    attachments: [],
    sentAt: at,
    receivedAt: new Date(),
  });
  expect(outcome).toBe('stored');
  const { rows } = await admin.pool.query<{
    id: string;
    conversation_id: string;
    sender_identity_id: string;
  }>(
    'select id, conversation_id, sender_identity_id from messages where store_id = $1 and external_id = $2',
    [shop.storeId, externalMessageId],
  );
  return rows[0]!;
}

const classification: ChatClassification = {
  intent: 'greeting',
  language: 'banglish',
  sentiment: 'neutral',
  asksForPerson: false,
  laterProduct: null,
  confidence: 'high',
  handover: null,
};

function script(output: ChatClassification, duringCall?: () => Promise<void>, calls = 1) {
  const response: LlmResult = {
    kind: 'output',
    output,
    usage: { inputTokens: 5, cachedInputTokens: 0, outputTokens: 5 },
    responseId: 'fake-classification',
    model: 'gpt-6-luna',
  };
  const driver = new FakeLlmDriver(Array.from({ length: calls }, () => response));
  const inputs: string[] = [];
  vi.spyOn(FakeLlmDriver.prototype, 'respond').mockImplementation(async (request) => {
    inputs.push(request.input);
    await duringCall?.();
    return fakeRespond.call(driver, request);
  });
  return inputs;
}

async function intentEvents({ storeId }: Shop) {
  const { rows } = await admin.pool.query<{
    payload: {
      intent: string | null;
      channel: string;
      conversationId: string;
      messageIds: string[];
    };
  }>(
    // Without an order Postgres returns rows in heap order, which the outbox dispatcher changes
    // when it marks them published.
    "select payload from outbox_events where store_id = $1 and type = 'message.burst_received' order by occurred_at, id",
    [storeId],
  );
  return Promise.all(
    rows.map(async ({ payload }) => ({
      intent: payload.intent,
      channel: payload.channel,
      text: await app
        .get(ConversationIntentService)
        .burstText(storeId, payload.conversationId, payload.messageIds),
    })),
  );
}

async function intentTags({ storeId }: Shop) {
  const { rows } = await admin.pool.query<{ intent_tag: string | null }>(
    'select intent_tag from conversations where store_id = $1',
    [storeId],
  );
  return rows.map(({ intent_tag }) => intent_tag);
}

async function observe({ storeId }: Shop) {
  const { rows: conversations } = await admin.pool.query(
    'select status, responder, handover_reason from conversations where store_id = $1',
    [storeId],
  );
  const { rows: replies } = await admin.pool.query(
    "select body, author_type, recipient_identity_id from messages where store_id = $1 and direction = 'out' and kind = 'text'",
    [storeId],
  );
  const { rows: notices } = await admin.pool.query(
    'select user_id, type from notifications where store_id = $1',
    [storeId],
  );
  const { rows: runs } = await admin.pool.query(
    'select tier, purpose, prompt_version from ai_runs where store_id = $1 order by created_at, id',
    [storeId],
  );
  const { rows: usage } = await admin.pool.query(
    'select id from usage_events where store_id = $1',
    [storeId],
  );
  return { conversations, replies, notices, runs, usage };
}

it('drops a pre-recovery AI job even when there is a fresh message in its conversation', async () => {
  const active = await shop();
  const old = await receive(active, 'Old question');
  const clock = app.get(Clock);
  const reopened = new Date(clock.now().getTime() + 1);
  await admin.pool.query(
    "update stores set settings=jsonb_set(settings, '{workInvalidBefore}', to_jsonb($2::text)) where id=$1",
    [active.storeId, reopened.toISOString()],
  );
  vi.spyOn(clock, 'now').mockReturnValue(new Date(reopened.getTime() + 1));
  const fresh = await receive(active, 'New question');
  const model = vi.spyOn(FakeLlmDriver.prototype, 'respond');
  await agent.reply(active.storeId, old.conversation_id, old.id);
  expect(await queue.getJob(`ai-reply-${fresh.id}`)).toBeUndefined();
  expect(model).not.toHaveBeenCalled();
  expect(await intentEvents(active)).toEqual([]);
  await agent.schedule(active.storeId, fresh.conversation_id, fresh.id);
  expect(await queue.getJob(`ai-reply-${fresh.id}`)).toBeDefined();
});

it('replaces a delayed job for a burst and ignores a reordered event', async () => {
  const active = await shop();
  const first = await receive(active, 'Hello');
  await agent.schedule(active.storeId, first.conversation_id, first.id);
  const previous = await queue.getJob(`ai-reply-${first.id}`);
  expect(previous?.delay).toBe(3000);
  const newest = await receive(active, 'I need a person');
  await agent.schedule(active.storeId, newest.conversation_id, newest.id);
  await agent.schedule(active.storeId, first.conversation_id, first.id);
  expect(await queue.getJob(`ai-reply-${first.id}`)).toBeUndefined();
  const job = await queue.getJob(`ai-reply-${newest.id}`);
  expect(job?.data).toEqual({
    storeId: active.storeId,
    conversationId: newest.conversation_id,
    messageId: newest.id,
  });
  expect(await job?.getState()).toBe('delayed');
});

it('can refresh a burst when two messages share the same receipt time', async () => {
  const active = await shop();
  const first = await receive(active, 'Hello');
  const second = await receive(active, 'Please get a person');
  const [olderId, latestId] = [first.id, second.id].sort();
  await admin.pool.query(
    'update messages set created_at = $1 where store_id = $2 and conversation_id = $3',
    [new Date(), active.storeId, second.conversation_id],
  );
  await agent.schedule(active.storeId, second.conversation_id, olderId);
  expect((await queue.getJob(`ai-reply-${olderId}`))?.data.messageId).toBe(latestId);
});

it('classifies a burst without internal notes and sends one fixed hand-over reply to its sender', async () => {
  const active = await shop();
  const assignee = await member(active.storeId, 'admin');
  const first = await receive(active, 'bhai, order ta');
  await app.get(InboxService).update(active.storeId, first.conversation_id, active.owner, {
    assigneeUserId: assignee,
  });
  await app
    .get(InboxService)
    .addNote(
      active.storeId,
      first.conversation_id,
      { kind: 'user', userId: active.owner },
      { body: 'Internal note must stay private' },
    );
  const message = await receive(active, 'ekjon manush er sathe kotha bolbo');
  const inputs = script({ ...classification, asksForPerson: true });
  await agent.reply(active.storeId, message.conversation_id, message.id);
  await agent.reply(active.storeId, message.conversation_id, message.id);

  expect(inputs.map((input) => JSON.parse(input))).toEqual([
    {
      earlier_messages: [],
      customer_messages: ['bhai, order ta', 'ekjon manush er sathe kotha bolbo'],
    },
  ]);
  const { rows: events } = await admin.pool.query(
    "select payload from outbox_events where store_id = $1 and type = 'conversation.handed_over'",
    [active.storeId],
  );
  expect(events).toEqual([
    { payload: { conversationId: message.conversation_id, reason: 'asked_for_person' } },
  ]);
  expect(await observe(active)).toEqual({
    conversations: [
      { status: 'needs_you', responder: 'human', handover_reason: 'asked_for_person' },
    ],
    replies: [
      {
        body: 'নোট করে রাখলাম। আমাদের টিম থেকে একটু পরই আপনার সাথে কথা বলবে।',
        author_type: 'system',
        recipient_identity_id: message.sender_identity_id,
      },
    ],
    notices: [{ user_id: assignee, type: 'conversation.handed_over' }],
    runs: [{ tier: 'fast', purpose: 'classify', prompt_version: 'classify-chat.v5' }],
    usage: [],
  });
  expect(await intentTags(active)).toEqual(['greeting']);
  // The second run finds the chat with a person and announces the same burst without an intent;
  // automations keep the first entry for a burst.
  const announced = {
    channel: 'messenger',
    text: 'bhai, order ta\nekjon manush er sathe kotha bolbo',
  };
  expect(await intentEvents(active)).toEqual([
    { ...announced, intent: 'greeting' },
    { ...announced, intent: null },
  ]);
});

it('hands over an exhausted allowance without calling the model or spending a unit', async () => {
  const active = await shop(0);
  const message = await receive(active, 'Hello');
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect(await observe(active)).toMatchObject({
    conversations: [{ status: 'needs_you', responder: 'human', handover_reason: 'allowance_used' }],
    notices: [{ user_id: active.owner, type: 'conversation.handed_over' }],
    runs: [],
    usage: [],
  });
  expect(await intentTags(active)).toEqual([null]);
});

it.each([
  ['Bangla', 'পাঞ্জাবির দাম কত?'],
  ['Banglish', 'panjabir dam koto? delivery kobe pabo'],
  ['mixed', 'আমার size L, panjabi ta ache ki?'],
])(
  'hands over and alerts the team once the reply job gives up on a %s message',
  async (_, text) => {
    const active = await shop();
    const message = await receive(active, text);
    await agent.handOverAfterFailure(active.storeId, message.conversation_id, message.id);
    await agent.handOverAfterFailure(active.storeId, message.conversation_id, message.id);
    const seen = await observe(active);
    expect(seen).toMatchObject({
      conversations: [
        { status: 'needs_you', responder: 'human', handover_reason: 'ai_unavailable' },
      ],
      notices: [{ user_id: active.owner, type: 'conversation.handed_over' }],
      runs: [],
      usage: [],
    });
    expect(seen.replies).toHaveLength(1);
    expect(seen.replies[0]).toMatchObject({ author_type: 'system' });
    expect(seen.replies[0].body).not.toMatch(/[৳\d]/);
    const { rows } = await admin.pool.query<{ handover_summary: string }>(
      'select handover_summary from conversations where store_id = $1',
      [active.storeId],
    );
    expect(rows[0]!.handover_summary).toContain(`(the AI could not reply) | Issue: ${text}`);
  },
);

it('leaves the chat alone when the customer wrote again or a person took over after a failed job', async () => {
  const active = await shop();
  const first = await receive(active, 'price koto?');
  const second = await receive(active, 'ar size ache?');
  await agent.handOverAfterFailure(active.storeId, first.conversation_id, first.id);
  expect(await observe(active)).toMatchObject({
    conversations: [{ responder: 'ai', handover_reason: null }],
    replies: [],
    notices: [],
  });
  await admin.pool.query("update conversations set responder = 'human' where store_id = $1", [
    active.storeId,
  ]);
  await agent.handOverAfterFailure(active.storeId, second.conversation_id, second.id);
  expect((await observe(active)).replies).toEqual([]);
});

it('hands a chat to people without calling the model while staff pause AI replies', async () => {
  const active = await shop();
  const staffId = randomUUID();
  await admin.pool.query(
    'insert into staff_users(id,name,email,role,access_subject,enrolled_at) values($1::uuid,$2,$3,$4,$1::uuid::text,now())',
    [staffId, 'Karim', `${staffId}@example.test`, 'ops'],
  );
  await admin.pool.query(
    "insert into kill_switches(id,feature,reason,paused_by_staff_id) values(gen_random_uuid(),'ai_replies','Model answering wrong prices',$1)",
    [staffId],
  );
  // The switch is cached for 30 seconds; move the clock past it so this read sees the new row.
  const realNow = Clock.prototype.now;
  vi.spyOn(Clock.prototype, 'now').mockImplementation(function (this: Clock) {
    return new Date(realNow.call(this).getTime() + 60_000);
  });
  try {
    const message = await receive(active, 'Hello');
    await agent.reply(active.storeId, message.conversation_id, message.id);
    expect(await observe(active)).toMatchObject({
      conversations: [{ status: 'needs_you', responder: 'human', handover_reason: 'ai_paused' }],
      runs: [],
      usage: [],
    });
  } finally {
    await admin.pool.query('delete from kill_switches where paused_by_staff_id = $1', [staffId]);
    await admin.pool.query('delete from staff_users where id = $1', [staffId]);
    // Load the empty table into the cache now, so later tests do not see the cached pause.
    vi.mocked(Clock.prototype.now).mockImplementation(function (this: Clock) {
      return new Date(realNow.call(this).getTime() + 120_000);
    });
    await app.get(KillSwitchesService).isPaused('ai_replies', active.storeId);
  }
});

it('keeps human control when a person takes over during classification', async () => {
  const active = await shop();
  const message = await receive(active, 'Please get a person');
  script({ ...classification, asksForPerson: true }, async () => {
    await app
      .get(InboxService)
      .setResponder(
        active.storeId,
        message.conversation_id,
        { kind: 'user', userId: active.owner },
        { responder: 'human' },
      );
  });
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect(await observe(active)).toMatchObject({
    conversations: [{ status: 'open', responder: 'human', handover_reason: null }],
    replies: [],
    notices: [],
    usage: [],
  });
});

it('drops a holding reply when another message arrives during classification with an older provider timestamp', async () => {
  const active = await shop();
  const original = await receive(active, 'Please get a person');
  script({ ...classification, asksForPerson: true }, async () => {
    await receive(active, 'I found the answer', 'customer', new Date(Date.now() - MINUTE_MS));
  });
  await agent.reply(active.storeId, original.conversation_id, original.id);
  expect(await observe(active)).toMatchObject({
    conversations: [{ responder: 'ai', handover_reason: null }],
    replies: [],
    notices: [],
    usage: [],
  });
});

it('stops before classifying when AI is off, the window closes, consent is withdrawn, or the job is cross-store', async () => {
  const off = await shop(1, false);
  const active = await shop();
  const expired = await shop();
  const offMessage = await receive(off, 'Hello');
  const stop = await receive(active, 'STOP');
  const old = await receive(expired, 'Hello', 'customer', new Date(Date.now() - DAY_MS));
  await agent.reply(off.storeId, offMessage.conversation_id, offMessage.id);
  await agent.reply(active.storeId, stop.conversation_id, stop.id);
  await agent.reply(expired.storeId, old.conversation_id, old.id);
  await agent.reply(expired.storeId, stop.conversation_id, stop.id);
  for (const store of [off, expired]) {
    expect(await observe(store)).toMatchObject({ replies: [], notices: [], runs: [], usage: [] });
  }
  // The only answer to STOP is the system's confirmation, never an AI reply.
  expect(await observe(active)).toMatchObject({
    replies: [{ author_type: 'system', recipient_identity_id: stop.sender_identity_id }],
    notices: [],
    runs: [],
    usage: [],
  });
});

it('restarts a WhatsApp chat with the shop template when the reply job runs a day late, once', async () => {
  const late = await shop();
  {
    const { storeId, connectionId } = late;
    await admin.pool.query("update channel_connections set kind = 'whatsapp' where id = $1", [
      connectionId,
    ]);
    await admin.pool.query(
      `insert into whatsapp_templates (id, store_id, channel_connection_id, name, language, category,
         components, meta_template_id, status)
       values (gen_random_uuid(), $1, $2, 'reply_ready', 'bn', 'utility', $3::jsonb, 'meta-1', 'approved')`,
      [
        storeId,
        connectionId,
        JSON.stringify({
          headerText: null,
          hasMediaHeader: false,
          body: 'আপনার মেসেজের উত্তর দিতে আমরা প্রস্তুত।',
          bodyExamples: [],
          footer: null,
          buttons: [],
        }),
      ],
    );
  }
  const hour = 60 * 60 * 1000;
  const old = await receive(
    late,
    'দাম কত?',
    'customer',
    new Date(Date.now() - 30 * hour),
    'whatsapp',
  );
  await agent.reply(late.storeId, old.conversation_id, old.id);
  await agent.reply(late.storeId, old.conversation_id, old.id);
  const sent = await admin.pool.query(
    "select body, author_type, template from messages where store_id = $1 and direction = 'out'",
    [late.storeId],
  );
  expect(sent.rows).toEqual([
    {
      body: 'আপনার মেসেজের উত্তর দিতে আমরা প্রস্তুত।',
      author_type: 'system',
      template: expect.objectContaining({ name: 'reply_ready', language: 'bn', parameters: [] }),
    },
  ]);
  expect(await observe(late)).toMatchObject({ runs: [], usage: [] });
});

it('announces a burst with no intent when AI replies are off, once for the whole burst', async () => {
  const off = await shop(1, false);
  const first = await receive(off, 'dam koto?');
  await agent.schedule(off.storeId, first.conversation_id, first.id);
  expect((await queue.getJob(`ai-reply-${first.id}`))?.delay).toBe(3000);
  const latest = await receive(off, 'এই শার্টের দাম কত');
  await agent.schedule(off.storeId, latest.conversation_id, latest.id);
  await agent.reply(off.storeId, first.conversation_id, first.id);
  expect(await intentEvents(off)).toEqual([]);
  await agent.reply(off.storeId, latest.conversation_id, latest.id);
  expect(await intentEvents(off)).toEqual([
    { intent: null, channel: 'messenger', text: 'dam koto?\nএই শার্টের দাম কত' },
  ]);
  expect(await intentTags(off)).toEqual([null]);
  expect(await observe(off)).toMatchObject({ replies: [], notices: [], runs: [], usage: [] });
});

it('answers after a routine classification', async () => {
  const active = await shop();
  const message = await receive(active, 'Hello');
  scriptSequence(
    { ...classified, output: classification },
    replyText('Assalamu alaikum, ki lagbe?'),
  );
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect(await observe(active)).toMatchObject({
    conversations: [{ responder: 'ai', handover_reason: null }],
    replies: [
      {
        body: 'Assalamu alaikum, ki lagbe?',
        author_type: 'ai',
        recipient_identity_id: message.sender_identity_id,
      },
    ],
    // The one-unit plan reaches its 80 and 100 percent usage thresholds.
    notices: [{ type: 'usage.threshold_reached' }, { type: 'usage.threshold_reached' }],
    usage: [{ id: expect.any(String) }],
    runs: [
      { tier: 'fast', purpose: 'classify' },
      // The customer's words are searched in the catalogue before the model answers.
      { tier: 'embed', purpose: 'embedding' },
      { tier: 'reply', purpose: 'chat_reply' },
    ],
  });
});

it('classifies the words of a voice note together with the message text', async () => {
  const active = await shop();
  const message = await receive(active, 'দাম কত?');
  await admin.pool.query('update messages set media_text = $2 where id = $1', [
    message.id,
    'Voice note: ei saree ta ki stock e ache?',
  ]);
  const inputs = scriptSequence(classified, replyText('Ji, ache.'));

  await agent.reply(active.storeId, message.conversation_id, message.id);

  expect(JSON.parse(inputs[0]!)).toEqual({
    earlier_messages: [],
    customer_messages: ['দাম কত?', 'Voice note: ei saree ta ki stock e ache?'],
  });
});

it('waits for a voice note that is still being read instead of answering without it', async () => {
  const active = await shop();
  const message = await receive(active, 'দাম কত?');
  await admin.pool.query('update messages set attachments = $2 where id = $1', [
    message.id,
    JSON.stringify([
      { kind: 'voice', status: 'stored', objectKey: 'k', contentType: 'audio/ogg', sizeBytes: 3 },
    ]),
  ]);
  const inputs = script(classification);

  const result = await agent.reply(active.storeId, message.conversation_id, message.id);

  expect(result).toEqual({ delayUntil: expect.any(Number) });
  expect(inputs).toEqual([]);
  expect((await observe(active)).replies).toEqual([]);
});

it('delays classification while the store has three model calls running', async () => {
  const active = await shop();
  const message = await receive(active, 'Hello');
  const finish = Promise.withResolvers<void>();
  const inputs = script(classification, () => finish.promise, 3);
  const ai = app.get(AiService);
  const running = Array.from({ length: 3 }, () =>
    ai.run(active.storeId, {
      tier: 'fast',
      purpose: 'classify',
      prompt: { version: 'test-capacity', instructions: 'Classify this test message.' },
      input: 'Hello',
      output: chatClassificationSchema,
    }),
  );
  try {
    await vi.waitFor(() => expect(inputs).toHaveLength(3));
    await expect(agent.reply(active.storeId, message.conversation_id, message.id)).resolves.toEqual(
      {
        delayUntil: expect.any(Number),
      },
    );
    expect(await observe(active)).toMatchObject({ replies: [], notices: [], runs: [] });
  } finally {
    finish.resolve();
    await Promise.all(running);
  }
});

const usage = { inputTokens: 5, cachedInputTokens: 0, outputTokens: 5 };
const toolCalls = (...calls: [string, object][]): LlmResult => ({
  kind: 'tool_calls',
  toolCalls: calls.map(([name, args], index) => ({
    id: `call-${index}`,
    name,
    argumentsJson: JSON.stringify(args),
  })),
  usage,
  responseId: 'fake-tools',
  model: 'gpt-6.1-terra',
});
const replyText = (reply: string): LlmResult => ({
  kind: 'output',
  output: { reply },
  usage,
  responseId: 'fake-reply',
  model: 'gpt-6.1-terra',
});
const classified: LlmResult = {
  kind: 'output',
  output: { ...classification, intent: 'price' },
  usage,
  responseId: 'fake-classification',
  model: 'gpt-6-luna',
};

function scriptSequence(...responses: LlmResult[]) {
  const driver = new FakeLlmDriver(responses);
  const inputs: string[] = [];
  vi.spyOn(FakeLlmDriver.prototype, 'respond').mockImplementation(async (request) => {
    inputs.push(request.input);
    return fakeRespond.call(driver, request);
  });
  return inputs;
}

async function sellingShop(allowance = 1) {
  const active = await shop(allowance);
  await admin.pool.query("update stores set phone = '01712345678' where id = $1", [active.storeId]);
  const productId = randomUUID();
  await admin.pool.query(
    "insert into products (id, store_id, name, price_poisha) values ($1, $2, 'কটন পাঞ্জাবি', 120000)",
    [productId, active.storeId],
  );
  await admin.pool.query(
    "insert into product_variants (id, store_id, product_id, title, on_hand, reserved, is_default) values (gen_random_uuid(), $1, $2, 'Default', 10, 2, true)",
    [active.storeId, productId],
  );
  await admin.pool.query(
    "insert into delivery_zones (id, store_id, name, charge_poisha, bd_area_ids, is_default) values (gen_random_uuid(), $1, 'Inside Dhaka', 6000, '{301}', false), (gen_random_uuid(), $1, 'Outside Dhaka', 12000, '{}', true)",
    [active.storeId],
  );
  return { ...active, productId };
}

async function sent({ storeId }: Shop) {
  const { rows } = await admin.pool.query(
    "select body, author_type, ai_run_id, ai_sources from messages where store_id = $1 and direction = 'out' and kind <> 'system' order by created_at, id",
    [storeId],
  );
  return rows;
}

it('answers price and delivery from tool results, saves the run and sources, and spends one unit', async ({
  annotate,
}) => {
  const active = await sellingShop();
  const message = await receive(active, 'price koto? Mirpur e delivery charge koto?');
  const inputs = scriptSequence(
    classified,
    toolCalls(
      ['search_products', { query: 'পাঞ্জাবি' }],
      ['get_delivery_charge', { area: 'Dhaka' }],
    ),
    replyText('Panjabir dam ৳1,200 (8 pcs stock e ache). Dhaka city te delivery ৳60.'),
  );
  const replyStartedAt = performance.now();
  await agent.reply(active.storeId, message.conversation_id, message.id);
  const replyMs = Math.round(performance.now() - replyStartedAt);
  const { rows: modelCalls } = await admin.pool.query<{ tier: string; latency_ms: number }>(
    "select tier, latency_ms from ai_runs where store_id = $1 and purpose in ('classify', 'chat_reply') order by created_at, id",
    [active.storeId],
  );
  expect(modelCalls).toEqual([
    { tier: 'fast', latency_ms: expect.any(Number) },
    { tier: 'reply', latency_ms: expect.any(Number) },
    { tier: 'reply', latency_ms: expect.any(Number) },
  ]);
  await annotate(JSON.stringify({ replyMs, modelCalls }), 'fake-ai-latency');

  const replies = await sent(active);
  expect(replies).toEqual([
    {
      body: 'Panjabir dam ৳1,200 (8 pcs stock e ache). Dhaka city te delivery ৳60.',
      author_type: 'ai',
      ai_run_id: expect.any(String),
      ai_sources: [{ tool: 'search_products', refs: [active.productId] }],
    },
  ]);
  expect(inputs[2]).toContain('<tool_results untrusted="true" round="1">');
  expect(inputs[1]).toContain('<conversation untrusted="true">');
  expect(await observe(active)).toMatchObject({
    conversations: [{ responder: 'ai', handover_reason: null }],
    runs: [
      { purpose: 'classify' },
      { purpose: 'embedding' },
      { purpose: 'chat_reply', prompt_version: 'chat-reply.v24' },
      { purpose: 'embedding' },
      { purpose: 'chat_reply', prompt_version: 'chat-reply.v24' },
    ],
    usage: [{ id: expect.any(String) }],
  });
});

it('replays 20 inbox conversations for the fake-driver launch smoke', async ({ annotate }) => {
  const requested = process.env.DAKLY_INBOX_SMOKE_CONCURRENCY ?? '1';
  if (!/^[1-3]$/u.test(requested))
    throw new Error('DAKLY_INBOX_SMOKE_CONCURRENCY must be 1, 2, or 3');
  const concurrency = Number(requested);
  expect(loadEnv().LLM_DRIVER).not.toBe('openai');
  const sampleSize = 20;
  const active = await sellingShop(sampleSize);
  const priceReply = 'Panjabir dam ৳1,200.';
  const question = 'Panjabir price koto?';
  const priceResponses = [
    classified,
    toolCalls(['search_products', { query: 'পাঞ্জাবি' }]),
    replyText(priceReply),
  ];
  const connections = app.get(ChannelConnectionsService);
  vi.spyOn(connections, 'showMetaTyping').mockResolvedValue();
  vi.spyOn(connections, 'prepareMetaSend').mockResolvedValue({
    storeId: active.storeId,
    connectionId: active.connectionId,
    channel: 'messenger',
    ciphertext: Buffer.alloc(0),
    keyVersion: 1,
    externalAccountId: active.connectionId,
  });
  const sentMeta = vi.spyOn(connections, 'sendMetaMessage').mockImplementation(async () => ({
    externalMessageId: randomUUID(),
  }));
  const messaging = app.get(MessagingService);
  const inbox = app.get(InboxService);
  const dispatch = app.get(ChannelDispatchService);
  const intakeMs: number[] = [];
  const replyMs: number[] = [];
  const conversations = new Set<string>();
  const modelContext = new AsyncLocalStorage<FakeLlmDriver>();
  vi.spyOn(FakeLlmDriver.prototype, 'respond').mockImplementation(async (request) => {
    const model = modelContext.getStore();
    if (!model) throw new Error('No scripted model for this inbox conversation');
    return fakeRespond.call(model, request);
  });

  async function replayConversation(index: number) {
    const event = {
      kind: 'facebook_page' as const,
      externalAccountId: active.connectionId,
      externalMessageId: randomUUID(),
      externalSenderId: `launch-fixture-${index}`,
      content: question,
      attachments: [],
      sentAt: new Date(),
      receivedAt: new Date(),
    };
    const startedAt = performance.now();
    expect(await messaging.receiveInboundMessage(active.storeId, event)).toBe('stored');
    const { rows: messages } = await admin.pool.query<{ id: string; conversation_id: string }>(
      'select id, conversation_id from messages where store_id = $1 and external_id = $2',
      [active.storeId, event.externalMessageId],
    );
    expect(messages).toHaveLength(1);
    const inbound = messages[0]!;
    conversations.add(inbound.conversation_id);
    const beforeReply = await inbox.messages(active.storeId, inbound.conversation_id, {
      limit: 10,
    });
    intakeMs.push(performance.now() - startedAt);
    expect(beforeReply.items).toMatchObject([{ id: inbound.id, body: question }]);

    const countDispatches = () =>
      sentMeta.mock.calls.filter(
        ([, message]) => message.externalConversationId === event.externalSenderId,
      ).length;
    const model = new FakeLlmDriver([...priceResponses, ...priceResponses]);
    const replyToInbound = () =>
      modelContext.run(model, () =>
        agent.reply(active.storeId, inbound.conversation_id, inbound.id),
      );
    await replyToInbound();
    const withReply = await inbox.messages(active.storeId, inbound.conversation_id, {
      limit: 10,
    });
    const reply = withReply.items.find(({ authorType }) => authorType === 'ai');
    expect(reply?.body).toBe(priceReply);
    await dispatch.sendQueuedMessage(active.storeId, reply!.id);
    const dispatchedAt = performance.now();
    expect(countDispatches()).toBe(1);
    const delivered = await inbox.messages(active.storeId, inbound.conversation_id, {
      limit: 10,
    });
    expect(delivered.items.find(({ id }) => id === reply!.id)?.status).toBe('sent');
    replyMs.push(dispatchedAt - startedAt);

    expect(await messaging.receiveInboundMessage(active.storeId, event)).toBe('duplicate');
    await replyToInbound();
    await dispatch.sendQueuedMessage(active.storeId, reply!.id);
    expect(countDispatches()).toBe(1);
    const replayed = await inbox.messages(active.storeId, inbound.conversation_id, { limit: 10 });
    expect(replayed.items).toHaveLength(2);
    expect(replayed.items.find(({ id }) => id === reply!.id)?.status).toBe('sent');
  }

  for (let first = 0; first < sampleSize; first += concurrency) {
    const batch = Array.from({ length: Math.min(concurrency, sampleSize - first) }, (_, offset) =>
      replayConversation(first + offset),
    );
    for (const result of await Promise.allSettled(batch)) {
      if (result.status === 'rejected') throw result.reason;
    }
  }

  expect(conversations.size).toBe(sampleSize);
  expect(sentMeta).toHaveBeenCalledTimes(sampleSize);
  const percentile = (timings: number[], share: number) =>
    Math.round(timings.sort((a, b) => a - b)[Math.ceil(timings.length * share) - 1]!);
  await annotate(
    JSON.stringify({
      conversations: sampleSize,
      concurrency,
      inboxP95Ms: percentile(intakeMs, 0.95),
      replyP50Ms: percentile(replyMs, 0.5),
      replyP95Ms: percentile(replyMs, 0.95),
    }),
    'launch-inbox',
  );
}, 60_000);

it('writes a reply again after a failed fact check and sends the fixed one', async () => {
  const active = await sellingShop();
  const message = await receive(active, 'price koto?');
  const inputs = scriptSequence(
    classified,
    toolCalls(['search_products', { query: 'পাঞ্জাবি' }]),
    replyText('দাম ৳999 only'),
    toolCalls(['search_products', { query: 'পাঞ্জাবি' }]),
    replyText('Panjabir dam ৳1,200.'),
  );
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect((await sent(active)).map((row) => row.body)).toEqual(['Panjabir dam ৳1,200.']);
  expect(inputs[3]).toContain('<fact_check_failed kind="amount">');
  expect(await runOutcomes(active)).toEqual([
    { outcome: 'completed', error_code: null },
    { outcome: 'failed_check', error_code: 'amount' },
    { outcome: 'completed', error_code: null },
    { outcome: 'sent', error_code: null },
  ]);
});

it('hands over instead of sending a price no tool returned, after one retry', async () => {
  const active = await sellingShop();
  const message = await receive(active, 'price koto?');
  scriptSequence(
    classified,
    toolCalls(['search_products', { query: 'পাঞ্জাবি' }]),
    replyText('দাম ৳999 only'),
    replyText('দাম ৳998 only'),
  );
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect((await sent(active)).map((row) => row.author_type)).toEqual(['system']);
  expect(await observe(active)).toMatchObject({
    conversations: [{ status: 'needs_you', responder: 'human', handover_reason: 'out_of_scope' }],
    usage: [],
  });
});

it('sends a product card before the reply', async () => {
  const active = await sellingShop();
  const message = await receive(active, 'panjabi dekhan');
  scriptSequence(
    classified,
    toolCalls([
      'send_product_card',
      { productId: active.productId, variantId: null, photoId: null, withoutPhoto: null },
    ]),
    replyText('Eta dekhun, ৳1,200.'),
  );
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect((await sent(active)).map((row) => row.body)).toEqual([
    'কটন পাঞ্জাবি\nDefault: ৳1,200',
    'Eta dekhun, ৳1,200.',
  ]);
});

it('remembers the carded product, so a later "L size ache?" reads it again', async () => {
  const active = await sellingShop();
  const first = await receive(active, 'panjabi dekhan');
  // An earlier turn, well before the next one, so the new burst holds only the follow-up.
  await admin.pool.query(
    "update messages set created_at = created_at - interval '10 minutes' where id = $1",
    [first.id],
  );
  scriptSequence(
    classified,
    toolCalls([
      'send_product_card',
      { productId: active.productId, variantId: null, photoId: null, withoutPhoto: null },
    ]),
    replyText('Eta dekhun, ৳1,200.'),
  );
  await agent.reply(active.storeId, first.conversation_id, first.id);
  vi.restoreAllMocks();
  const second = await receive(active, 'L size ache?');
  const inputs = scriptSequence(classified, replyText('Ji, ৳1,200, 8 pcs ache.'));

  await agent.reply(active.storeId, second.conversation_id, second.id);

  expect(JSON.parse(inputs[0]!)).toEqual({
    earlier_messages: [
      { from: 'customer', text: 'panjabi dekhan' },
      { from: 'shop', text: 'কটন পাঞ্জাবি\nDefault: ৳1,200' },
      { from: 'shop', text: 'Eta dekhun, ৳1,200.' },
    ],
    customer_messages: ['L size ache?'],
  });
  expect(inputs[1]).toMatch(
    new RegExp(`<products_in_this_chat>.*"productId":"${active.productId}".*"stock":8`),
  );
  expect((await sent(active)).map((row) => row.body)).toEqual([
    'কটন পাঞ্জাবি\nDefault: ৳1,200',
    'Eta dekhun, ৳1,200.',
    'Ji, ৳1,200, 8 pcs ache.',
  ]);
});

it('hands a discount ask to a person before any model call in a shop that hands over discounts', async () => {
  const active = await sellingShop();
  await admin.pool.query(
    `update ai_agent_settings set handover_rules = '{"discounts": true}' where store_id = $1`,
    [active.storeId],
  );
  const message = await receive(active, 'kurti last price koto?');
  const inputs = scriptSequence();
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect(inputs).toEqual([]);
  expect(await observe(active)).toMatchObject({
    conversations: [{ status: 'needs_you', handover_reason: 'discount' }],
  });
});

it('holds the price on a first discount ask and hands over a repeat ask in a shop that keeps its price', async () => {
  const active = await sellingShop();
  const first = await receive(active, 'panjabi te ektu ছাড় hobe? last price koto?');
  const fixedPrice = 'দুঃখিত, ছাড় নেই, পাঞ্জাবির দাম ৳1,200 ফিক্সড। কোন সাইজ লাগবে?';
  scriptSequence(
    { ...classified, output: { ...classification, intent: 'price', handover: 'discount' } },
    toolCalls(['search_products', { query: 'পাঞ্জাবি' }]),
    replyText(fixedPrice),
  );
  await agent.reply(active.storeId, first.conversation_id, first.id);
  expect((await sent(active)).map((row) => row.body)).toEqual([fixedPrice]);
  await admin.pool.query(
    "update messages set created_at = now() - interval '10 minutes' where store_id = $1",
    [active.storeId],
  );

  const second = await receive(active, 'ar ektu kom hobe na apu?');
  const inputs = scriptSequence();
  await agent.reply(active.storeId, second.conversation_id, second.id);
  expect(inputs).toEqual([]);
  expect(await observe(active)).toMatchObject({
    conversations: [{ status: 'needs_you', responder: 'human', handover_reason: 'discount' }],
  });
});

it('hands over when the model calls hand_over', async () => {
  const active = await sellingShop();
  const message = await receive(active, 'amar order ta ferot dite chai');
  scriptSequence(classified, toolCalls(['hand_over', { reason: 'refund', summary: null }]));
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect(await observe(active)).toMatchObject({
    conversations: [{ status: 'needs_you', responder: 'human', handover_reason: 'refund' }],
    usage: [],
  });
});

it('hands over when the model keeps calling tools past six rounds', async () => {
  const active = await sellingShop();
  const message = await receive(active, 'price koto?');
  scriptSequence(classified, ...Array.from({ length: 6 }, () => toolCalls(['get_my_orders', {}])));
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect(await observe(active)).toMatchObject({
    conversations: [{ status: 'needs_you', handover_reason: 'out_of_scope' }],
  });
});

it('sends nothing when staff take over while the model is working', async () => {
  const active = await sellingShop();
  const message = await receive(active, 'price koto?');
  const driver = new FakeLlmDriver([classified, replyText('Ji bolun')]);
  let calls = 0;
  vi.spyOn(FakeLlmDriver.prototype, 'respond').mockImplementation(async (request) => {
    calls += 1;
    if (calls === 2)
      await app
        .get(InboxService)
        .setResponder(
          active.storeId,
          message.conversation_id,
          { kind: 'user', userId: active.owner },
          { responder: 'human' },
        );
    return fakeRespond.call(driver, request);
  });
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect(await sent(active)).toEqual([]);
  expect(await observe(active)).toMatchObject({ usage: [] });
});

it('sends once when the job is retried and finishes a paid window after the allowance is used', async () => {
  const active = await sellingShop();
  const first = await receive(active, 'price koto?');
  scriptSequence(classified, replyText('Ji bolun'), classified, replyText('Ji bolun'));
  await agent.reply(active.storeId, first.conversation_id, first.id);
  await agent.reply(active.storeId, first.conversation_id, first.id);
  expect(await sent(active)).toHaveLength(1);

  const second = await receive(active, 'ar ekta kotha');
  scriptSequence(classified, replyText('Bolun'));
  await agent.reply(active.storeId, second.conversation_id, second.id);
  expect((await sent(active)).map((row) => row.author_type)).toEqual(['ai', 'ai']);
  expect(await observe(active)).toMatchObject({ usage: [{ id: expect.any(String) }] });
});

it('answers nobody but testers while the channel is in practice', async () => {
  const practice = await shop(1, true, false);
  const stranger = await receive(practice, 'Hello', 'stranger');
  const tester = await receive(practice, 'Hello', 'tester');
  const { rows } = await admin.pool.query<{ contact_id: string }>(
    'select contact_id from conversations where store_id = $1 and id = $2',
    [practice.storeId, tester.conversation_id],
  );
  await admin.pool.query('update ai_agent_settings set testers = $2 where store_id = $1', [
    practice.storeId,
    JSON.stringify([rows[0]!.contact_id]),
  ]);

  await agent.reply(practice.storeId, stranger.conversation_id, stranger.id);
  expect(await observe(practice)).toMatchObject({ replies: [], notices: [], runs: [], usage: [] });

  scriptSequence({ ...classified, output: classification }, replyText('Ji bolun'));
  await agent.reply(practice.storeId, tester.conversation_id, tester.id);
  expect((await observe(practice)).replies).toMatchObject([
    { body: 'Ji bolun', author_type: 'ai' },
  ]);
});

const automationReminderStep = automationTemplates.cod_order_confirmation.graph.steps.remind;

async function publishMessageAutomation({ storeId }: Shop, firstStepKind: 'send' | 'exit') {
  const automationId = randomUUID();
  const versionId = randomUUID();
  const graph = {
    trigger: { key: 'message_received', filters: [] },
    reEntry: { rule: 'every_time' },
    workflowFilters: [],
    goal: null,
    exitConditions: [],
    firstStepKey: 'first',
    steps: { first: firstStepKind === 'send' ? automationReminderStep : { kind: 'exit' } },
  };
  await admin.pool.query(
    "insert into automations (id, store_id, name, trigger_type, status, draft_graph) values ($1, $2, 'দাম', 'message_received', 'active', $3)",
    [automationId, storeId, graph],
  );
  await admin.pool.query(
    "insert into automation_versions (id, store_id, automation_id, version, graph, published_at) values ($1, $2, $3, 1, $4, now() - interval '1 day')",
    [versionId, storeId, automationId, graph],
  );
  await admin.pool.query('update automations set published_version_id = $2 where id = $1', [
    automationId,
    versionId,
  ]);
}

it('stays quiet on a burst an automation answers, and answers one it only tags', async () => {
  const answered = await sellingShop();
  await publishMessageAutomation(answered, 'send');
  const price = await receive(answered, 'এই পাঞ্জাবির দাম কত?');
  scriptSequence(classified);
  await agent.reply(answered.storeId, price.conversation_id, price.id);
  expect(await sent(answered)).toEqual([]);

  const tagged = await sellingShop();
  await publishMessageAutomation(tagged, 'exit');
  const question = await receive(tagged, 'dam koto bhai?');
  scriptSequence(classified, replyText('Ji bolun'));
  await agent.reply(tagged.storeId, question.conversation_id, question.id);
  expect((await sent(tagged)).map((row) => row.author_type)).toEqual(['ai']);
});

async function runOutcomes({ storeId }: Shop) {
  const { rows } = await admin.pool.query(
    "select outcome, error_code from ai_runs where store_id = $1 and purpose = 'chat_reply' order by created_at, id",
    [storeId],
  );
  return rows;
}

async function conversationTimer({ storeId }: Shop) {
  const { rows } = await admin.pool.query<{ responder: string; minutes: number | null }>(
    'select responder, extract(epoch from ai_resumes_at - now()) / 60 as minutes from conversations where store_id = $1',
    [storeId],
  );
  return {
    responder: rows[0]!.responder,
    minutes: rows[0]!.minutes && Math.round(rows[0]!.minutes),
  };
}

it("counts the return timer from the person's reply when the job runs late", async () => {
  const late = await shop();
  const first = await receive(late, 'Hello');
  const replyId = await staffReply(late, first.conversation_id, first.sender_identity_id);
  await admin.pool.query(
    "update messages set created_at = now() - interval '20 minutes' where id = $1",
    [replyId],
  );
  await agent.restartReturnAfterStaffReply(late.storeId, replyId);
  expect(await conversationTimer(late)).toEqual({ responder: 'human', minutes: 10 });
});

it('records the fact check failure on the AI run and marks a sent reply', async () => {
  const blocked = await sellingShop();
  const first = await receive(blocked, 'price koto?');
  scriptSequence(classified, replyText('দাম ৳999 only'), replyText('দাম ৳999 only'));
  await agent.reply(blocked.storeId, first.conversation_id, first.id);
  expect(await runOutcomes(blocked)).toEqual([
    { outcome: 'failed_check', error_code: 'amount' },
    { outcome: 'failed_check', error_code: 'amount' },
  ]);

  const open = await sellingShop();
  const second = await receive(open, 'hello');
  scriptSequence(classified, replyText('Ji bolun'));
  await agent.reply(open.storeId, second.conversation_id, second.id);
  expect(await runOutcomes(open)).toEqual([{ outcome: 'sent', error_code: null }]);
});

it('returns an unclaimed hand-over to the AI after the claim timer and keeps a claimed chat with the person', async () => {
  const unclaimed = await shop();
  const message = await receive(unclaimed, 'Please get a person');
  script({ ...classification, asksForPerson: true });
  await agent.reply(unclaimed.storeId, message.conversation_id, message.id);
  expect(await conversationTimer(unclaimed)).toEqual({ responder: 'human', minutes: 10 });
  await admin.pool.query(
    "update conversations set ai_resumes_at = now() - interval '1 minute' where store_id = $1",
    [unclaimed.storeId],
  );
  await app
    .get(InboxService)
    .returnDue(unclaimed.storeId, message.conversation_id, { kind: 'system' });
  expect(await conversationTimer(unclaimed)).toEqual({ responder: 'ai', minutes: null });

  const claimed = await shop();
  const other = await receive(claimed, 'Please get a person');
  script({ ...classification, asksForPerson: true });
  await agent.reply(claimed.storeId, other.conversation_id, other.id);
  await app
    .get(InboxService)
    .setResponder(
      claimed.storeId,
      other.conversation_id,
      { kind: 'user', userId: claimed.owner },
      { responder: 'human' },
    );
  expect(await conversationTimer(claimed)).toEqual({ responder: 'human', minutes: null });
});

it('keeps a hand-over with people when the store switched the claim timer off', async () => {
  const active = await shop();
  await admin.pool.query(
    'update ai_agent_settings set claim_timeout_minutes = null where store_id = $1',
    [active.storeId],
  );
  const message = await receive(active, 'Please get a person');
  script({ ...classification, asksForPerson: true });
  await agent.reply(active.storeId, message.conversation_id, message.id);
  expect(await conversationTimer(active)).toEqual({ responder: 'human', minutes: null });
});

async function staffReply(active: Shop, conversationId: string, senderIdentityId: string) {
  await app.get(MessagingService).queueChannelMessage(active.storeId, {
    contactId: (
      await admin.pool.query('select contact_id from conversations where id = $1', [conversationId])
    ).rows[0].contact_id,
    channel: 'messenger',
    connectionId: active.connectionId,
    identityId: senderIdentityId,
    category: 'staff_reply',
    actor: { kind: 'user', userId: active.owner },
    content: 'Ji, ami dekhchi',
    operationKey: randomUUID(),
  });
  const { rows } = await admin.pool.query(
    "select id from messages where store_id = $1 and author_type = 'user'",
    [active.storeId],
  );
  return rows.at(-1).id as string;
}

it("returns the chat to the AI 30 minutes after a person's last reply, without cutting a longer take-over short", async () => {
  const replied = await shop();
  const first = await receive(replied, 'Hello');
  await agent.restartReturnAfterStaffReply(
    replied.storeId,
    await staffReply(replied, first.conversation_id, first.sender_identity_id),
  );
  expect(await conversationTimer(replied)).toEqual({ responder: 'human', minutes: 30 });

  const longer = await shop();
  const second = await receive(longer, 'Hello');
  await app
    .get(InboxService)
    .setResponder(
      longer.storeId,
      second.conversation_id,
      { kind: 'user', userId: longer.owner },
      { responder: 'human', returnAfterMinutes: 360 },
    );
  await agent.restartReturnAfterStaffReply(
    longer.storeId,
    await staffReply(longer, second.conversation_id, second.sender_identity_id),
  );
  expect(await conversationTimer(longer)).toEqual({ responder: 'human', minutes: 360 });

  const permanent = await shop();
  const third = await receive(permanent, 'Hello');
  await app
    .get(InboxService)
    .setResponder(
      permanent.storeId,
      third.conversation_id,
      { kind: 'user', userId: permanent.owner },
      { responder: 'human' },
    );
  await agent.restartReturnAfterStaffReply(
    permanent.storeId,
    await staffReply(permanent, third.conversation_id, third.sender_identity_id),
  );
  expect(await conversationTimer(permanent)).toEqual({ responder: 'human', minutes: null });
});

async function ownerAppReply(active: Shop, conversationId: string, identityId: string) {
  const { rows } = await admin.pool.query(
    `insert into messages (id, store_id, conversation_id, direction, author_type, kind, body, status,
        source_type, send_category, recipient_identity_id, external_id)
     values (gen_random_uuid(), $1, $2, 'out', 'user', 'text', 'Ji, kalkei pabo', 'sent',
        'owner_app', 'staff_reply', $3, $4)
     returning id`,
    [active.storeId, conversationId, identityId, randomUUID()],
  );
  return rows[0].id as string;
}

it('hands the chat to people when the owner answers from the WhatsApp app, so the AI stays quiet', async () => {
  const timed = await shop();
  const first = await receive(timed, 'Hello');
  await agent.handOverAfterOwnerReply(
    timed.storeId,
    await ownerAppReply(timed, first.conversation_id, first.sender_identity_id),
  );
  expect(await conversationTimer(timed)).toEqual({ responder: 'human', minutes: 30 });

  const untimed = await shop();
  await admin.pool.query(
    'update ai_agent_settings set return_to_ai_minutes = null where store_id = $1',
    [untimed.storeId],
  );
  const second = await receive(untimed, 'Hello');
  await agent.handOverAfterOwnerReply(
    untimed.storeId,
    await ownerAppReply(untimed, second.conversation_id, second.sender_identity_id),
  );
  expect(await conversationTimer(untimed)).toEqual({ responder: 'human', minutes: null });
});

it.each(['catalogue photo', 'caption', 'conflicting post', 'conflicting hidden photo'] as const)(
  'handles a Facebook price comment using %s and respects the comment switch',
  async (match) => {
    const { storeId, connectionId } = await shop();
    const productId = randomUUID();
    const postId = randomUUID();
    const photoId = randomUUID();
    const conflicting = match === 'conflicting post' || match === 'conflicting hidden photo';
    await admin.pool.query(
      "insert into products (id, store_id, name, price_poisha, image_file_ids, status) values ($1,$2,'Blue Kurti',120000,$3,$4)",
      [productId, storeId, [photoId], match === 'conflicting hidden photo' ? 'hidden' : 'active'],
    );
    await admin.pool.query(
      "insert into product_variants (id, store_id, product_id, title, on_hand, is_default) values (gen_random_uuid(),$1,$2,'Default',3,true)",
      [storeId, productId],
    );
    if (conflicting) {
      const secondProductId = randomUUID();
      await admin.pool.query(
        "insert into products (id,store_id,name,price_poisha) values ($1,$2,'Red Saree',250000)",
        [secondProductId, storeId],
      );
      await admin.pool.query(
        "insert into product_variants (id,store_id,product_id,title,on_hand,is_default) values (gen_random_uuid(),$1,$2,'Default',3,true)",
        [storeId, secondProductId],
      );
    }
    const caption = {
      'catalogue photo': 'New arrival',
      caption: 'New arrival: Blue Kurti',
      'conflicting post': 'New arrival: Red Saree',
      'conflicting hidden photo': 'New arrival: Red Saree',
    }[match];
    await admin.pool.query(
      'insert into posts (id,store_id,caption,media_file_ids) values ($1,$2,$3,$4)',
      [postId, storeId, caption, match === 'caption' ? [] : [photoId]],
    );
    await admin.pool.query(
      "insert into post_targets (id,store_id,post_id,channel_connection_id,external_post_id,status,published_at) values (gen_random_uuid(),$1,$2,$3,$4,'published',now())",
      [storeId, postId, connectionId, postId],
    );
    const social = app.get(PublishedPostsService);
    await expect(
      social.content(randomUUID(), {
        channelConnectionId: connectionId,
        externalPostId: postId,
      }),
    ).resolves.toBeUndefined();
    const comments = app.get(CommentsService);
    const connections = app.get(ChannelConnectionsService);
    vi.spyOn(connections, 'prepareMetaSend').mockResolvedValue({
      storeId,
      connectionId,
      channel: 'messenger',
      ciphertext: Buffer.alloc(0),
      keyVersion: 1,
      externalAccountId: connectionId,
    });
    const privateReply = vi.spyOn(connections, 'sendMetaPrivateReply').mockResolvedValue({
      externalMessageId: 'private-reply',
      recipientExternalId: 'commenter',
    });
    const publicReply = vi.spyOn(connections, 'replyToMetaComment').mockResolvedValue({
      externalReplyId: 'public-reply',
    });
    const job = app.get(ReplyToFacebookCommentJob);

    async function receivePriceComment() {
      const now = new Date();
      await comments.receive(storeId, {
        kind: 'facebook_page',
        externalAccountId: connectionId,
        externalPostId: postId,
        externalCommentId: randomUUID(),
        authorExternalId: 'commenter',
        authorName: null,
        parentExternalCommentId: null,
        text: 'Price koto?',
        commentedAt: now,
        receivedAt: now,
      });
      const { rows } = await admin.pool.query(
        "select id, type, payload, occurred_at from outbox_events where store_id=$1 and type='comment.received' order by occurred_at desc,id desc limit 1",
        [storeId],
      );
      const { occurred_at, ...event } = rows[0];
      return { ...event, storeId, occurredAt: occurred_at.toISOString() };
    }

    const event = await receivePriceComment();
    await job.handle(event);
    await job.handle(event);
    await admin.pool.query('update ai_agent_settings set abilities = $2 where store_id=$1', [
      storeId,
      { answerComments: false },
    ]);
    await job.handle(await receivePriceComment());
    expect(privateReply.mock.calls.map(([, input]) => input.text)).toEqual(
      conflicting ? [] : ['Blue Kurti er dam ৳1,200.'],
    );
    expect(publicReply.mock.calls.map(([, input]) => input.text)).toEqual(
      conflicting ? [] : ['Messenger e dam janiyechi.'],
    );
    const { items } = await comments.list(storeId, { limit: 50 });
    expect(items.map(({ status }) => status).sort()).toEqual([
      'new',
      conflicting ? 'new' : 'replied',
    ]);
  },
);

async function pricedFacebookPost({ storeId, connectionId }: Shop) {
  const productId = randomUUID();
  const postId = randomUUID();
  const photoId = randomUUID();
  await admin.pool.query(
    "insert into products (id, store_id, name, price_poisha, image_file_ids) values ($1,$2,'Blue Kurti',120000,$3)",
    [productId, storeId, [photoId]],
  );
  await admin.pool.query(
    "insert into product_variants (id, store_id, product_id, title, on_hand, is_default) values (gen_random_uuid(),$1,$2,'Default',3,true)",
    [storeId, productId],
  );
  await admin.pool.query(
    "insert into posts (id,store_id,caption,media_file_ids) values ($1,$2,'New arrival',$3)",
    [postId, storeId, [photoId]],
  );
  await admin.pool.query(
    "insert into post_targets (id,store_id,post_id,channel_connection_id,external_post_id,status,published_at) values (gen_random_uuid(),$1,$2,$3,$4,'published',now())",
    [storeId, postId, connectionId, postId],
  );
  await app.get(PublishedPostsService).content(storeId, {
    channelConnectionId: connectionId,
    externalPostId: postId,
  });
  return postId;
}

function facebookCommentSends(shop: Shop) {
  const connections = app.get(ChannelConnectionsService);
  vi.spyOn(connections, 'prepareMetaSend').mockResolvedValue({
    storeId: shop.storeId,
    connectionId: shop.connectionId,
    channel: 'messenger',
    ciphertext: Buffer.alloc(0),
    keyVersion: 1,
    externalAccountId: shop.connectionId,
  });
  const privateReply = vi.spyOn(connections, 'sendMetaPrivateReply').mockResolvedValue({
    externalMessageId: 'private-reply',
    recipientExternalId: 'commenter',
  });
  const publicReply = vi.spyOn(connections, 'replyToMetaComment').mockResolvedValue({
    externalReplyId: 'public-reply',
  });
  return { privateReply, publicReply };
}

async function receiveFacebookComment(shop: Shop, postId: string, text: string) {
  const now = new Date();
  await app.get(CommentsService).receive(shop.storeId, {
    kind: 'facebook_page',
    externalAccountId: shop.connectionId,
    externalPostId: postId,
    externalCommentId: randomUUID(),
    authorExternalId: 'commenter',
    authorName: null,
    parentExternalCommentId: null,
    text,
    commentedAt: now,
    receivedAt: now,
  });
  const { rows } = await admin.pool.query(
    "select id, type, payload, occurred_at from outbox_events where store_id=$1 and type='comment.received' order by occurred_at desc,id desc limit 1",
    [shop.storeId],
  );
  const { occurred_at, ...event } = rows[0];
  return { ...event, storeId: shop.storeId, occurredAt: occurred_at.toISOString() };
}

it.each([
  ['দাম কত?', 'বাংলা', 'Blue Kurti এর দাম ৳1,200।', 'মেসেঞ্জারে দাম জানিয়েছি।'],
  ['price koto?', 'Banglish', 'Blue Kurti er dam ৳1,200.', 'Messenger e dam janiyechi.'],
  ['Koto DAM??', 'Banglish', 'Blue Kurti er dam ৳1,200.', 'Messenger e dam janiyechi.'],
  ['price please', 'English', 'Blue Kurti costs ৳1,200.', 'I sent the price in Messenger.'],
])(
  "answers the price comment %s in the customer's own language (%s)",
  async (text, _name, privateText, publicText) => {
    const active = await shop();
    const postId = await pricedFacebookPost(active);
    const { privateReply, publicReply } = facebookCommentSends(active);
    await app
      .get(ReplyToFacebookCommentJob)
      .handle(await receiveFacebookComment(active, postId, text));
    expect(privateReply.mock.calls.map(([, input]) => input.text)).toEqual([privateText]);
    expect(publicReply.mock.calls.map(([, input]) => input.text)).toEqual([publicText]);
  },
);

it.each([
  'dam koto ar delivery charge koto?',
  'ei kurti ta ki 20% discount e dewa jabe? দাম কত',
  'size ache?',
  'inbox',
  'Price koto, ar stock ache to?',
])('leaves the comment %s to staff', async (text) => {
  const active = await shop();
  const postId = await pricedFacebookPost(active);
  const { privateReply, publicReply } = facebookCommentSends(active);
  await app
    .get(ReplyToFacebookCommentJob)
    .handle(await receiveFacebookComment(active, postId, text));
  expect(privateReply).not.toHaveBeenCalled();
  expect(publicReply).not.toHaveBeenCalled();
});

it('stays quiet on a comment an automation has claimed', async () => {
  const active = await shop();
  const postId = await pricedFacebookPost(active);
  const { privateReply, publicReply } = facebookCommentSends(active);
  const event = await receiveFacebookComment(active, postId, 'Price koto?');
  await admin.pool.query(
    'update social_comments set automation_claimed_at = now() where store_id = $1',
    [active.storeId],
  );
  await app.get(ReplyToFacebookCommentJob).handle(event);
  expect(privateReply).not.toHaveBeenCalled();
  expect(publicReply).not.toHaveBeenCalled();
});

it('looks the commenter up again at send time, so a later opt-out stops the private price', async () => {
  const active = await shop();
  const postId = await pricedFacebookPost(active);
  const { privateReply, publicReply } = facebookCommentSends(active);
  const event = await receiveFacebookComment(active, postId, 'Price koto?');
  // The commenter had no contact when the comment arrived; they message the shop and opt out afterwards.
  await receive(active, 'STOP', 'commenter');
  await app.get(ReplyToFacebookCommentJob).handle(event);
  expect(privateReply).not.toHaveBeenCalled();
  expect(publicReply).not.toHaveBeenCalled();
});

it('does not post the public reply when a switch is turned off after the private price went out', async () => {
  const active = await shop();
  const postId = await pricedFacebookPost(active);
  const { privateReply, publicReply } = facebookCommentSends(active);
  privateReply.mockImplementationOnce(async () => {
    await admin.pool.query('update ai_agent_settings set abilities = $2 where store_id = $1', [
      active.storeId,
      { answerComments: false },
    ]);
    return { externalMessageId: 'private-reply', recipientExternalId: 'commenter' };
  });
  await app
    .get(ReplyToFacebookCommentJob)
    .handle(await receiveFacebookComment(active, postId, 'Price koto?'));
  expect(privateReply).toHaveBeenCalledTimes(1);
  expect(publicReply).not.toHaveBeenCalled();
});

function scriptReplies(...replies: string[]) {
  const driver = new FakeLlmDriver(
    replies.map((reply) => ({
      kind: 'output' as const,
      output: { reply },
      usage: { inputTokens: 5, cachedInputTokens: 0, outputTokens: 5 },
      responseId: 'fake-suggestion',
      model: 'gpt-6-luna',
    })),
  );
  vi.spyOn(FakeLlmDriver.prototype, 'respond').mockImplementation((request) =>
    fakeRespond.call(driver, request),
  );
}

async function suggestedReply({ storeId }: Shop) {
  const { rows } = await admin.pool.query<{ suggested_reply: string | null }>(
    'select suggested_reply from conversations where store_id = $1',
    [storeId],
  );
  return rows[0]?.suggested_reply;
}

it('leaves the team a draft after a hand-over until the customer or a person writes', async () => {
  const active = await shop();
  const first = await receive(active, 'ekjon manush er sathe kotha bolbo');
  script({ ...classification, asksForPerson: true });
  await agent.reply(active.storeId, first.conversation_id, first.id);
  const suggestions = app.get(SuggestedReplyService);
  await suggestions.draft(active.storeId, first.conversation_id, 'ai_unavailable');
  expect(await suggestedReply(active)).toBeNull();

  // The holding line the hand-over sent is automatic, so the draft still answers the customer.
  scriptReplies('Ji, amader team er ekjon achen. Kivabe help korte pari?');
  await suggestions.draft(active.storeId, first.conversation_id, 'asked_for_person');
  expect(await suggestedReply(active)).toBe(
    'Ji, amader team er ekjon achen. Kivabe help korte pari?',
  );
  const { rows: runs } = await admin.pool.query(
    "select prompt_version from ai_runs where store_id = $1 and purpose = 'suggest_reply'",
    [active.storeId],
  );
  expect(runs).toEqual([{ prompt_version: 'suggest-reply.v2' }]);

  await receive(active, 'hello?');
  expect(await suggestedReply(active)).toBeNull();
  scriptReplies('Ji bolun, ami achi.', 'Late draft');
  await suggestions.draft(active.storeId, first.conversation_id, 'asked_for_person');
  expect(await suggestedReply(active)).toBe('Ji bolun, ami achi.');
  await staffReply(active, first.conversation_id, first.sender_identity_id);
  expect(await suggestedReply(active)).toBeNull();
  // A draft that finishes after a person answered is not saved.
  await suggestions.draft(active.storeId, first.conversation_id, 'asked_for_person');
  expect(await suggestedReply(active)).toBeNull();
});

it('sends the card a person picks once per press, as the AI would, and never an unknown product', async () => {
  const active = await sellingShop();
  const productCardButtons = {
    order: { enabled: true, label: 'Buy this' },
    sizes: { enabled: true, label: 'See sizes' },
    human: { enabled: false, label: 'Talk to a person' },
  };
  await admin.pool.query(
    "update stores set settings = jsonb_set(settings, '{productCardButtons}', $2::jsonb) where id = $1",
    [active.storeId, productCardButtons],
  );
  const message = await receive(active, 'panjabi ache?');
  const cards = app.get(ProductCardRepliesService);
  const press = { productId: active.productId, operationKey: randomUUID() };
  const first = await cards.send(active.storeId, message.conversation_id, active.owner, press);
  const again = await cards.send(active.storeId, message.conversation_id, active.owner, press);
  expect(again.messageId).toBe(first.messageId);
  expect(await sent(active)).toMatchObject([
    { body: 'কটন পাঞ্জাবি\nDefault: ৳1,200', author_type: 'user' },
  ]);
  const { rows } = await admin.pool.query('select card from messages where id = $1', [
    first.messageId,
  ]);
  expect(rows[0]?.card.elements[0].buttons).toEqual([
    { type: 'postback', title: 'Buy this', payload: `card:order:${active.productId}` },
  ]);
  await expect(
    cards.send(active.storeId, message.conversation_id, active.owner, {
      productId: randomUUID(),
      operationKey: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
});

async function usageOf({ storeId }: Shop) {
  const { rows } = await admin.pool.query(
    'select unit, sum(quantity)::int as quantity from usage_events where store_id = $1 group by unit order by unit',
    [storeId],
  );
  return rows;
}

it('writes and polishes a reply on request, free first and then for content credits', async () => {
  const quiet = await shop(1, false);
  await admin.pool.query(
    'update plans set limits = $2 where id = (select plan_id from subscriptions where store_id = $1)',
    [quiet.storeId, { ai_reply_draft: 1, ai_reply_draft_credits: 2, ai_credits: 15 }],
  );
  const drafts = app.get(ReplyDraftsService);
  const message = await receive(quiet, 'kurti te ki size ache?');
  const { conversation_id: chat } = message;
  scriptReplies('Ji apu, M ar L size ache. Kon size lagbe?');
  expect(await drafts.write(quiet.storeId, chat, { mode: 'write' })).toEqual({
    text: 'Ji apu, M ar L size ache. Kon size lagbe?',
  });
  expect(await usageOf(quiet)).toEqual([{ unit: 'ai_reply_draft', quantity: 1 }]);

  scriptReplies('Ji apu, M ar L size ache.');
  expect(
    await drafts.write(quiet.storeId, chat, { mode: 'rewrite', text: 'ji M ar L size ase' }),
  ).toEqual({ text: 'Ji apu, M ar L size ache.' });
  expect(await usageOf(quiet)).toEqual([
    { unit: 'ai_content', quantity: 2 },
    { unit: 'ai_reply_draft', quantity: 1 },
  ]);
  // One credit is left and a draft now costs two, so no model is called.
  await expect(
    drafts.write(quiet.storeId, chat, { mode: 'rewrite', text: 'ji ase' }),
  ).rejects.toMatchObject({ code: 'REPLY_DRAFT_CREDITS_UNAVAILABLE' });

  // A plan may make every draft free; a rewrite that adds a price is never returned.
  await admin.pool.query(
    'update plans set limits = $2 where id = (select plan_id from subscriptions where store_id = $1)',
    [quiet.storeId, { ai_reply_draft_credits: 0 }],
  );
  scriptReplies(...Array(4).fill('Ji apu, M size ache, dam ৳500.'));
  await expect(
    drafts.write(quiet.storeId, chat, { mode: 'rewrite', text: 'ji M size ase' }),
  ).rejects.toMatchObject({ code: 'REPLY_DRAFT_UNAVAILABLE' });
  const other = await shop();
  await expect(drafts.write(other.storeId, chat, { mode: 'write' })).rejects.toMatchObject({
    code: 'CONVERSATION_NOT_FOUND',
  });
  expect(await usageOf(quiet)).toEqual([
    { unit: 'ai_content', quantity: 2 },
    { unit: 'ai_reply_draft', quantity: 1 },
  ]);
});

async function classifiedLaterLead(
  context: 'sent' | 'queued' | 'different_product' = 'sent',
  kind: 'facebook_page' | 'whatsapp' = 'facebook_page',
) {
  const shownName = context === 'different_product' ? 'Canvas Shoes' : 'কুর্তি';
  const active = await shop();
  if (kind === 'whatsapp')
    await admin.pool.query("update channel_connections set kind = 'whatsapp' where id = $1", [
      active.connectionId,
    ]);
  const productId = randomUUID();
  const receivedAt = new Date();
  const prior = await receive(
    active,
    'এই কুর্তি আছে?',
    'customer',
    new Date(receivedAt.getTime() - 2 * MINUTE_MS),
    kind,
  );
  await admin.pool.query(
    'insert into products (id,store_id,name,price_poisha) values ($1,$2,$3,145000)',
    [productId, active.storeId, shownName],
  );
  await admin.pool.query(
    "insert into product_variants (id,store_id,product_id,title,on_hand,is_default) values (gen_random_uuid(),$1,$2,'Default',3,true)",
    [active.storeId, productId],
  );
  await admin.pool.query(
    `insert into messages (id,store_id,conversation_id,direction,kind,author_type,body,status,created_at,ai_sources)
     values (gen_random_uuid(),$1,$2,'out','text','ai',$5,$6,$3,$4::jsonb)`,
    [
      active.storeId,
      prior.conversation_id,
      new Date(receivedAt.getTime() - MINUTE_MS),
      JSON.stringify([{ tool: 'shown_products', refs: [productId] }]),
      `${shownName} আছে। দাম ৳১,৪৫০।`,
      context === 'queued' ? 'queued' : 'sent',
    ],
  );
  const inbound = await receive(
    active,
    context === 'different_product' ? 'স্যালারি পেলে কুর্তি নিবো।' : 'স্যালারি পেলে নিবো।',
    'customer',
    receivedAt,
    kind,
  );
  scriptSequence(
    {
      ...classified,
      output: { ...classification, intent: 'buy_later', language: 'bn', laterProduct: 'কুর্তি' },
    },
    replyText('ঠিক আছে।'),
  );
  await agent.reply(active.storeId, inbound.conversation_id, inbound.id);
  const followUpAt = new Date(receivedAt.getTime() + 22 * 60 * MINUTE_MS);
  const { laterLead } = await app.get(InboxService).get(active.storeId, inbound.conversation_id);
  if (context === 'sent') {
    expect(laterLead).toMatchObject({ productId, productName: 'কুর্তি' });
    expect(new Date(laterLead!.followUpAt)).toEqual(followUpAt);
  } else expect(laterLead).toBeUndefined();
  return { ...active, productId, conversationId: inbound.conversation_id, followUpAt };
}

it.each(['queued', 'different_product'] as const)(
  'saves no later lead for %s product evidence',
  async (context) => {
    await classifiedLaterLead(context);
  },
);

async function changeLaterLeadAfterQueue(
  lead: Awaited<ReturnType<typeof classifiedLaterLead>>,
  outcome: string,
) {
  if (outcome === 'reply') await receive(lead, 'ধন্যবাদ, এখন লাগবে না।');
  if (outcome === 'opt-out') {
    const { contactId } = await app.get(InboxService).get(lead.storeId, lead.conversationId);
    await app
      .get(ConsentService)
      .record(
        lead.storeId,
        { contactId, channel: 'messenger', status: 'withdrawn', source: 'manual' },
        { kind: 'system' },
      );
  }
  if (outcome === 'order')
    await admin.pool.query(
      `insert into orders(id,store_id,number,source,created_by_type,buyer_contact_id,recipient_name,
        recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,cod_amount_poisha)
       select gen_random_uuid(), store_id, 1001,'manual','user',contact_id,'রিনা','01712345678','ধানমন্ডি','Dhaka',165050,165050
       from conversations where id=$1`,
      [lead.conversationId],
    );
  if (outcome === 'stock')
    await admin.pool.query('update product_variants set on_hand=0 where product_id=$1', [
      lead.productId,
    ]);
  if (outcome === 'price')
    await admin.pool.query('update products set price_poisha=175000 where id=$1', [lead.productId]);
  if (outcome === 'read-only')
    vi.spyOn(app.get(BillingService), 'isReadOnly').mockResolvedValue(true);
  if (outcome === 'paused')
    vi.spyOn(app.get(KillSwitchesService), 'isPaused').mockResolvedValue(true);
  if (['practice', 'tester'].includes(outcome))
    await admin.pool.query('update channel_connections set is_ai_live=false where id=$1', [
      lead.connectionId,
    ]);
  if (outcome === 'tester')
    await admin.pool.query(
      'update ai_agent_settings set testers=(select jsonb_build_array(contact_id) from conversations where id=$2) where store_id=$1',
      [lead.storeId, lead.conversationId],
    );
}

it.each([
  'send',
  'reply',
  'order',
  'opt-out',
  'stock',
  'price',
  'read-only',
  'paused',
  'practice',
  'tester',
] as const)('checks a later lead again at dispatch when the outcome is %s', async (outcome) => {
  const lead = await classifiedLaterLead();
  await admin.pool.query('update products set price_poisha=165050 where id=$1', [lead.productId]);
  vi.spyOn(app.get(Clock), 'now').mockReturnValue(new Date(lead.followUpAt.getTime() + MINUTE_MS));
  const followUps = app.get(LaterLeadFollowUpService);
  await followUps.sendDue();
  await followUps.sendDue();
  const { rows } = await admin.pool.query<{ id: string; body: string }>(
    'select id,body from messages where store_id=$1 and ai_sources @> \'[{"tool":"later_lead"}]\'',
    [lead.storeId],
  );
  expect(rows).toEqual([{ id: expect.any(String), body: expect.stringContaining('৳1,650.50') }]);
  expect(rows[0]!.body).not.toMatch(/ছাড়|1,450/);
  await changeLaterLeadAfterQueue(lead, outcome);
  const connections = app.get(ChannelConnectionsService);
  vi.spyOn(connections, 'prepareMetaSend').mockResolvedValue({
    storeId: lead.storeId,
    connectionId: lead.connectionId,
    channel: 'messenger',
    ciphertext: Buffer.alloc(0),
    keyVersion: 1,
    externalAccountId: lead.connectionId,
  });
  const send = vi
    .spyOn(connections, 'sendMetaMessage')
    .mockResolvedValue({ externalMessageId: randomUUID() });
  const dispatch = app.get(ChannelDispatchService);
  await dispatch.sendQueuedMessage(lead.storeId, rows[0]!.id);
  await dispatch.sendQueuedMessage(lead.storeId, rows[0]!.id);
  const { rows: sent } = await admin.pool.query(
    'select status,error_code from messages where id=$1',
    [rows[0]!.id],
  );
  const shouldSend = outcome === 'send' || outcome === 'tester';
  expect(sent).toEqual([
    shouldSend
      ? { status: 'sent', error_code: null }
      : { status: 'failed', error_code: 'later_lead_stopped' },
  ]);
  expect(send).toHaveBeenCalledTimes(shouldSend ? 1 : 0);
});

it.each([
  'send',
  'reply',
  'opt-out',
  'no-template',
  'price-change',
  'priced-template',
  'priced-header',
  'stock',
] as const)(
  'uses an approved WhatsApp utility follow-up when the window closes in the queue (%s)',
  async (outcome) => {
    const lead = await classifiedLaterLead('sent', 'whatsapp');
    const { storeId, connectionId } = lead;
    const body =
      outcome === 'priced-template'
        ? 'Your kurti is now 1350 BDT.'
        : 'আপনার মেসেজের উত্তর দিতে আমরা প্রস্তুত।';
    if (outcome !== 'no-template')
      await admin.pool.query(
        `insert into whatsapp_templates (id, store_id, channel_connection_id, name, language, category,
           components, meta_template_id, status)
         values (gen_random_uuid(), $1, $2, 'later_lead_ready', 'bn', 'utility', $3::jsonb, 'meta-1', 'approved')`,
        [
          storeId,
          connectionId,
          JSON.stringify({
            headerText: outcome === 'priced-header' ? 'কুর্তির দাম এখন ১,৩৫০।' : null,
            hasMediaHeader: false,
            body,
            bodyExamples: [],
            footer: null,
            buttons: [],
          }),
        ],
      );
    const clock = vi
      .spyOn(app.get(Clock), 'now')
      .mockReturnValue(new Date(lead.followUpAt.getTime() + MINUTE_MS));
    await app.get(LaterLeadFollowUpService).sendDue();
    const { rows: messages } = await admin.pool.query<{
      id: string;
      template: unknown;
      body: string;
    }>(
      `select id, template, body from messages where store_id=$1 and ai_sources @> '[{"tool":"later_lead"}]'`,
      [storeId],
    );
    expect(messages).toEqual([
      { id: expect.any(String), template: null, body: expect.stringContaining('৳1,450') },
    ]);
    const message = messages[0]!;
    clock.mockReturnValue(new Date(lead.followUpAt.getTime() + 3 * HOUR_MS));
    if (outcome === 'reply')
      await receive(lead, 'এখন লাগবে না।', 'customer', new Date(), 'whatsapp');
    if (outcome === 'opt-out') {
      const { contactId } = await app.get(InboxService).get(storeId, lead.conversationId);
      await app
        .get(ConsentService)
        .record(
          storeId,
          { contactId, channel: 'whatsapp', status: 'withdrawn', source: 'manual' },
          { kind: 'system' },
        );
    }
    if (outcome === 'price-change')
      await admin.pool.query('update products set price_poisha=175000 where id=$1', [
        lead.productId,
      ]);
    if (outcome === 'stock') await changeLaterLeadAfterQueue(lead, 'stock');
    const connections = app.get(ChannelConnectionsService);
    vi.spyOn(connections, 'prepareMetaSend').mockResolvedValue({
      storeId,
      connectionId,
      channel: 'whatsapp',
      ciphertext: Buffer.alloc(0),
      keyVersion: 1,
      externalAccountId: connectionId,
    });
    const send = vi
      .spyOn(connections, 'sendMetaMessage')
      .mockResolvedValue({ externalMessageId: randomUUID() });
    const dispatch = app.get(ChannelDispatchService);
    await dispatch.sendQueuedMessage(storeId, message.id);
    await dispatch.sendQueuedMessage(storeId, message.id);
    const { rows: stored } = await admin.pool.query(
      'select status, body, template from messages where id=$1',
      [message.id],
    );
    if (outcome === 'send' || outcome === 'price-change') {
      expect(send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ channel: 'whatsapp' }),
        expect.objectContaining({
          text: body,
          template: expect.objectContaining({ name: 'later_lead_ready', parameters: [] }),
        }),
      );
      expect(stored).toMatchObject([
        { status: 'sent', body, template: { name: 'later_lead_ready' } },
      ]);
    } else {
      expect(send).not.toHaveBeenCalled();
      expect(stored).toMatchObject([{ status: 'failed', template: null }]);
    }
  },
);
