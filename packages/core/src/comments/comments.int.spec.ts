import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import { MetaRequestError } from '@dakly/providers/channel/channel-driver';

import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { LinksService } from '../links/links.service';
import { Clock } from '../platform/clock';
import { resetEnvForTests } from '../platform/config/env';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { DatabaseModule } from '../platform/database/database.module';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import { SocialAnalyticsService } from '../social/social-analytics.service';
import { CommentAutomationRepliesService } from './comment-automation-replies.service';
import { CommentsModule } from './comments.module';
import { CommentsRepository } from './comments.repository';
import { CommentsService, type ReceiveCommentInput } from './comments.service';
import { RecordPrivateReplyResponse } from './jobs/record-private-reply-response.job';

class TestModule {}
Module({ imports: [DatabaseModule, CommentsModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const fixtures: string[] = [];
const now = new Date('2026-11-19T03:00:00Z');
const staff = randomUUID();
let app: INestApplicationContext;
let comments: CommentsService;
let connections: ChannelConnectionsService;

beforeAll(async () => {
  vi.stubEnv('META_CHANNEL_DRIVER', 'fake');
  vi.stubEnv('META_OAUTH_REDIRECT_URI', 'http://localhost:3000/integrations/meta');
  resetEnvForTests();
  await admin.pool.query("insert into users (id, name, email) values ($1, 'Comments staff', $2)", [
    staff,
    `${staff}@example.test`,
  ]);
  app = await NestFactory.createApplicationContext(TestModule, { logger: false });
  comments = app.get(CommentsService);
  connections = app.get(ChannelConnectionsService);
});

async function clean() {
  for (const table of [
    'audit_log',
    'outbox_events',
    'social_comments',
    'messages',
    'conversations',
    'tracked_links',
    'contact_identities',
    'contacts',
    'post_targets',
    'posts',
    'channel_connections',
  ])
    await admin.pool.query(`delete from ${table} where store_id = any($1::uuid[])`, [fixtures]);
}

// A Page belongs to one shop at a time, so each test starts without the last test's connection.
afterEach(async () => {
  vi.restoreAllMocks();
  await clean();
});

afterAll(async () => {
  try {
    await app?.close();
    await clean();
    await admin.pool.query('delete from users where id = $1', [staff]);
    await admin.pool.query('delete from stores where id = any($1::uuid[])', [fixtures]);
  } finally {
    vi.unstubAllEnvs();
    resetEnvForTests();
    await admin.pool.end();
  }
});

// The fake Meta driver only accepts the Page it lists, with that Page's credential.
async function shop(extensions = ['chats'], connected = true) {
  vi.spyOn(app.get(Clock), 'now').mockReturnValue(now);
  const storeId = randomUUID();
  await admin.pool.query('insert into stores (id, name, extensions) values ($1, $2, $3)', [
    storeId,
    'Comments test',
    extensions,
  ]);
  fixtures.push(storeId);
  if (!connected) return storeId;
  const secret = app
    .get(EnvelopeEncryption)
    .encrypt(
      { owner: 'store', storeId, purpose: 'channel-access-token' },
      Buffer.from('fake-rina-page-credential'),
    );
  await admin.pool.query(
    `insert into channel_connections (id, store_id, kind, external_account_id, display_name,
      connected_at, access_token_ciphertext, key_version)
    values ($1, $2, 'facebook_page', '1001001', 'Comments test', $3, $4, $5)`,
    [
      randomUUID(),
      storeId,
      new Date(now.getTime() - 10 * MINUTE_MS),
      secret.ciphertext,
      secret.keyVersion,
    ],
  );
  return storeId;
}

function incoming(externalCommentId: string, overrides: Partial<ReceiveCommentInput> = {}) {
  return {
    kind: 'facebook_page',
    externalAccountId: '1001001',
    externalPostId: 'post-1',
    externalCommentId,
    parentExternalCommentId: null,
    authorExternalId: 'author-1',
    authorName: 'Sadia Islam',
    text: 'Price koto?',
    commentedAt: now,
    receivedAt: now,
    ...overrides,
  } satisfies ReceiveCommentInput;
}

async function stored(storeId: string, externalCommentId: string, overrides = {}) {
  await expect(comments.receive(storeId, incoming(externalCommentId, overrides))).resolves.toBe(
    'stored',
  );
  const { items } = await comments.list(storeId, { limit: 100 });
  return items.find((item) => item.body !== null && item.externalPostId === 'post-1')!;
}

it('stores a comment once and keeps it out of other shops', async () => {
  const storeId = await shop();
  const otherStore = await shop(['chats'], false);
  const input = incoming('c-1');
  expect(await comments.receive(otherStore, { ...input, externalAccountId: 'unknown' })).toBe(
    'unknown_account',
  );
  const outcomes = await Promise.all([
    comments.receive(storeId, input),
    comments.receive(storeId, input),
  ]);
  expect(outcomes.sort()).toEqual(['duplicate', 'stored']);
  const { items } = await comments.list(storeId, { limit: 50 });
  expect(items).toEqual([
    expect.objectContaining({
      channel: 'messenger',
      authorName: 'Sadia Islam',
      body: 'Price koto?',
      status: 'new',
      isReply: false,
      canReplyPrivately: true,
    }),
  ]);
  expect((await comments.list(otherStore, { limit: 50 })).items).toEqual([]);
  const { rows } = await admin.pool.query(
    "select payload from outbox_events where store_id = $1 and type = 'comment.received'",
    [storeId],
  );
  expect(rows).toEqual([{ payload: { commentId: items[0]?.id } }]);
  await expect(
    comments.replyPublicly(otherStore, staff, items[0]!.id, { body: 'Inbox e dilam' }),
  ).rejects.toMatchObject({ code: 'COMMENT_NOT_FOUND' });
});

it('ignores a comment from before the Page connected and one dated in the future', async () => {
  const storeId = await shop();
  const old = new Date(now.getTime() - 20 * MINUTE_MS);
  expect(await comments.receive(storeId, incoming('old', { commentedAt: old }))).toBe(
    'stale_delivery',
  );
  const future = new Date(now.getTime() + 5 * MINUTE_MS);
  expect(await comments.receive(storeId, incoming('future', { commentedAt: future }))).toBe(
    'invalid_timestamp',
  );
});

it('replies publicly once and marks the comment replied', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-public');
  const replied = await comments.replyPublicly(storeId, staff, comment.id, {
    body: 'ইনবক্সে দাম জানিয়ে দিয়েছি',
  });
  expect(replied).toMatchObject({ status: 'replied', publicReplied: true });
  await expect(
    comments.replyPublicly(storeId, staff, comment.id, { body: 'Again' }),
  ).rejects.toMatchObject({ code: 'COMMENT_ALREADY_REPLIED' });
});

it('blocks public and private replies to comments in a suspended shop', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-suspended');
  await admin.pool.query("update stores set status='suspended' where id=$1", [storeId]);
  const publicReply = vi.spyOn(connections, 'replyToMetaComment');
  const privateReply = vi.spyOn(connections, 'sendMetaPrivateReply');
  await expect(
    comments.replyPublicly(storeId, staff, comment.id, { body: 'Price 850 taka' }),
  ).rejects.toMatchObject({ code: 'COMMENT_STORE_SUSPENDED' });
  await expect(
    comments.replyPrivately(storeId, staff, comment.id, { body: 'Price 850 taka' }),
  ).rejects.toMatchObject({ code: 'COMMENT_STORE_SUSPENDED' });
  expect(publicReply).not.toHaveBeenCalled();
  expect(privateReply).not.toHaveBeenCalled();
});

it('posts one public reply when two staff press at once, and frees it after a refusal', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-public-race');
  const reply = vi.spyOn(connections, 'replyToMetaComment');
  const results = await Promise.allSettled([
    comments.replyPublicly(storeId, staff, comment.id, { body: 'Inbox e dilam' }),
    comments.replyPublicly(storeId, staff, comment.id, { body: 'Inbox e dilam' }),
  ]);
  expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(reply).toHaveBeenCalledTimes(1);
  const other = await stored(storeId, 'c-public-refused');
  reply.mockRejectedValueOnce(new MetaRequestError('rejected'));
  await expect(
    comments.replyPublicly(storeId, staff, other.id, { body: 'Try' }),
  ).rejects.toMatchObject({ code: 'COMMENT_REJECTED' });
  await expect(
    comments.replyPublicly(storeId, staff, other.id, { body: 'Try again' }),
  ).resolves.toMatchObject({ publicReplied: true });
});

