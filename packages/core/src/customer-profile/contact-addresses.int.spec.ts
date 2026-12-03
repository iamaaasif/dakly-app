import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { DatabaseModule } from '../platform/database/database.module';
import { ContactAddressesService } from './contact-addresses.service';
import { CustomerProfileModule } from './customer-profile.module';

class TestModule {}
Module({ imports: [DatabaseModule, CustomerProfileModule] })(TestModule);

const access = { seeFullPhone: true } as StoreAccess;

describe('Customer address book', () => {
  const fixture = new OwnerIsolationFixture();
  const contactId = randomUUID();
  const otherShopContactId = randomUUID();
  let app: INestApplicationContext;
  let addresses: ContactAddressesService;

  const home = {
    label: 'Home',
    addressLine: 'বাড়ি ১২, Mirpur 10',
    district: 'Dhaka',
    bdAreaId: null,
  };

  beforeAll(async () => {
    await fixture.setup();
    app = await NestFactory.createApplicationContext(TestModule, { logger: false });
    addresses = app.get(ContactAddressesService);
    await fixture.connection.pool.query(
      `insert into contacts (id,store_id,name,source,kind) values
         ($1,$2,'রিনা','manual','customer'),($3,$4,'করিম','manual','customer')`,
      [contactId, fixture.a, otherShopContactId, fixture.b],
    );
  });

  afterAll(async () => {
    await app?.close();
    await fixture.connection.pool.query('delete from contacts where store_id=any($1::uuid[])', [
      [fixture.a, fixture.b],
    ]);
    await fixture.close();
  });

  it('makes the first address the default and moves the default on request', async () => {
    const first = await addresses.add(fixture.a, contactId, access, {
      ...home,
      isDefault: false,
    });
    expect(first.isDefault).toBe(true);
    const office = await addresses.add(fixture.a, contactId, access, {
      label: 'Office',
      addressLine: 'Gulshan 2',
      district: 'Dhaka',
      bdAreaId: null,
      isDefault: true,
    });
    const list = await addresses.list(fixture.a, contactId, access);
    expect(list.map((row) => [row.label, row.isDefault])).toEqual([
      ['Home', false],
      ['Office', true],
    ]);
    await addresses.change(fixture.a, { contactId, addressId: first.id }, access, {
      isDefault: true,
    });
    expect(
      (await addresses.list(fixture.a, contactId, access)).map((row) => row.isDefault),
    ).toEqual([true, false]);
    // Removing the default hands it to the address that is left.
    await addresses.remove(fixture.a, contactId, first.id, access);
    expect(await addresses.list(fixture.a, contactId, access)).toMatchObject([
      { id: office.id, isDefault: true },
    ]);
  });

  it('keeps one default when two first addresses are added at once', async () => {
    const fresh = randomUUID();
    await fixture.connection.pool.query(
      "insert into contacts (id,store_id,name,source,kind) values ($1,$2,'নতুন','manual','customer')",
      [fresh, fixture.a],
    );
    await Promise.all(
      ['One', 'Two'].map((label) =>
        addresses.add(fixture.a, fresh, access, { ...home, label, isDefault: true }),
      ),
    );
    const list = await addresses.list(fixture.a, fresh, access);
    expect(list.filter((row) => row.isDefault)).toHaveLength(1);
  });

  it('returns the saved area and its district for the order form', async () => {
    const fresh = randomUUID();
    await fixture.connection.pool.query(
      "insert into contacts (id,store_id,name,source,kind) values ($1,$2,'Rina','manual','customer')",
      [fresh, fixture.a],
    );
    const {
      rows: [area],
    } = await fixture.connection.pool.query<{ id: number; name: string }>(
      "select id,name from bd_areas where kind='district' and name='Dhaka' limit 1",
    );
    if (!area) throw new Error('The Dhaka area fixture is required');
    await addresses.add(fixture.a, fresh, access, { ...home, bdAreaId: area.id });
    expect(await addresses.list(fixture.a, fresh, access)).toMatchObject([
      { area: { id: area.id, name: 'Dhaka', districtId: area.id, districtName: 'Dhaka' } },
    ]);
  });

  it('refuses an unknown area, an eleventh address and another shop’s customer', async () => {
    await expect(
      addresses.add(fixture.a, contactId, access, {
        ...home,
        bdAreaId: 999_999_999,
        isDefault: false,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_ADDRESS_AREA_UNKNOWN' });
    for (let index = 0; index < 9; index++)
      await addresses.add(fixture.a, contactId, access, {
        ...home,
        label: `Home ${index}`,
        isDefault: false,
      });
    await expect(
      addresses.add(fixture.a, contactId, access, { ...home, isDefault: false }),
    ).rejects.toMatchObject({
      code: 'CUSTOMER_ADDRESS_LIMIT',
    });
    await expect(addresses.list(fixture.a, otherShopContactId, access)).rejects.toMatchObject({
      code: 'CONTACT_NOT_FOUND',
    });
    await expect(
      addresses.remove(fixture.a, contactId, randomUUID(), access),
    ).rejects.toMatchObject({ code: 'CUSTOMER_ADDRESS_NOT_FOUND' });
  });

  it('is removed with the customer', async () => {
    await fixture.connection.pool.query('delete from contacts where id=$1', [contactId]);
    const left = await fixture.connection.pool.query(
      'select count(*)::int as total from contact_addresses where contact_id=$1',
      [contactId],
    );
    expect(left.rows[0].total).toBe(0);
  });
});
