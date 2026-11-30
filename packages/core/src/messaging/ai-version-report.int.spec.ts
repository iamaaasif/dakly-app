import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { AiVersionReportRepository } from './ai-version-report.repository';

describe('AI version report', () => {
  const f = new OwnerIsolationFixture();
  const repository = new AiVersionReportRepository(f.tenant);
  const range = { from: '2026-11-10', through: '2026-11-12', timeZone: 'Asia/Dhaka' };
  const query = (sql: string, values: unknown[]) => f.connection.pool.query(sql, values);
  let orderNumber = 0;

  type Run = {
    version: string;
    at: string;
    tools?: string[];
    cost?: number;
    latency?: number;
    outcome?: string;
  };

  const insertRun = (storeId: string, conversationId: string, run: Run) =>
    query(
      `insert into ai_runs(id,store_id,purpose,tier,model,prompt_version,subject_type,subject_id,
         cost_micro_usd,cost_poisha,latency_ms,tool_calls,outcome,created_at)
       values($1,$2,'chat_reply','reply','model-a',$3,'conversation',$4,0,$5,$6,$7::jsonb,$8,$9)`,
      [
        randomUUID(),
        storeId,
        run.version,
        conversationId,
        run.cost ?? 100,
        run.latency ?? 2000,
        run.tools ? JSON.stringify(run.tools) : null,
        run.outcome ?? 'sent',
        run.at,
      ],
    );

  async function chat(
    storeId: string,
    options: {
      runs: Run[];
      handedOverAt?: string;
      badRating?: boolean;
      order?: { stage: 'to_pack' | 'to_confirm' | 'cancelled'; confirmed: boolean };
    },
  ) {
    const contactId = randomUUID();
    const connectionId = randomUUID();
    const conversationId = randomUUID();
    await query(
      "insert into contacts(id,store_id,source,kind) values($1,$2,'messenger','chat_only')",
      [contactId, storeId],
    );
    await query(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name)
       values($1::uuid,$2,'facebook_page',$1::text,'Version fixture')`,
      [connectionId, storeId],
    );
    await query(
      `insert into conversations(id,store_id,contact_id,channel_connection_id,channel,handed_over_at,handover_reason)
       values($1,$2,$3,$4,'messenger',$5,$6)`,
      [
        conversationId,
        storeId,
        contactId,
        connectionId,
        options.handedOverAt ?? null,
        options.handedOverAt ? 'refund' : null,
      ],
    );
    for (const run of options.runs) await insertRun(storeId, conversationId, run);
    if (options.badRating) await rateBad(storeId, conversationId);
    if (options.order) await draftOrder(storeId, contactId, conversationId, options.order);
  }

  const rateBad = (storeId: string, conversationId: string) =>
    query(
      `insert into messages(id,store_id,conversation_id,direction,author_type,kind,body,status,ai_rating,created_at)
       values($1,$2,$3,'out','ai','text','x','sent','bad','2026-11-10T04:05:00Z')`,
      [randomUUID(), storeId, conversationId],
    );

  const draftOrder = (
    storeId: string,
    contactId: string,
    conversationId: string,
    { stage, confirmed }: { stage: string; confirmed: boolean },
  ) =>
    query(
      `insert into orders(id,store_id,number,source,created_by_type,buyer_contact_id,conversation_id,
         recipient_name,recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
         cod_amount_poisha,stage,cancel_reason,confirmed_at)
       values($1,$2,$3,'messenger','ai',$4,$5,'x','01710000009','Mirpur','Dhaka',50000,50000,$6,
         case when $6 = 'cancelled' then 'duplicate' end,
         case when $7 then now() end)`,
      [randomUUID(), storeId, ++orderNumber, contactId, conversationId, stage, confirmed],
    );

  beforeAll(async () => {
    await f.setup();
    // v20: one chat with a tool round and a confirmed order, one handed over with a bad rating.
    await chat(f.a, {
      runs: [
        {
          version: 'chat-reply.v20',
          at: '2026-11-10T04:00:00Z',
          tools: ['search_products'],
          cost: 150,
        },
        { version: 'chat-reply.v20', at: '2026-11-10T04:00:03Z', cost: 50, latency: 4000 },
      ],
      order: { stage: 'to_pack', confirmed: true },
    });
    await chat(f.a, {
      runs: [{ version: 'chat-reply.v20', at: '2026-11-11T04:00:00Z' }],
      handedOverAt: '2026-11-11T04:01:00Z',
      badRating: true,
    });
    // v19: an order that still waits for the customer's yes, and a cancelled one, are not won.
    await chat(f.a, {
      runs: [{ version: 'chat-reply.v19', at: '2026-11-10T05:00:00Z' }],
      order: { stage: 'to_confirm', confirmed: false },
    });
    await chat(f.a, {
      runs: [{ version: 'chat-reply.v19', at: '2026-11-10T06:00:00Z' }],
      order: { stage: 'cancelled', confirmed: true },
    });
    // A chat that moved to v20 counts once, under v20.
    await chat(f.a, {
      runs: [
        { version: 'chat-reply.v19', at: '2026-11-10T07:00:00Z' },
        { version: 'chat-reply.v20', at: '2026-11-11T07:00:00Z' },
      ],
    });
    // Outside the range, and a failed run that sent nothing.
    await chat(f.a, { runs: [{ version: 'chat-reply.v18', at: '2026-11-01T04:00:00Z' }] });
    await chat(f.a, {
      runs: [{ version: 'chat-reply.v18', at: '2026-11-10T08:00:00Z', outcome: 'failed' }],
    });
    await chat(f.b, { runs: [{ version: 'chat-reply.v20', at: '2026-11-10T04:00:00Z' }] });
  });

  afterAll(async () => {
    await query('delete from orders where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await query('delete from ai_runs where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await query('delete from messages where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await query('delete from conversations where store_id=any($1::uuid[])', [[f.a, f.b]]);
    await f.close();
  });

  it('sums chats, orders won, hand-overs, ratings, rounds, time and cost per version', async () => {
    const rows = await repository.read(f.a, range);
    expect(rows.find((row) => row.promptVersion === 'chat-reply.v20')).toEqual({
      promptVersion: 'chat-reply.v20',
      model: 'model-a',
      chats: 3,
      replies: 4,
      toolRounds: 1,
      latencyMs: 12000,
      costPoisha: 500n,
      handedOver: 1,
      ordersWon: 1,
      thumbsDownReplies: 1,
    });
    expect(rows.find((row) => row.promptVersion === 'chat-reply.v19')).toMatchObject({
      chats: 2,
      ordersWon: 0,
    });
  });

  it('does not count another shop, a chat outside the range or runs with no reply sent', async () => {
    expect((await repository.read(f.b, range)).map((row) => row.chats)).toEqual([1]);
    const rows = await repository.read(f.a, range);
    expect(rows.find((row) => row.promptVersion === 'chat-reply.v18')).toMatchObject({
      chats: 1,
      replies: 0,
    });
  });
});
