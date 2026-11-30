import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabase } from './client';
import { reviewShopSlug, seedReviewShop } from './review-shop';
import { users } from './schema/auth';
import { plans } from './schema/billing';
import { channelConnections } from './schema/channels';
import { conversations } from './schema/chats';
import { stores } from './schema/stores';

const DAY = 24 * 60 * 60 * 1000;

describe('Review shop seed (Postgres)', () => {
  const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const email = `review-${Date.now()}@example.test`;

  afterAll(async () => {
    await admin.pool.end();
  });

  it('creates a shop an owner can sign in to and an old chat inside the Human Agent window', async () => {
    const [growth] = await admin.db
      .select({ id: plans.id })
      .from(plans)
      .where(eq(plans.code, 'growth'));
    expect(growth, 'plans must be seeded').toBeDefined();
    const passwordHash = '$argon2id$test-hash';
    const now = new Date();

    const first = await seedReviewShop(admin.db, { email, passwordHash, now, customers: [] });
    await admin.db.insert(channelConnections).values({
      storeId: first.storeId,
      kind: 'facebook_page',
      externalAccountId: `page-${Date.now()}`,
      displayName: 'Dakly Review Shop',
    });
    const customers = [
      { channel: 'messenger', externalId: 'psid-1', name: 'Review Customer' },
      { channel: 'whatsapp', externalId: '8801700000000', name: 'Review Customer' },
    ] as const;
    const second = await seedReviewShop(admin.db, {
      email,
      passwordHash,
      now,
      customers: [...customers],
    });
    const third = await seedReviewShop(admin.db, {
      email,
      passwordHash,
      now,
      customers: [...customers],
    });

    expect(second.storeId).toBe(first.storeId);
    expect(third.storeId).toBe(first.storeId);
    expect(second.seededChannels).toEqual(['messenger']);
    expect(second.missingConnections).toEqual(['whatsapp']);

    const [owner] = await admin.db.select().from(users).where(eq(users.email, email));
    expect(owner?.passwordHash).toBe(passwordHash);
    expect(owner?.emailVerifiedAt).not.toBeNull();

    const chats = await admin.db
      .select()
      .from(conversations)
      .where(eq(conversations.storeId, first.storeId));
    expect(chats).toHaveLength(1);
    const age = now.getTime() - chats[0]!.lastInboundAt!.getTime();
    expect(age).toBeGreaterThan(DAY);
    expect(age).toBeLessThan(7 * DAY);
    expect(chats[0]!.windowExpiresAt!.getTime()).toBeLessThan(now.getTime());

    const [store] = await admin.db
      .select({ slug: stores.slug })
      .from(stores)
      .where(eq(stores.id, first.storeId));
    expect(store?.slug).toBe(reviewShopSlug);
  });
});
