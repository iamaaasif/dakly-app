import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { DatabaseModule } from '../platform/database/database.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { ImportsModule } from './imports.module';
import { PosImportsService } from './pos-imports.service';

class TestModule {}
Module({ imports: [DatabaseModule, ImportsModule, FileStorageModule] })(TestModule);

const mapping = { reference: 0, soldAt: 1, total: 2, phone: 3 };
const access: StoreAccess = {
  role: 'custom',
  areas: { customers: 'edit', orders: 'edit' },
  seeFullPhone: false,
  exportLists: false,
  refund: false,
};

describe('POS imports with Postgres and file storage', () => {
  const fixture = new OwnerIsolationFixture();
  const buyer = randomUUID();
  let app: INestApplicationContext;
  let service: PosImportsService;

  beforeAll(async () => {
    await fixture.setup();
    await fixture.connection.pool.query('insert into store_counters(store_id) values($1)', [
      fixture.a,
    ]);
    await fixture.connection.pool.query(
      `insert into contacts(id,store_id,name,source,kind,phone) values
       ($1,$2,'রিনা','manual','customer','01712345678'),
       ($3,$4,'করিম','manual','customer','01812345678')`,
      [buyer, fixture.a, randomUUID(), fixture.b],
    );
    app = await NestFactory.createApplicationContext(TestModule, {
      logger: false,
      abortOnError: false,
    });
    service = app.get(PosImportsService);
  });

  afterAll(async () => {
    await app?.close();
    for (const table of ['outbox_events', 'orders', 'store_counters']) {
      await fixture.connection.pool.query(`delete from ${table} where store_id=$1`, [fixture.a]);
    }
    await fixture.close();
  });

  async function upload(rows: string[]) {
    const body = new TextEncoder().encode(['Ref,Date,Total,Phone', ...rows].join('\n'));
    const issued = await service.create(
      fixture.a,
      { sizeBytes: body.length },
      { userId: fixture.userA, access },
    );
    const response = await fetch(issued.uploadUrl, {
      method: 'PUT',
      body,
      headers: { 'content-type': 'text/csv' },
    });
    expect(response.status).toBe(200);
    return issued.importId;
  }

  async function finish(importId: string) {
    await service.start(fixture.a, importId, { mapping }, { userId: fixture.userA, access });
    await service.run(fixture.a, importId);
    return service.get(fixture.a, importId, access);
  }

  it('reconciles sales by the shop receipt and customer phone without rewriting past orders', async () => {
    const sale = 'S-1,2026-11-19,1500.45,01712345678';
    const first = await upload([sale, 'S-2,2026-11-19,25,01812345678', 'S-3,2026-11-19,10,123']);
    await expect(service.preview(fixture.b, first, { mapping }, access)).rejects.toMatchObject({
      code: 'IMPORT_NOT_FOUND',
    });
    expect(await service.preview(fixture.a, first, { mapping }, access)).toMatchObject({
      counts: { new: 1, linked: 1, already_imported: 0, conflict: 0, invalid: 1 },
    });
    expect(await finish(first)).toMatchObject({ status: 'done', rowsAdded: 2, rowsFailed: 1 });
    const second = await upload([sale, 'S-2,2026-11-19,50,01812345678']);
    expect(await service.preview(fixture.a, second, { mapping }, access)).toMatchObject({
      counts: { already_imported: 1, conflict: 1 },
    });
    expect(await finish(second)).toMatchObject({
      status: 'done',
      rowsAdded: 0,
      rowsSkipped: 1,
      rowsFailed: 1,
    });
    const { rows } = await fixture.connection.pool.query(
      `select external_ref, buyer_contact_id, items_subtotal_poisha, stage, payment_status from orders
       where store_id=$1 and source='pos_csv' order by external_ref`,
      [fixture.a],
    );
    expect(rows).toEqual([
      {
        external_ref: 'pos:S-1',
        buyer_contact_id: buyer,
        items_subtotal_poisha: '150045',
        stage: 'delivered',
        payment_status: 'paid',
      },
      {
        external_ref: 'pos:S-2',
        buyer_contact_id: null,
        items_subtotal_poisha: '2500',
        stage: 'delivered',
        payment_status: 'paid',
      },
    ]);
    const { rows: events } = await fixture.connection.pool.query(
      'select type from outbox_events where store_id=$1 order by type',
      [fixture.a],
    );
    expect(events.filter(({ type }) => type === 'order.imported')).toHaveLength(2);
    expect(events.some(({ type }) => type === 'order.created')).toBe(false);
  });

  it('requires order edit to upload, preview and start, and order view to read results', async () => {
    const importId = await upload(['S-10,2026-11-19,10,']);
    const limited = { ...access, areas: { customers: 'edit' } } as const;
    const editor = { userId: fixture.userA, access: limited };
    for (const operation of [
      () => service.create(fixture.a, { sizeBytes: 1 }, editor),
      () => service.preview(fixture.a, importId, { mapping }, limited),
      () => service.start(fixture.a, importId, { mapping }, editor),
      () => service.get(fixture.a, importId, limited),
    ]) {
      await expect(async () => operation()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    }
  });
});