it('sends one private reply per comment even when two staff press at once', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-private');
  const send = vi.spyOn(connections, 'sendMetaPrivateReply');
  const results = await Promise.allSettled([
    comments.replyPrivately(storeId, staff, comment.id, { body: 'Price 850 taka' }),
    comments.replyPrivately(storeId, staff, comment.id, { body: 'Price 850 taka' }),
  ]);
  expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(send).toHaveBeenCalledTimes(1);
  await expect(
    comments.replyPrivately(storeId, staff, comment.id, { body: 'Again' }),
  ).rejects.toMatchObject({ code: 'COMMENT_PRIVATE_REPLY_USED' });
  const { items } = await comments.list(storeId, { limit: 50 });
  expect(items[0]).toMatchObject({ status: 'replied', canReplyPrivately: false });
});

it.each(['active', 'unlinked', 'stale'])(
  'binds private post links only to an active identity (%s)',
  async (identity) => {
    const storeId = await shop();
    const postId = randomUUID();
    const contactId = randomUUID();
    await admin.pool.query('insert into posts (id, store_id) values ($1, $2)', [postId, storeId]);
    await admin.pool.query(
      `insert into post_targets (id, store_id, post_id, channel_connection_id,
        status, external_post_id, published_at)
      select gen_random_uuid(), $1, $2, id, 'published', 'post-1', $3
      from channel_connections where store_id = $1`,
      [storeId, postId, new Date(now.getTime() - MINUTE_MS)],
    );
    if (identity !== 'unlinked') {
      await admin.pool.query(
        "insert into contacts (id, store_id, name, source, kind) values ($1, $2, $3, 'manual', 'customer')",
        [contactId, storeId, 'Sadia Islam'],
      );
    }
    if (identity === 'active') {
      await admin.pool.query(
        `insert into contact_identities (id, store_id, contact_id, channel_connection_id,
          channel, external_id)
        select gen_random_uuid(), $1, $2, id, 'messenger', 'author-1'
        from channel_connections where store_id = $1`,
        [storeId, contactId],
      );
    }
    const comment = await stored(storeId, 'c-private-link');
    if (identity === 'stale') {
      await admin.pool.query(
        'update social_comments set contact_id = $1 where store_id = $2 and id = $3',
        [contactId, storeId, comment.id],
      );
    }
    const target = 'https://example.test/products/jamdani';
    const body = `Dekhun (${target}).`;
    const send = vi.spyOn(connections, 'sendMetaPrivateReply');
    await comments.replyPrivately(storeId, staff, comment.id, { body });
    const { rows } = await admin.pool.query(
      'select code, contact_id, source_type, source_id, target_url from tracked_links where store_id = $1',
      [storeId],
    );
    if (identity === 'active') {
      expect(rows).toEqual([
        {
          code: expect.any(String),
          contact_id: contactId,
          source_type: 'post',
          source_id: postId,
          target_url: target,
        },
      ]);
      const redirect = app.get(LinksService).redirectUrl(rows[0].code);
      expect(send).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          text: `Dekhun (${redirect}).`,
        }),
      );
    } else {
      expect(rows).toEqual([]);
      expect(send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ text: body }));
    }
  },
);

