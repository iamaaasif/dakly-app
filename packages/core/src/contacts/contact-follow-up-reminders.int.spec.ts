import 'reflect-metadata';
import { randomInt, randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { DatabaseModule } from '../platform/database/database.module';
import { DAY_MS } from '../platform/time';
import { ContactFollowUpRemindersModule } from './contact-follow-up-reminders.module';
import { ContactFollowUpRemindersService } from './contact-follow-up-reminders.service';

class TestModule {}
Module({ imports: [DatabaseModule, ContactFollowUpRemindersModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [];
const userIds: string[] = [];
let app: INestApplicationContext;
let reminders: ContactFollowUpRemindersService;

async function shop() {
  const storeId = randomUUID();
  const contactId = randomUUID();
  const userId = randomUUID();
  storeIds.push(storeId);
  userIds.push(userId);
  await admin.pool.query('insert into stores(id,name) values($1,$2)', [storeId, 'Follow-up shop']);
  await admin.pool.query('insert into users(id,name,phone) values($1,$2,$3)', [
    userId,
    'রিনা',
    `017${randomInt(10000000, 99999999)}`,
  ]);
  await admin.pool.query(
    "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,'support_agent','active')",
    [storeId, userId],
  );
  await admin.pool.query(
    "insert into contacts(id,store_id,name,source,kind) values($1,$2,'মিম','manual','lead')",
    [contactId, storeId],
  );
  return { storeId, contactId, userId };
}

async function addTask(
  shopData: Awaited<ReturnType<typeof shop>>,
  options: { dueAt: Date; status?: 'open' | 'done'; assignee?: string | null },
) {
  const id = randomUUID();
  const { storeId, contactId, userId } = shopData;
  await admin.pool.query(
    'insert into tasks(id,store_id,contact_id,assignee_user_id,title,due_at,status) values($1,$2,$3,$4,$5,$6,$7)',
    [
      id,
      storeId,
      contactId,
      options.assignee === undefined ? userId : options.assignee,
      'Call Mim',
      options.dueAt,
      options.status ?? 'open',
    ],
  );
  return id;
}

async function cards(storeId: string) {
  const rows = await admin.pool.query<{ user_id: string; action_url: string }>(
    "select user_id, action_url from notifications where store_id=$1 and type='contact.follow_up_due'",
    [storeId],
  );
  return rows.rows;
}

describe('Contact follow-up reminders', () => {
  beforeAll(async () => {
    app = await NestFactory.createApplicationContext(TestModule, { logger: false });
    reminders = app.get(ContactFollowUpRemindersService);
  });

  afterAll(async () => {
    for (const table of [
      'outbox_events',
      'notifications',
      'tasks',
      'contacts',
      'memberships',
      'roles',
    ])
      await admin.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [storeIds]);
    await admin.pool.query('delete from stores where id=any($1::uuid[])', [storeIds]);
    await admin.pool.query('delete from users where id=any($1::uuid[])', [userIds]);
    await Promise.all([app?.close(), admin.pool.end()]);
  });

  it('delivers the due task once to its assigned support agent, even during overlapping sweeps', async () => {
    const a = await shop();
    const other = await shop();
    const now = new Date();
    const dueAt = new Date(now.getTime() - 1000);
    const taskId = await addTask(a, { dueAt });
    await addTask(a, { dueAt, status: 'done' });
    await addTask(a, { dueAt, assignee: null });
    await addTask(a, { dueAt, assignee: other.userId });
    await addTask(a, { dueAt: new Date(now.getTime() + DAY_MS) });
    await addTask(other, { dueAt });

    await Promise.all([reminders.remindShop(a.storeId, now), reminders.remindShop(a.storeId, now)]);
    const assigned = { user_id: a.userId, action_url: `/customers/${a.contactId}?tab=activity` };
    expect(await cards(a.storeId)).toEqual([assigned]);
    expect(await cards(other.storeId)).toEqual([]);
    const events = await admin.pool.query(
      "select 1 from outbox_events where store_id=$1 and type='notification.created'",
      [a.storeId],
    );
    expect(events.rowCount).toBe(1);

    const afterSnooze = new Date(now.getTime() + 1000);
    await admin.pool.query('update tasks set due_at=$2 where id=$1', [taskId, afterSnooze]);
    await reminders.remindShop(a.storeId, now);
    expect(await cards(a.storeId)).toEqual([assigned]);
    await reminders.remindShop(a.storeId, afterSnooze);
    expect(await cards(a.storeId)).toEqual([assigned, assigned]);
  });

  it('skips deleted customers, inactive stores and staff who lost customer access', async () => {
    const a = await shop();
    const now = new Date();
    await addTask(a, { dueAt: now });
    await admin.pool.query('update contacts set deleted_at=now() where id=$1', [a.contactId]);
    await reminders.remindShop(a.storeId, now);
    expect(await cards(a.storeId)).toEqual([]);

    await admin.pool.query('update contacts set deleted_at=null where id=$1', [a.contactId]);
    await admin.pool.query("update stores set status='suspended' where id=$1", [a.storeId]);
    await reminders.remindShop(a.storeId, now);
    expect(await cards(a.storeId)).toEqual([]);

    await admin.pool.query("update stores set status='active' where id=$1", [a.storeId]);
    const roleId = randomUUID();
    await admin.pool.query(
      "insert into roles(id,store_id,name,permissions) values($1,$2,'Packer',$3)",
      [roleId, a.storeId, { orders: 'edit' }],
    );
    await admin.pool.query(
      'update memberships set built_in_role=null,role_id=$2 where store_id=$1',
      [a.storeId, roleId],
    );
    await reminders.remindShop(a.storeId, now);
    expect(await cards(a.storeId)).toEqual([]);
  });
});
