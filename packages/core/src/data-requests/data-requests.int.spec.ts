import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { permissionAreas, type StoreAccess } from '@dakly/contracts/team';
import { createDatabase } from '@dakly/db/client';

import { DatabaseModule } from '../platform/database/database.module';
import { DataRequestsModule } from './data-requests.module';
import { DataRequestsService } from './data-requests.service';

class TestModule {}
Module({ imports: [DatabaseModule, DataRequestsModule] })(TestModule);
const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeId = randomUUID();
const ownerId = randomUUID();
const contactId = randomUUID();
let requests: DataRequestsService;
let context: Awaited<ReturnType<typeof NestFactory.createApplicationContext>>;

const areas = Object.fromEntries(
  permissionAreas.map((area) => [area, 'edit']),
) as StoreAccess['areas'];
const access = (role: 'owner' | 'admin'): StoreAccess => ({
  role,
  areas,
  seeFullPhone: true,
  exportLists: true,
  refund: true,
});
const owner = { userId: ownerId, access: access('owner') };
const admin = { userId: ownerId, access: access('admin') };

beforeAll(async () => {
  await database.pool.query("insert into stores(id,name) values($1,'রিনার দোকান')", [storeId]);
  await database.pool.query(
    "insert into users(id,name,email) values($1::uuid,'রিনা',$1::text || '@example.test')",
    [ownerId],
  );
  await database.pool.query(
    `insert into contacts (id,store_id,name,phone,source,kind)
     values ($1,$2,'করিম','01710000002','manual','customer')`,
    [contactId, storeId],
  );
  context = await NestFactory.createApplicationContext(TestModule, { logger: false });
  requests = context.get(DataRequestsService);
});
afterAll(async () => {
  for (const table of ['data_requests', 'audit_log', 'contacts'])
    await database.pool.query(`delete from ${table} where store_id=$1`, [storeId]);
  await database.pool.query('delete from stores where id=$1', [storeId]);
  await database.pool.query('delete from users where id=$1', [ownerId]);
  await database.pool.end();
  await context?.close();
});

describe('Data requests from a shop (Postgres)', () => {
  it('lets the Owner ask for a store export, due in 30 days, and lists it', async () => {
    const created = await requests.create(storeId, { kind: 'store_export' }, owner);
    expect(created).toMatchObject({ kind: 'store_export', status: 'open', contactId: null });
    const days = (Date.parse(created.dueAt) - Date.parse(created.createdAt)) / 86_400_000;
    expect(Math.round(days)).toBe(30);
    expect((await requests.list(storeId)).map((entry) => entry.id)).toContain(created.id);
  });

  it('refuses a second open request of the same kind', async () => {
    await requests.create(storeId, { kind: 'store_delete' }, owner);
    await expect(requests.create(storeId, { kind: 'store_delete' }, owner)).rejects.toMatchObject({
      code: 'DATA_REQUEST_ALREADY_OPEN',
    });
  });

  it('refuses a store request from an Admin', async () => {
    await expect(requests.create(storeId, { kind: 'store_export' }, admin)).rejects.toMatchObject({
      code: 'DATA_REQUEST_DENIED',
    });
  });

  it('takes a customer deletion for a customer of this shop only', async () => {
    const created = await requests.create(storeId, { kind: 'contact_delete', contactId }, owner);
    expect(created.contactId).toBe(contactId);
    await expect(
      requests.create(storeId, { kind: 'contact_delete', contactId: randomUUID() }, owner),
    ).rejects.toMatchObject({ code: 'CONTACT_NOT_FOUND' });
  });
});