it('credits a private reply only to a customer quoting its exact receipt', async () => {
  const storeId = await shop();
  const otherStoreId = await shop(['chats'], false);
  const postId = randomUUID();
  await admin.pool.query('insert into posts (id, store_id) values ($1, $2)', [postId, storeId]);
  const {
    rows: [{ channel_connection_id: connectionId }],
  } = await admin.pool.query(
    `insert into post_targets (id, store_id, post_id, channel_connection_id,
        status, external_post_id, published_at)
      select gen_random_uuid(), $1, $2, id, 'published', 'post-1', $3
      from channel_connections where store_id = $1 returning channel_connection_id`,
    [storeId, postId, new Date(now.getTime() - MINUTE_MS)],
  );
  const comment = await stored(storeId, 'c-exact-quote');
  vi.spyOn(connections, 'sendMetaPrivateReply').mockResolvedValue({
    externalMessageId: 'private-meta-receipt',
    recipientExternalId: 'author-1',
  });
  await comments.replyPrivately(storeId, staff, comment.id, { body: 'Apnar jonno ache.' });

  const quoteAt = new Date(now.getTime() + MINUTE_MS);
  async function inbound(author: string) {
    const contactId = randomUUID();
    const identityId = randomUUID();
    const conversationId = randomUUID();
    const messageId = randomUUID();
    await admin.pool.query(
      "insert into contacts (id, store_id, name, source, kind) values ($1, $2, $3, 'manual', 'customer')",
      [contactId, storeId, 'Sadia Islam'],
    );
    await admin.pool.query(
      `insert into contact_identities (id, store_id, contact_id, channel_connection_id,
         channel, external_id) values ($1, $2, $3, $4, 'messenger', $5)`,
      [identityId, storeId, contactId, connectionId, author],
    );
    await admin.pool.query(
      `insert into conversations (id, store_id, contact_id, channel_connection_id, channel)
         values ($1, $2, $3, $4, 'messenger')`,
      [conversationId, storeId, contactId, connectionId],
    );
    await admin.pool.query(
      `insert into messages (id, store_id, conversation_id, direction, author_type, kind,
        status, sender_identity_id, sent_at)
        values ($1, $2, $3, 'in', 'customer', 'text', 'received', $4, $5)`,
      [messageId, storeId, conversationId, identityId, quoteAt],
    );
    return { contactId, conversationId, messageId, connectionId, identityId };
  }
  const right = await inbound('author-1');
  const other = await inbound('different-customer');
  const orderId = randomUUID();
  const analytics = app.get(SocialAnalyticsService);
  const query = { orderId, contactId: right.contactId, fromAt: now, throughAt: quoteAt };
  const exact = { ...right, replyToExternalMessageId: 'private-meta-receipt' };
  const job = new RecordPrivateReplyResponse(comments);
  const event = {
    id: randomUUID(),
    type: 'message.received',
    storeId,
    occurredAt: quoteAt.toISOString(),
  };
  await job.handle({
    ...event,
    payload: {
      messageId: right.messageId,
      conversationId: right.conversationId,
      contactId: right.contactId,
      channel: 'messenger',
    },
  });
  await comments.recordPrivateReplyResponse(storeId, {
    ...right,
    replyToExternalMessageId: 'some-other-message',
  });
  await comments.recordPrivateReplyResponse(storeId, { ...exact, connectionId: randomUUID() });
  await comments.recordPrivateReplyResponse(otherStoreId, exact);
  await comments.recordPrivateReplyResponse(storeId, {
    ...other,
    replyToExternalMessageId: exact.replyToExternalMessageId,
  });
  expect(
    await analytics.privateReplyTouches(storeId, [query, { ...query, contactId: other.contactId }]),
  ).toEqual([]);

  await job.handle({ ...event, payload: { ...exact, channel: 'messenger' } });
  await comments.recordPrivateReplyResponse(storeId, exact);
  expect(await analytics.privateReplyTouches(storeId, [query])).toEqual([
    { orderId, id: comment.id, sourceId: postId, eligibleAt: quoteAt },
  ]);
  expect(await analytics.privateReplyTouches(otherStoreId, [query])).toEqual([]);
});

