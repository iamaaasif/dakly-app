import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { CampaignSendingRepository } from './campaign-sending.repository';

describe('whatsapp failures Meta reports after accepting a campaign message (Postgres)', () => {
  const f = new OwnerIsolationFixture();
  const repository = new CampaignSendingRepository(f.tenant, f.connection.db);
  const campaignId = randomUUID();
  const contacts = Array.from({ length: 3 }, () => randomUUID());

  async function recipient(contact: string, status: string, providerMessageId: string) {
    await f.connection.pool.query(
      `insert into campaign_recipients(id,store_id,campaign_id,contact_id,status,provider_message_id,sent_at)
       values($1,$2,$3,$4,$5,$6,now())`,
      [randomUUID(), f.a, campaignId, contact, status, providerMessageId],
    );
  }

  async function row(providerMessageId: string) {
    const { rows } = await f.connection.pool.query(
      'select status, error_code, failed_at from campaign_recipients where provider_message_id=$1',
      [providerMessageId],
    );
    return rows[0] as { status: string; error_code: string | null; failed_at: Date | null };
  }

  beforeAll(async () => {
    await f.setup();
    await f.connection.pool.query(
      "insert into campaigns(id,store_id,name,channel,content,status) values($1,$2,'অফার','sms','{}','sent')",
      [campaignId, f.a],
    );
    for (const contact of contacts)
      await f.connection.pool.query(
        "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা','manual','customer')",
        [contact, f.a],
      );
    await recipient(contacts[0]!, 'delivered', 'wamid.A');
    await recipient(contacts[1]!, 'sent', 'wamid.B');
  });

  afterAll(async () => {
    await f.connection.pool.query('delete from campaign_recipients where store_id=$1', [f.a]);
    await f.close();
  });

  it('marks the accepted recipient failed with the reason and names its campaign', async () => {
    const failedAt = new Date('2026-12-01T10:00:00Z');

    expect(await repository.failAccepted(f.a, 'wamid.A', 'meta_user_limit', failedAt)).toBe(
      campaignId,
    );

    expect(await row('wamid.A')).toEqual({
      status: 'failed',
      error_code: 'meta_user_limit',
      failed_at: failedAt,
    });
    expect(await row('wamid.B')).toMatchObject({ status: 'sent', error_code: null });
  });

  it('changes nothing for another shop, an unknown message or one already failed', async () => {
    const at = new Date();
    expect(await repository.failAccepted(f.b, 'wamid.B', 'recipient_unreachable', at)).toBe(
      undefined,
    );
    expect(await repository.failAccepted(f.a, 'wamid.none', 'recipient_unreachable', at)).toBe(
      undefined,
    );
    expect(await repository.failAccepted(f.a, 'wamid.A', 'recipient_unreachable', at)).toBe(
      undefined,
    );
    expect(await row('wamid.A')).toMatchObject({ error_code: 'meta_user_limit' });
  });

  it('holds a person Meta limited for a day and lets them through after', async () => {
    const failedAt = new Date('2026-12-01T10:00:00Z');
    const within = new Date(failedAt.getTime() - 60_000);
    const after = new Date(failedAt.getTime() + 60_000);

    expect(await repository.hasRecentMarketingLimit(f.a, contacts[0]!, within)).toBe(true);
    expect(await repository.hasRecentMarketingLimit(f.a, contacts[0]!, after)).toBe(false);
    expect(await repository.hasRecentMarketingLimit(f.a, contacts[1]!, within)).toBe(false);
    expect(await repository.hasRecentMarketingLimit(f.b, contacts[0]!, within)).toBe(false);
  });
});
