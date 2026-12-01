import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { CampaignEngagementRepository } from './campaign-engagement.repository';

describe('campaign engagement slots', () => {
  const f = new OwnerIsolationFixture();
  const repository = new CampaignEngagementRepository(f.tenant);
  const since = new Date('2026-08-01T00:00:00Z');

  beforeAll(async () => {
    await f.setup();
    const [sms, messenger, other, old] = Array.from({ length: 4 }, () => randomUUID());
    const [contact, second, strangerContact] = Array.from({ length: 3 }, () => randomUUID());
    for (const [id, store] of [
      [contact, f.a],
      [second, f.a],
      [strangerContact, f.b],
    ])
      await f.connection.pool.query(
        "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা','manual','customer')",
        [id, store],
      );
    for (const [id, store, channel, startedAt] of [
      [sms, f.a, 'sms', '2026-11-01T00:00:00Z'],
      [messenger, f.a, 'messenger', '2026-11-01T00:00:00Z'],
      [other, f.b, 'sms', '2026-11-01T00:00:00Z'],
      [old, f.a, 'sms', '2026-01-01T00:00:00Z'],
    ])
      await f.connection.pool.query(
        "insert into campaigns(id,store_id,name,channel,content,started_at) values($1,$2,'অফার',$3,'{}',$4)",
        [id, store, channel, startedAt],
      );
    const receipts = [
      [f.a, sms, contact, '2026-11-06T13:10:00Z'],
      [f.a, sms, second, '2026-11-06T13:50:00Z'],
      [f.a, messenger, contact, '2026-11-06T05:00:00Z'],
      [f.b, other, strangerContact, '2026-11-06T13:10:00Z'],
      [f.a, old, contact, '2026-01-02T13:10:00Z'],
    ];
    for (const [store, campaign, who, deliveredAt] of receipts)
      await f.connection.pool.query(
        `insert into campaign_recipients(id,store_id,campaign_id,contact_id,status,delivered_at)
         values($1,$2,$3,$4,'sent',$5)`,
        [randomUUID(), store, campaign, who, deliveredAt],
      );
  });

  afterAll(async () => {
    await f.connection.pool.query(
      'delete from campaign_recipients where store_id=any($1::uuid[])',
      [[f.a, f.b]],
    );
    await f.close();
  });

  it('counts a channel by the shop-local weekday and hour, leaving out other stores and old campaigns', async () => {
    // 13:10Z on Friday 6 November is 19:10 in Dhaka.
    expect(await repository.slots(f.a, 'sms', 'delivered', since)).toEqual([
      { weekday: 5, hour: 19, events: 2 },
    ]);
    expect(await repository.slots(f.a, 'messenger', 'delivered', since)).toEqual([
      { weekday: 5, hour: 11, events: 1 },
    ]);
  });

  it('counts nothing when no receipt of that kind exists', async () => {
    expect(await repository.slots(f.a, 'sms', 'read', since)).toEqual([]);
  });
});