it('refuses a private reply after Meta’s 7 days', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-late');
  vi.spyOn(app.get(Clock), 'now').mockReturnValue(new Date(now.getTime() + 7 * DAY_MS + 1));
  await expect(
    comments.replyPrivately(storeId, staff, comment.id, { body: 'Late' }),
  ).rejects.toMatchObject({ code: 'COMMENT_PRIVATE_REPLY_EXPIRED' });
});

it('frees the private reply after a refusal but not after an outage', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-refused');
  const send = vi.spyOn(connections, 'sendMetaPrivateReply');
  send.mockRejectedValueOnce(new MetaRequestError('rejected'));
  await expect(
    comments.replyPrivately(storeId, staff, comment.id, { body: 'Try' }),
  ).rejects.toMatchObject({ code: 'COMMENT_REJECTED' });
  send.mockRejectedValueOnce(new MetaRequestError('unavailable'));
  await expect(
    comments.replyPrivately(storeId, staff, comment.id, { body: 'Try' }),
  ).rejects.toMatchObject({ code: 'COMMENT_UNCONFIRMED' });
  await expect(
    comments.replyPrivately(storeId, staff, comment.id, { body: 'Try' }),
  ).rejects.toMatchObject({ code: 'COMMENT_PRIVATE_REPLY_USED' });
});

