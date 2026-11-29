import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { ChannelConnectionsRepository } from './channel-connections.repository';

describe('follower counts on channel connections', () => {
  const fixture = new OwnerIsolationFixture();
  const application = createDatabase(process.env.DATABASE_URL!);

  beforeAll(() => fixture.setup());
  afterAll(async () => {
    await fixture.close();
    await application.pool.end();
  });

  function repository() {
    return new ChannelConnectionsRepository(fixture.tenant, application.db);
  }

  async function connect(storeId: string, kind: string, status = 'active') {
    const id = randomUUID();
    await fixture.connection.pool.query(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name,status,access_token_ciphertext,key_version)
       values($1::uuid,$2,$3,$1::text,'Page',$4,'\\x01',1)`,
      [id, storeId, kind, status],
    );
    return id;
  }

  it('finds stores that have an active Facebook Page or Instagram account, and no others', async () => {
    const page = await connect(fixture.a, 'facebook_page');
    await connect(fixture.b, 'whatsapp');
    const stores = (await repository().storesWithPostingConnections(null)).map(
      (row) => row.storeId,
    );
    expect(stores).toContain(fixture.a);
    expect(stores).not.toContain(fixture.b);
    expect(await repository().activePostingConnectionIds(fixture.a)).toContainEqual({ id: page });
  });

  it('skips a disconnected account', async () => {
    const gone = await connect(fixture.b, 'instagram', 'disconnected');
    expect(await repository().activePostingConnectionIds(fixture.b)).not.toContainEqual({
      id: gone,
    });
  });

  it('saves a count that the list returns, and one store cannot save into another', async () => {
    const id = await connect(fixture.a, 'instagram');
    const now = new Date('2026-11-29T00:00:00Z');
    await repository().saveFollowerCount(fixture.b, id, 5, now);
    expect((await fixture.row('channel_connections', id)).follower_count).toBeNull();
    await repository().saveFollowerCount(fixture.a, id, 1200, now);
    const listed = await repository().list(fixture.a, { limit: 100 });
    expect(listed.find((row) => row.id === id)?.followerCount).toBe(1200);
  });
});
