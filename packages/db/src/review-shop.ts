import { and, eq, ne } from 'drizzle-orm';

import type { createDatabase } from './client';
import { aiAgentSettings } from './schema/ai';
import { users } from './schema/auth';
import { plans, subscriptions } from './schema/billing';
import { channelConnections } from './schema/channels';
import { conversations, messages } from './schema/chats';
import { contactIdentities, contacts } from './schema/contacts';
import { products, productVariants } from './schema/products';
import { stores, storeCounters } from './schema/stores';
import { memberships } from './schema/team';

type Database = ReturnType<typeof createDatabase>['db'];

export type ReviewChatChannel = 'messenger' | 'instagram' | 'whatsapp';

// The customer a seeded chat belongs to. A real Page-scoped id or WhatsApp number lets the
// Human Agent reply reach a test account; a made-up id still shows the chat but the send fails.
export type ReviewChatCustomer = { channel: ReviewChatChannel; externalId: string; name: string };

export type ReviewShopInput = {
  email: string;
  passwordHash: string;
  now: Date;
  customers: ReviewChatCustomer[];
};

export type ReviewShopResult = {
  storeId: string;
  seededChannels: ReviewChatChannel[];
  // Channels with no active connection yet; run the seed again after the Page or number is connected.
  missingConnections: ReviewChatChannel[];
};

export const reviewShopSlug = 'dakly-review-shop';

const customerQuestion = 'Hi, is the review shirt still available in your shop?';
const DAY = 24 * 60 * 60 * 1000;
// Meta allows a Human Agent reply for seven days. Three days old is past the 24 hour window and
// leaves four days to record.
const CHAT_AGE_DAYS = 3;

const connectionKind = {
  messenger: 'facebook_page',
  instagram: 'instagram',
  whatsapp: 'whatsapp',
} as const;

export async function seedReviewShop(
  db: Database,
  input: ReviewShopInput,
): Promise<ReviewShopResult> {
  return db.transaction(async (tx) => {
    const ownerId = await upsertOwner(tx, input);
    const storeId = await upsertStore(tx, ownerId, input.now);
    await seedCatalogue(tx, storeId);

    const seededChannels: ReviewChatChannel[] = [];
    const missingConnections: ReviewChatChannel[] = [];
    for (const customer of input.customers) {
      const [connection] = await tx
        .select({ id: channelConnections.id })
        .from(channelConnections)
        .where(
          and(
            eq(channelConnections.storeId, storeId),
            eq(channelConnections.kind, connectionKind[customer.channel]),
            ne(channelConnections.status, 'disconnected'),
          ),
        );
      if (!connection) {
        missingConnections.push(customer.channel);
        continue;
      }
      await seedOldChat(tx, { storeId, connectionId: connection.id, customer, now: input.now });
      seededChannels.push(customer.channel);
    }
    return { storeId, seededChannels, missingConnections };
  });
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

async function upsertOwner(tx: Transaction, input: ReviewShopInput): Promise<string> {
  const fields = {
    name: 'Dakly Review Owner',
    email: input.email,
    emailVerifiedAt: input.now,
    passwordHash: input.passwordHash,
    termsVersion: 'review',
    termsAcceptedAt: input.now,
    isDisabled: false,
  };
  const [existing] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email));
  if (existing) {
    await tx.update(users).set(fields).where(eq(users.id, existing.id));
    return existing.id;
  }
  const [created] = await tx.insert(users).values(fields).returning({ id: users.id });
  return created!.id;
}