it('hides and unhides idempotently', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-hide');
  const hide = vi.spyOn(connections, 'setMetaCommentHidden');
  expect(await comments.setHidden(storeId, staff, comment.id, true)).toMatchObject({
    status: 'hidden',
  });
  expect(await comments.setHidden(storeId, staff, comment.id, true)).toMatchObject({
    status: 'hidden',
  });
  expect(hide).toHaveBeenCalledTimes(1);
  expect(await comments.setHidden(storeId, staff, comment.id, false)).toMatchObject({
    status: 'new',
  });
  expect(hide).toHaveBeenCalledTimes(2);
});

it('keeps comments closed while Chats is off', async () => {
  const storeId = await shop([]);
  await expect(comments.list(storeId, { limit: 10 })).rejects.toMatchObject({
    code: 'CHATS_DISABLED',
  });
});

const stillAllowed = async () => true;

it('automatically replies once even when the comment job is delivered twice', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-auto');
  const sendPrivate = vi.spyOn(connections, 'sendMetaPrivateReply');
  const sendPublic = vi.spyOn(connections, 'replyToMetaComment');
  const reply = {
    privateBody: 'Blue Kurti costs ৳1,200.',
    publicBody: 'I sent the price in Messenger.',
    stillAllowed,
  };
  await Promise.all([
    comments.replyAutomatically(storeId, comment.id, reply),
    comments.replyAutomatically(storeId, comment.id, reply),
  ]);
  const { items } = await comments.list(storeId, { limit: 50 });
  expect(items).toMatchObject([
    { status: 'replied', publicReplied: true, canReplyPrivately: false },
  ]);
  expect(sendPrivate.mock.calls.map(([, payload]) => payload.text)).toEqual([reply.privateBody]);
  expect(sendPublic.mock.calls.map(([, payload]) => payload.text)).toEqual([reply.publicBody]);
});

it('lets an automation claim a comment, so the AI sends nothing on it, and refuses one already answered', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-claim');
  const sendPrivate = vi.spyOn(connections, 'sendMetaPrivateReply');
  expect(await comments.claimForAutomation(storeId, comment.id)).toBe(true);
  expect(await comments.claimForAutomation(storeId, comment.id)).toBe(true);
  await comments.replyAutomatically(storeId, comment.id, {
    privateBody: 'Blue Kurti costs ৳1,200.',
    publicBody: 'I sent the price in Messenger.',
    stillAllowed,
  });
  expect(sendPrivate).not.toHaveBeenCalled();

  const answered = await stored(storeId, 'c-claim-answered');
  await comments.replyPublicly(storeId, staff, answered.id, { body: 'Inbox e dilam' });
  expect(await comments.claimForAutomation(storeId, answered.id)).toBe(false);
});

