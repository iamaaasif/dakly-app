import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { AnswerSuggestionsRepository } from './answer-suggestions.repository';

describe('Answer suggestions', () => {
  const f = new OwnerIsolationFixture();
  const repository = new AnswerSuggestionsRepository(f.tenant);
  const query = (sql: string, values: unknown[]) => f.connection.pool.query(sql, values);
  const chatId = randomUUID();
  const drafted = {
    question: 'Exchange kora jabe?',
    answer: 'জি, ব্যবহার না করলে সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়।',
    keywords: ['exchange', 'এক্সচেঞ্জ'],
  };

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
       values($1::uuid,$2,'facebook_page',$1::text,'Suggestions fixture')`,
      [connectionId, f.a],
    );
    await query(
      `insert into conversations(id,store_id,contact_id,channel_connection_id,channel)
       values($1,$2,$3,$4,'messenger')`,
      [chatId, f.a, contactId, connectionId],
    );
  });

  afterAll(async () => {
    await query('delete from answer_suggestions where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await query('delete from conversations where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await f.close();
  });

  it('opens one waiting row per chat, however often the hand-over event repeats', async () => {
    await repository.openWaiting(f.a, chatId);
    await repository.openWaiting(f.a, chatId);
    const rows = await query('select 1 from answer_suggestions where store_id=$1', [f.a]);
    expect(rows.rowCount).toBe(1);
  });

  it('does not show a waiting row to another shop', async () => {
    expect(await repository.findWaiting(f.b, chatId)).toBeUndefined();
  });

  it('settles a waiting row once and lists it for the owner', async () => {
    const waiting = await repository.findWaiting(f.a, chatId);
    const staffMessageId = randomUUID();
    expect(await repository.settle(f.a, waiting!.id, { staffMessageId, drafted })).toBe(true);
    expect(await repository.settle(f.a, waiting!.id, { staffMessageId })).toBe(false);
    expect(await repository.pendingCount(f.a)).toBe(1);
    expect(await repository.list(f.a)).toMatchObject([{ id: waiting!.id, ...drafted }]);
    expect(await repository.list(f.b)).toEqual([]);
  });

  it('decides a pending row once', async () => {
    const [pending] = await repository.list(f.a);
    const decision = { status: 'dismissed', userId: f.userA, now: new Date() } as const;
    expect(await repository.decide(f.b, pending!.id, decision)).toBe(false);
    expect(await repository.decide(f.a, pending!.id, decision)).toBe(true);
    expect(await repository.decide(f.a, pending!.id, decision)).toBe(false);
    expect(await repository.list(f.a)).toEqual([]);
  });

  it('opens a new waiting row for a later hand-over of the same chat', async () => {
    await repository.openWaiting(f.a, chatId);
    expect(await repository.findWaiting(f.a, chatId)).toBeDefined();
  });
});
