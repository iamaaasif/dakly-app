import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { StaffReplyRepository } from './staff-reply.repository';

describe('Staff reply context', () => {
  const f = new OwnerIsolationFixture();
  const repository = new StaffReplyRepository(f.tenant);
  const query = (sql: string, values: unknown[]) => f.connection.pool.query(sql, values);
  const chatId = randomUUID();
  const staffReplyId = randomUUID();
  const noteId = randomUUID();
  const identityId = randomUUID();

  async function message(
    direction: 'in' | 'out',
    author: 'customer' | 'ai' | 'user',
    body: string,
    at: string,
    { id = randomUUID(), kind = 'text' }: { id?: string; kind?: string } = {},
  ) {
    await query(
      `insert into messages(id,store_id,conversation_id,direction,author_type,author_user_id,kind,body,status,created_at,sender_identity_id)
       values($1,$2,$3,$4,$5,$6,$7,$8,'sent',$9,$10)`,
      [
        id,
        f.a,
        chatId,
        direction,
        author,
        author === 'user' ? f.userA : null,
        kind,
        body,
        at,
        direction === 'in' ? identityId : null,
      ],
    );
  }

  beforeAll(async () => {
    await f.setup();
    const contactId = randomUUID();
    const connectionId = randomUUID();
    await query(
      "insert into contacts(id,store_id,source,kind) values($1,$2,'messenger','chat_only')",
      [contactId, f.a],
    );
    await query(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name)
       values($1::uuid,$2,'facebook_page',$1::text,'Staff reply fixture')`,
      [connectionId, f.a],
    );
    await query(
      `insert into conversations(id,store_id,contact_id,channel_connection_id,channel)
       values($1,$2,$3,$4,'messenger')`,
      [chatId, f.a, contactId, connectionId],
    );
    await query(
      "insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id) values ($1::uuid, $2, $3, $4, 'messenger', $1::text)",
      [identityId, f.a, contactId, connectionId],
    );
    await message('in', 'customer', 'আগের প্রশ্ন', '2026-11-10T04:00:00Z');
    await message('out', 'user', 'আগের উত্তর', '2026-11-10T04:01:00Z');
    await message('in', 'customer', 'bhai exchange kora jabe?', '2026-11-10T05:00:00Z');
    await message('in', 'customer', 'size chhoto hole', '2026-11-10T05:01:00Z');
    await message('out', 'ai', 'ধরে রাখুন, একজন দেখছেন', '2026-11-10T05:02:00Z');
    await message('out', 'user', 'জি, সাত দিনের মধ্যে করা যায়', '2026-11-10T05:10:00Z', {
      id: staffReplyId,
    });
    await message('out', 'user', 'internal', '2026-11-10T05:11:00Z', { id: noteId, kind: 'note' });
  });

  afterAll(async () => {
    await query('delete from messages where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await query('delete from conversations where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await query('delete from contact_identities where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await f.close();
  });

  it('returns the reply and what the customer asked since the person last replied', async () => {
    expect(await repository.context(f.a, staffReplyId)).toEqual({
      conversationId: chatId,
      replyText: 'জি, সাত দিনের মধ্যে করা যায়',
      customerTexts: ['bhai exchange kora jabe?', 'size chhoto hole'],
    });
  });

  it('ignores an internal note', async () => {
    expect(await repository.context(f.a, noteId)).toBeUndefined();
  });

  it('does not read another shop', async () => {
    expect(await repository.context(f.b, staffReplyId)).toBeUndefined();
  });
});
