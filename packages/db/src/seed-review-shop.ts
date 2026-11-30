import { hash, argon2id } from 'argon2';

import { emailSchema, passwordSchema } from '@dakly/contracts/auth';

import { createDatabase } from './client';
import { seedReviewShop, type ReviewChatChannel, type ReviewChatCustomer } from './review-shop';

// Prepares the shop Meta App Review testers sign in to. Run it with DATABASE_ADMIN_URL after the
// shop's Page or WhatsApp number is connected, and again before each recording.
// REVIEW_CHAT_CUSTOMERS is a comma list such as "messenger:<page scoped id>,whatsapp:8801700000000".
const channels: ReviewChatChannel[] = ['messenger', 'instagram', 'whatsapp'];

function parseCustomers(value: string | undefined): ReviewChatCustomer[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [channel, externalId] = entry.split(':');
      const match = channels.find((known) => known === channel);
      if (!match || !externalId) throw new Error(`Bad REVIEW_CHAT_CUSTOMERS entry: ${entry}`);
      return { channel: match, externalId, name: 'Review Customer' };
    });
}

async function run(): Promise<void> {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error('DATABASE_ADMIN_URL is not set');
  const email = emailSchema.parse(process.env.REVIEW_SHOP_EMAIL);
  const password = passwordSchema.parse(process.env.REVIEW_SHOP_PASSWORD);
  const customers = parseCustomers(process.env.REVIEW_CHAT_CUSTOMERS);

  const { db, pool } = createDatabase(url);
  try {
    const result = await seedReviewShop(db, {
      email,
      // Same argon2id call as the API's password service, so sign-in verifies it.
      passwordHash: await hash(password, { type: argon2id }),
      now: new Date(),
      customers,
    });
    console.log(`Review shop ${result.storeId} ready for ${email}`);
    console.log(`Old chats seeded: ${result.seededChannels.join(', ') || 'none'}`);
    if (result.missingConnections.length > 0) {
      console.log(`No active connection yet for: ${result.missingConnections.join(', ')}`);
    }
  } finally {
    await pool.end();
  }
}

void run();