it.each(['unavailable', 'invalid_response'] as const)(
  'leaves the public reply available when the private send is unconfirmed (%s)',
  async (errorCode) => {
    const storeId = await shop();
    const comment = await stored(storeId, 'c-auto-private-unconfirmed');
    vi.spyOn(connections, 'sendMetaPrivateReply').mockRejectedValueOnce(
      new MetaRequestError(errorCode),
    );
    const reply = {
      privateBody: 'Blue Kurti costs ৳1,200.',
      publicBody: 'I sent the price in Messenger.',
      stillAllowed,
    };
    await expect(comments.replyAutomatically(storeId, comment.id, reply)).rejects.toMatchObject({
      code: 'COMMENT_UNCONFIRMED',
    });
    await comments.replyAutomatically(storeId, comment.id, reply);
    const { items } = await comments.list(storeId, { limit: 50 });
    expect(items).toMatchObject([
      { status: 'new', publicReplied: false, canReplyPrivately: false },
    ]);
  },
);

it('retries a refused public reply without sending the confirmed private reply again', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-auto-public-refused');
  const sendPrivate = vi.spyOn(connections, 'sendMetaPrivateReply');
  const sendPublic = vi.spyOn(connections, 'replyToMetaComment');
  sendPublic.mockRejectedValueOnce(new MetaRequestError('rejected'));
  const reply = {
    privateBody: 'Blue Kurti costs ৳1,200.',
    publicBody: 'I sent the price in Messenger.',
    stillAllowed,
  };
  await expect(comments.replyAutomatically(storeId, comment.id, reply)).rejects.toMatchObject({
    code: 'COMMENT_REJECTED',
  });
  await comments.replyAutomatically(storeId, comment.id, {
    publicBody: reply.publicBody,
    stillAllowed,
  });
  expect(sendPrivate).toHaveBeenCalledTimes(1);
  const { items } = await comments.list(storeId, { limit: 50 });
  expect(items).toMatchObject([{ status: 'replied', publicReplied: true }]);
});

it('offers only top-level comments that await an answer', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-claim', { text: 'দাম কত' });
  expect(await comments.triggerFacts(storeId, comment.id)).toMatchObject({
    text: 'দাম কত',
    channel: 'messenger',
    authorExternalId: 'author-1',
  });
  await comments.replyPublicly(storeId, staff, comment.id, { body: 'Inbox e dilam' });
  // Staff answered, so the comment no longer starts anything.
  expect(await comments.triggerFacts(storeId, comment.id)).toBeUndefined();
  const reply = await stored(storeId, 'c-nested', { parentExternalCommentId: 'c-claim' });
  expect(await comments.triggerFacts(storeId, reply.id)).toBeUndefined();
});

it('sends nothing for the AI when an automation claims the comment after the AI checked it', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-race', { text: 'দাম কত' });
  const sendPrivate = vi.spyOn(connections, 'sendMetaPrivateReply');
  await comments.replyAutomatically(storeId, comment.id, {
    privateBody: 'Blue Kurti costs ৳1,200.',
    publicBody: 'I sent the price in Messenger.',
    // The AI's check passes, then the automation claims before the send.
    stillAllowed: async () => comments.claimForAutomation(storeId, comment.id),
  });
  expect(sendPrivate).not.toHaveBeenCalled();
  expect((await comments.list(storeId, { limit: 50 })).items[0]).toMatchObject({ status: 'new' });
});

it('answers a claimed comment in the automation order: private reply first, then one public reply', async () => {
  const storeId = await shop();
  const comment = await stored(storeId, 'c-steps', { text: 'dam koto' });
  const replies = app.get(CommentAutomationRepliesService);
  const sendPrivate = vi.spyOn(connections, 'sendMetaPrivateReply');
  const sendPublic = vi.spyOn(connections, 'replyToMetaComment');
  expect(await comments.claimForAutomation(storeId, comment.id)).toBe(true);
  expect(
    await replies.replyPrivately(storeId, comment.id, {
      text: 'Details niche',
      includeProduct: false,
      originatedAt: now,
    }),
  ).toBe('sent');
  expect(
    await replies.replyPrivately(storeId, comment.id, {
      text: 'Again',
      includeProduct: false,
      originatedAt: now,
    }),
  ).toBe('skipped');
  expect(await replies.replyPublicly(storeId, comment.id, 'Inbox e dilam', now)).toBe('sent');
  expect(await replies.replyPublicly(storeId, comment.id, 'Inbox e dilam', now)).toBe('skipped');
  expect(sendPrivate.mock.calls.map(([, payload]) => payload.text)).toEqual(['Details niche']);
  expect(sendPublic.mock.calls).toHaveLength(1);
});