async function upsertStore(tx: Transaction, ownerId: string, now: Date): Promise<string> {
  const [existing] = await tx
    .select({ id: stores.id })
    .from(stores)
    .where(eq(stores.slug, reviewShopSlug));
  if (existing) return existing.id;

  const [plan] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.code, 'growth'));
  if (!plan) throw new Error('The growth plan is missing; run the plan seed first');

  const [store] = await tx
    .insert(stores)
    .values({
      name: 'Dakly Review Shop',
      slug: reviewShopSlug,
      district: 'Dhaka',
      howYouSell: ['social_media'],
      extensions: ['chats', 'sales', 'social_auto_post'],
    })
    .returning({ id: stores.id });
  const storeId = store!.id;
  await tx.insert(memberships).values({
    storeId,
    userId: ownerId,
    builtInRole: 'owner',
    status: 'active',
    joinedAt: now,
  });
  await tx.insert(storeCounters).values({ storeId });
  await tx.insert(aiAgentSettings).values({ storeId });
  // A paid year, not a trial, so the shop never locks while Meta reviews it.
  await tx.insert(subscriptions).values({
    storeId,
    planId: plan.id,
    status: 'active',
    currentPeriodPricePoisha: 0,
    currentPeriodStart: now,
    currentPeriodEnd: new Date(now.getTime() + 365 * DAY),
  });
  return storeId;
}

async function seedCatalogue(tx: Transaction, storeId: string): Promise<void> {
  const [existing] = await tx
    .select({ id: products.id })
    .from(products)
    .where(eq(products.storeId, storeId));
  if (existing) return;
  const [product] = await tx
    .insert(products)
    .values({ storeId, name: 'Review Cotton Shirt', aliases: ['shirt'], pricePoisha: 120_000 })
    .returning({ id: products.id });
  await tx.insert(productVariants).values({
    storeId,
    productId: product!.id,
    title: 'Default',
    isDefault: true,
    costPoisha: 80_000,
    onHand: 20,
  });
}

type OldChat = {
  storeId: string;
  connectionId: string;
  customer: ReviewChatCustomer;
  now: Date;
};

// Re-running moves the same chat back to three days old, so the seven day window never runs out.
async function seedOldChat(tx: Transaction, chat: OldChat): Promise<void> {
  const { storeId, connectionId, customer, now } = chat;
  const lastInboundAt = new Date(now.getTime() - CHAT_AGE_DAYS * DAY);
  const { contactId, identityId } = await findOrCreateContact(tx, chat);

  const values = {
    storeId,
    contactId,
    channelConnectionId: connectionId,
    channel: customer.channel,
    status: 'open',
    responder: 'human',
    lastInboundAt,
    lastMessageAt: lastInboundAt,
    lastMessagePreview: customerQuestion,
    windowExpiresAt: new Date(lastInboundAt.getTime() + DAY),
    unreadCount: 1,
  } as const;
  const [existing] = await tx
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.channelConnectionId, connectionId),
        eq(conversations.contactId, contactId),
      ),
    );
  if (existing) {
    await tx.update(conversations).set(values).where(eq(conversations.id, existing.id));
    await tx
      .update(messages)
      .set({ createdAt: lastInboundAt, sentAt: lastInboundAt })
      .where(eq(messages.conversationId, existing.id));
    return;
  }
  const [conversation] = await tx
    .insert(conversations)
    .values(values)
    .returning({ id: conversations.id });
  await tx.insert(messages).values({
    storeId,
    conversationId: conversation!.id,
    direction: 'in',
    authorType: 'customer',
    senderIdentityId: identityId,
    kind: 'text',
    body: customerQuestion,
    status: 'received',
    sentAt: lastInboundAt,
    createdAt: lastInboundAt,
  });
}

async function findOrCreateContact(
  tx: Transaction,
  { storeId, connectionId, customer }: OldChat,
): Promise<{ contactId: string; identityId: string }> {
  const [identity] = await tx
    .select({ id: contactIdentities.id, contactId: contactIdentities.contactId })
    .from(contactIdentities)
    .where(
      and(
        eq(contactIdentities.channelConnectionId, connectionId),
        eq(contactIdentities.externalId, customer.externalId),
      ),
    );
  if (identity) return { contactId: identity.contactId, identityId: identity.id };

  const [contact] = await tx
    .insert(contacts)
    .values({ storeId, name: customer.name, source: customer.channel, kind: 'lead' })
    .returning({ id: contacts.id });
  const [created] = await tx
    .insert(contactIdentities)
    .values({
      storeId,
      contactId: contact!.id,
      channelConnectionId: connectionId,
      channel: customer.channel,
      externalId: customer.externalId,
      profileName: customer.name,
    })
    .returning({ id: contactIdentities.id });
  return { contactId: contact!.id, identityId: created!.id };
}
