import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { WebsiteChannelRepository } from './website-channel.repository';
import { generateSiteKey, hashSiteKey } from './website-site-key';

describe('website channel storage', () => {
  const fixture = new OwnerIsolationFixture();
  const application = createDatabase(process.env.DATABASE_URL!);

  beforeAll(() => fixture.setup());
  afterAll(async () => {
    await fixture.close();
    await application.pool.end();
  });

  const repository = () => new WebsiteChannelRepository(fixture.tenant, application.db);
  const now = new Date('2026-11-29T00:00:00Z');
  const add = (storeId: string, keyHash: string) =>
    repository().insert(storeId, { keyHash, settings: {}, userId: null, now });

  it('resolves a key to its own store only, and a rotated key stops working', async () => {
    const keyA = hashSiteKey(generateSiteKey());
    const keyB = hashSiteKey(generateSiteKey());
    await add(fixture.a, keyA);
    await add(fixture.b, keyB);
    expect(await repository().findStoreIdByKeyHash(keyA)).toBe(fixture.a);
    expect(await repository().findStoreIdByKeyHash(keyB)).toBe(fixture.b);
    expect(await repository().findByKeyHash(fixture.a, keyB)).toBeUndefined();

    const rotated = hashSiteKey(generateSiteKey());
    await repository().update(fixture.a, { settings: {}, keyHash: rotated }, now);
    expect(await repository().findStoreIdByKeyHash(keyA)).toBeNull();
    expect(await repository().findStoreIdByKeyHash(rotated)).toBe(fixture.a);
  });

  it('allows one website chat per shop and an unknown key finds nothing', async () => {
    expect(await add(fixture.a, hashSiteKey(randomUUID()))).toBeUndefined();
    expect(await repository().findStoreIdByKeyHash(hashSiteKey('nope'))).toBeNull();
  });

  it('lets a shop set up a new chat after disconnecting the old one', async () => {
    const found = await repository().find(fixture.b);
    await fixture.connection.pool.query(
      `update channel_connections set status='disconnected' where id=$1`,
      [found!.id],
    );
    expect(await repository().find(fixture.b)).toBeUndefined();
    expect(await add(fixture.b, hashSiteKey(randomUUID()))).toBeDefined();
  });
});