it.each([-1, 0])(
  'skips a workflow private reply when its run is at or before recovery (%sms)',
  async (offset) => {
    const storeId = await shop();
    const comment = await stored(storeId, 'c-recovery');
    const replies = app.get(CommentAutomationRepliesService);
    const sendPrivate = vi.spyOn(connections, 'sendMetaPrivateReply');
    const cutoff = new Date(now.getTime() - MINUTE_MS);
    const prepare = connections.prepareMetaSend.bind(connections);
    vi.spyOn(connections, 'prepareMetaSend').mockImplementationOnce(async (...args) => {
      const prepared = await prepare(...args);
      await admin.pool.query(
        "update stores set settings=jsonb_set(settings, '{workInvalidBefore}', to_jsonb($2::text)) where id=$1",
        [storeId, cutoff.toISOString()],
      );
      return prepared;
    });

    const input = { text: 'Details niche', includeProduct: false };
    await expect(
      replies.replyPrivately(storeId, comment.id, {
        ...input,
        originatedAt: new Date(cutoff.getTime() + offset),
      }),
    ).resolves.toBe('skipped');
    expect(sendPrivate).not.toHaveBeenCalled();
    expect((await comments.list(storeId, { limit: 50 })).items[0]).toMatchObject({
      status: 'new',
      privateRepliedAt: null,
    });

    await expect(
      replies.replyPrivately(storeId, comment.id, {
        ...input,
        originatedAt: now,
      }),
    ).resolves.toBe('sent');
    expect(sendPrivate).toHaveBeenCalledOnce();
  },
);

it('releases a workflow public claim when the shop recovers before dispatch', async () => {
  const storeId = await shop();
  const otherStoreId = await shop(['chats'], false);
  const comment = await stored(storeId, 'c-public-recovery');
  expect(await comments.claimForAutomation(storeId, comment.id)).toBe(true);
  const replies = app.get(CommentAutomationRepliesService);
  await expect(
    replies.replyPrivately(storeId, comment.id, {
      text: 'Details niche',
      includeProduct: false,
      originatedAt: now,
    }),
  ).resolves.toBe('sent');
  const sendPublic = vi.spyOn(connections, 'replyToMetaComment');
  const repository = app.get(CommentsRepository);
  const claim = repository.claimPublicReply.bind(repository);
  const cutoff = new Date(now.getTime() - MINUTE_MS);
  vi.spyOn(repository, 'claimPublicReply').mockImplementationOnce(async (...args) => {
    const claimed = await claim(...args);
    expect(claimed).toBe(true);
    await admin.pool.query(
      "update stores set settings=jsonb_set(settings, '{workInvalidBefore}', to_jsonb($2::text)) where id=$1",
      [storeId, cutoff.toISOString()],
    );
    return claimed;
  });

  await expect(replies.replyPublicly(storeId, comment.id, 'Inbox e dilam', cutoff)).resolves.toBe(
    'skipped',
  );
  expect(sendPublic).not.toHaveBeenCalled();
  await expect(
    replies.replyPublicly(otherStoreId, comment.id, 'Inbox e dilam', now),
  ).rejects.toMatchObject({ code: 'COMMENT_NOT_FOUND' });
  await expect(replies.replyPublicly(storeId, comment.id, 'Inbox e dilam', now)).resolves.toBe(
    'sent',
  );
  expect(sendPublic).toHaveBeenCalledOnce();
});
