import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';
import { createDatabase } from '@dakly/db/client';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { DatabaseModule } from '../platform/database/database.module';
import { TenantDatabase } from '../platform/database/tenant-database';
import { ContactErasureModule } from './contact-erasure.module';
import { ContactErasureRepository } from './contact-erasure.repository';
import { ContactErasureService } from './contact-erasure.service';

class ErasureTestModule {}
Module({ imports: [DatabaseModule, ContactErasureModule] })(ErasureTestModule);

describe('contact erasure (Postgres)', () => {
  const fixture = new OwnerIsolationFixture();
  const owner = fixture.connection.pool;
  // The app role cannot delete consents, so the test proves the cascade does it.
  const app = createDatabase(process.env.DATABASE_URL!);
  const repository = new ContactErasureRepository(new TenantDatabase(app.db), app.db);
  const contactId = randomUUID();
  const otherId = randomUUID();
  const connectionId = randomUUID();
  const conversationId = randomUUID();
  const orderId = randomUUID();
  const count = async (table: string, where = 'store_id = $1') =>
    (await owner.query(`select count(*)::int as n from ${table} where ${where}`, [fixture.a]))
      .rows[0].n as number;

  beforeAll(async () => {
    await fixture.setup();
    await owner.query(
      `insert into contacts (id,store_id,name,phone,source,kind) values
         ($1,$3,'রিনা','01710000001','manual','customer'),($2,$3,'করিম','01710000002','manual','customer')`,
      [contactId, otherId, fixture.a],
    );
    await owner.query(
      `insert into channel_connections (id,store_id,kind,external_account_id,display_name)
       values ($1,$2,'facebook_page',$3,'Rina')`,
      [connectionId, fixture.a, randomUUID()],
    );
    await owner.query(
      `insert into conversations (id,store_id,contact_id,channel_connection_id,channel)
       values ($1,$2,$3,$4,'messenger')`,
      [conversationId, fixture.a, contactId, connectionId],
    );
    await owner.query(
      `insert into messages (id,store_id,conversation_id,direction,author_type,kind,body,status,attachments)
       values (gen_random_uuid(),$1,$2,'out','system','text','hello','sent',$3::jsonb)`,
      [
        fixture.a,
        conversationId,
        JSON.stringify([{ objectKey: `stores/${fixture.a}/files/photo.jpg` }]),
      ],
    );
    await owner.query(
      `insert into consents (id,store_id,contact_id,channel,status,source)
       values (gen_random_uuid(),$1,$2,'sms','granted','manual')`,
      [fixture.a, contactId],
    );
    await owner.query(
      `insert into orders(id,store_id,number,buyer_contact_id,conversation_id,source,created_by_type,
         stage,recipient_name,recipient_phone,recipient_address,recipient_district,
         items_subtotal_poisha,order_discount_poisha,delivery_charge_poisha,cod_amount_poisha,
         payment_status,attributed_source_type,attributed_source_id,attributed_amount_poisha)
       values ($1,$2,1,$3,$4,'manual','user','delivered','রিনা','01710000001','Mirpur','Dhaka',
         10000,0,0,10000,'cod_pending','campaign',$5,10000)`,
      [orderId, fixture.a, contactId, conversationId, randomUUID()],
    );
  });

  afterAll(async () => {
    await app.pool.end();
    await owner.query('delete from orders where store_id = $1', [fixture.a]);
    await owner.query('delete from messages where store_id = $1', [fixture.a]);
    await owner.query('delete from conversations where store_id = $1', [fixture.a]);
    await owner.query('delete from sms_messages where store_id in ($1,$2)', [fixture.a, fixture.b]);
    await owner.query('delete from social_comments where store_id in ($1,$2)', [
      fixture.a,
      fixture.b,
    ]);
    await owner.query('delete from notifications where store_id in ($1,$2)', [
      fixture.a,
      fixture.b,
    ]);
    await owner.query('delete from outbox_events where store_id in ($1,$2)', [
      fixture.a,
      fixture.b,
    ]);
    await fixture.close();
  });

  it('removes the person and keeps the order without attribution', async () => {
    expect(await repository.erase(fixture.a, contactId)).toEqual({
      found: true,
      conversationIds: [conversationId],
      attachmentKeys: [`stores/${fixture.a}/files/photo.jpg`],
      incomingMessageIds: [],
    });

    expect(await count('contacts')).toBe(1);
    expect(await count('conversations')).toBe(0);
    expect(await count('messages')).toBe(0);
    expect(await count('consents')).toBe(0);
    const [order] = (
      await owner.query(
        `select buyer_contact_id, conversation_id, attributed_source_type, attributed_source_id,
           attributed_amount_poisha from orders where id = $1`,
        [orderId],
      )
    ).rows;
    expect(order).toEqual({
      buyer_contact_id: null,
      conversation_id: null,
      attributed_source_type: null,
      attributed_source_id: null,
      attributed_amount_poisha: null,
    });
  });

  it('leaves other customers alone and reports an unknown one', async () => {
    expect(await repository.erase(fixture.a, contactId)).toEqual({
      found: false,
      conversationIds: [],
      attachmentKeys: [],
      incomingMessageIds: [],
    });
    expect(await repository.erase(fixture.b, otherId)).toEqual({
      found: false,
      conversationIds: [],
      attachmentKeys: [],
      incomingMessageIds: [],
    });
  });

  it('clears legacy message text and phone while keeping delivery and credit history', async () => {
    const erasedId = randomUUID();
    await owner.query(
      "insert into contacts (id,store_id,name,source,kind) values ($1,$2,'মিতা','manual','customer')",
      [erasedId, fixture.a],
    );
    const directId = randomUUID();
    const subjectId = randomUUID();
    const otherContactMessageId = randomUUID();
    const otherStoreMessageId = randomUUID();
    const phone = '01710000004';
    const body = 'মিতা, আপনার রসিদ';
    await owner.query(
      `insert into sms_messages (id,store_id,contact_id,phone,purpose,subject_type,subject_id,
        body,parts,credits_used,status,idempotency_key) values
          ($1,$5,$7,$9,'manual','order',$11,$10,2,2,'delivered',$1::uuid::text),
          ($2,$5,null,$9,'manual','contact',$7,$10,1,0,'queued',$2::uuid::text),
          ($3,$5,$8,$9,'manual','contact',$8,$10,1,1,'sent',$3::uuid::text),
          ($4,$6,null,$9,'manual','contact',$7,$10,1,1,'sent',$4::uuid::text)`,
      [
        directId,
        subjectId,
        otherContactMessageId,
        otherStoreMessageId,
        fixture.a,
        fixture.b,
        erasedId,
        otherId,
        phone,
        body,
        orderId,
      ],
    );

    expect((await repository.erase(fixture.a, erasedId)).found).toBe(true);

    const { rows } = await owner.query(
      `select id,contact_id,subject_type,subject_id,phone,body,parts,credits_used,status
        from sms_messages where id = any($1::uuid[])`,
      [[directId, subjectId, otherContactMessageId, otherStoreMessageId]],
    );
    const messages = new Map(rows.map(({ id, ...message }) => [id, message]));
    const redacted = { contact_id: null, phone: '', body: '' };
    expect(messages.get(directId)).toEqual({
      ...redacted,
      subject_type: 'order',
      subject_id: orderId,
      parts: 2,
      credits_used: 2,
      status: 'delivered',
    });
    expect(messages.get(subjectId)).toEqual({
      ...redacted,
      subject_type: null,
      subject_id: null,
      parts: 1,
      credits_used: 0,
      status: 'queued',
    });
    expect(messages.get(otherContactMessageId)).toMatchObject({
      contact_id: otherId,
      subject_id: otherId,
      phone,
      body,
    });
    expect(messages.get(otherStoreMessageId)).toMatchObject({ subject_id: erasedId, phone, body });
  });

  it('erases comments that predate the contact on the same connected Page', async () => {
    const erasedId = randomUUID();
    const otherPage = randomUUID();
    const otherShopPage = randomUUID();
    await owner.query(
      "insert into contacts (id,store_id,name,source,kind) values ($1,$2,'মিতা','manual','customer')",
      [erasedId, fixture.a],
    );
    await owner.query(
      `insert into channel_connections (id,store_id,kind,external_account_id,display_name) values
        ($1,$3,'facebook_page',$1::uuid::text,'প্রথম পেজ'),
        ($2,$4,'facebook_page',$2::uuid::text,'দ্বিতীয় পেজ')`,
      [otherPage, otherShopPage, fixture.a, fixture.b],
    );
    const author = 'page-scoped-author';
    const oldComment = randomUUID();
    const differentAuthor = randomUUID();
    const differentPage = randomUUID();
    const differentShop = randomUUID();
    const comments = [
      [oldComment, fixture.a, connectionId, author],
      [differentAuthor, fixture.a, connectionId, 'another-author'],
      [differentPage, fixture.a, otherPage, author],
      [differentShop, fixture.b, otherShopPage, author],
    ];
    for (const params of comments)
      await owner.query(
        `insert into social_comments
          (id,store_id,channel_connection_id,author_external_id,external_comment_id,external_post_id,body,commented_at)
          values ($1,$2,$3,$4,$1::uuid::text,'post','আমি জানতে চাই',now() - interval '1 day')`,
        params,
      );
    await owner.query(
      `insert into contact_identities (id,store_id,contact_id,channel_connection_id,channel,external_id)
       values (gen_random_uuid(),$1,$2,$3,'messenger',$4)`,
      [fixture.a, erasedId, connectionId, author],
    );

    expect((await repository.erase(fixture.a, erasedId)).found).toBe(true);

    const { rows } = await owner.query<{ id: string }>(
      'select id from social_comments where id = any($1::uuid[])',
      [comments.map(([id]) => id)],
    );
    expect(new Set(rows.map(({ id }) => id))).toEqual(
      new Set([differentAuthor, differentPage, differentShop]),
    );
  });

  it('erases the customer’s staff notices and published tag text in their own shop', async () => {
    const personId = randomUUID();
    const chatId = randomUUID();
    const messageId = randomUUID();
    const senderId = randomUUID();
    await owner.query(
      `insert into contacts (id,store_id,name,source,kind)
       values ($1,$2,'মিতা','manual','customer')`,
      [personId, fixture.a],
    );
    await owner.query(
      `insert into contact_identities (id,store_id,contact_id,channel_connection_id,channel,external_id)
       values ($1,$2,$3,$4,'messenger',$5)`,
      [senderId, fixture.a, personId, connectionId, randomUUID()],
    );
    await owner.query(
      `insert into conversations (id,store_id,contact_id,channel_connection_id,channel)
       values ($1,$2,$3,$4,'messenger')`,
      [chatId, fixture.a, personId, connectionId],
    );
    await owner.query(
      `insert into messages (id,store_id,conversation_id,direction,author_type,kind,status,sender_identity_id)
       values ($1,$2,$3,'in','customer','text','received',$4)`,
      [messageId, fixture.a, chatId, senderId],
    );
    const profileLink = `/customers/${personId}?tab=activity`;
    const handoverKey = `handover:${messageId}`;
    const notices = [
      [fixture.a, fixture.userA, 'conversation.handed_over', handoverKey, null],
      [fixture.a, fixture.userA, 'contact.follow_up_due', randomUUID(), profileLink],
      [fixture.a, fixture.userA, 'conversation.handed_over', `handover:${randomUUID()}`, null],
      [fixture.b, fixture.userB, 'conversation.handed_over', handoverKey, null],
      [fixture.b, fixture.userB, 'contact.follow_up_due', randomUUID(), profileLink],
      [fixture.a, fixture.userA, 'order.updated', randomUUID(), profileLink],
    ];
    const noticeIds = notices.map(() => randomUUID());
    for (const [index, notice] of notices.entries())
      await owner.query(
        `insert into notifications (id,store_id,user_id,type,dedupe_key,action_url,category,title,body)
         values ($1,$2,$3,$4,$5,$6,'activity','Customer update','মিতা, মিরপুর')`,
        [noticeIds[index], ...notice],
      );
    const ownEvent = randomUUID();
    const foreignEvent = randomUUID();
    await owner.query(
      `insert into outbox_events (id,store_id,type,payload,occurred_at,published_at,attempts)
       values ($1,$3,'contact.tag_added',$5,now(),now(),2),
              ($2,$4,'contact.tag_added',$5,now(),now(),3)`,
      [ownEvent, foreignEvent, fixture.a, fixture.b, { contactId: personId, tag: 'মিতা, মিরপুর' }],
    );
    const tagEvents = async () =>
      (
        await owner.query(
          'select id, store_id, type, payload, occurred_at, published_at, attempts from outbox_events where id in ($1,$2) order by id',
          [ownEvent, foreignEvent],
        )
      ).rows;
    const beforeErasure = await tagEvents();

    const context = await NestFactory.createApplicationContext(ErasureTestModule, {
      logger: false,
    });
    try {
      await context
        .get(ContactErasureService)
        .erase(fixture.a, personId, { role: 'owner' } as StoreAccess, {
          kind: 'user',
          userId: fixture.userA,
        });
      const { rows } = await owner.query<{ id: string }>(
        'select id from notifications where id = any($1::uuid[])',
        [noticeIds],
      );
      expect(new Set(rows.map(({ id }) => id))).toEqual(new Set(noticeIds.slice(2)));
      expect(await tagEvents()).toEqual(
        beforeErasure.map((row) =>
          row.id === ownEvent ? { ...row, payload: { contactId: personId } } : row,
        ),
      );
      const { rows: audit } = await owner.query(
        `select actor_type, actor_user_id, before, after, reason from audit_log
         where store_id=$1 and entity_type='contact' and entity_id=$2 and action='contacts.erased'`,
        [fixture.a, personId],
      );
      expect(audit).toEqual([
        {
          actor_type: 'user',
          actor_user_id: fixture.userA,
          before: null,
          after: { state: '1_chats' },
          reason: null,
        },
      ]);
    } finally {
      await context.close();
    }
  });

  it('lists customers deleted more than 30 days ago as due', async () => {
    const old = randomUUID();
    const recent = randomUUID();
    await owner.query(
      `insert into contacts (id,store_id,name,source,kind,deleted_at) values
         ($1,$3,'পুরনো','manual','customer', now() - interval '31 days'),
         ($2,$3,'নতুন','manual','customer', now() - interval '2 days')`,
      [old, recent, fixture.a],
    );
    const due = await repository.dueDeleted(1000);
    expect(due).toContainEqual({ storeId: fixture.a, contactId: old });
    expect(due).not.toContainEqual({ storeId: fixture.a, contactId: recent });
  });
});
