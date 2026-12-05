import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('a WhatsApp chat past 24 hours offers an approved template instead of a text box', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = fixture.storeIds;
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const [connectionId, contactId, conversationId, identityId] = Array.from(
    { length: 4 },
    randomUUID,
  );
  const dir = resolve('e2e-artifacts/chn-15-whatsapp-template-restart');
  await mkdir(dir, { recursive: true });
  try {
    await database.pool.query(
      "update stores set extensions = array['sales', 'chats', 'social_auto_post', 'physical_shop'] where id = $1",
      [storeId],
    );
    await database.pool.query(
      `insert into channel_connections (id, store_id, kind, external_account_id, display_name)
       values ($1::uuid, $2, 'whatsapp', $1::text, 'Dhaka Threads')`,
      [connectionId, storeId],
    );
    await database.pool.query(
      "insert into contacts (id, store_id, name, source, kind) values ($1, $2, 'Habib Rahman', 'whatsapp', 'chat_only')",
      [contactId, storeId],
    );
    await database.pool.query(
      `insert into conversations (id, store_id, contact_id, channel_connection_id, channel, status,
         responder, unread_count, last_message_at, last_message_preview, last_inbound_at, window_expires_at)
       values ($1, $2, $3, $4, 'whatsapp', 'open', 'human', 1, now() - interval '30 hours',
         'Kurti ta ache?', now() - interval '54 hours', now() - interval '30 hours')`,
      [conversationId, storeId, contactId, connectionId],
    );
    await database.pool.query(
      `insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id)
       values ($1::uuid, $2, $3, $4, 'whatsapp', '8801711111111')`,
      [identityId, storeId, contactId, connectionId],
    );
    await database.pool.query(
      `insert into messages (id, store_id, conversation_id, direction, author_type, kind, body, status,
         sender_identity_id, created_at)
       values ($1, $2, $3, 'in', 'customer', 'text', 'Kurti ta ache? M size lagbe', 'received', $4,
         now() - interval '54 hours')`,
      [randomUUID(), storeId, conversationId, identityId],
    );
    await database.pool.query(
      `insert into whatsapp_templates (id, store_id, channel_connection_id, name, language, category,
         components, meta_template_id, status)
       values ($1, $2, $3, 'order_reply', 'bn', 'utility', $4::jsonb, 'meta-1', 'approved')`,
      [
        randomUUID(),
        storeId,
        connectionId,
        JSON.stringify({
          headerText: null,
          hasMediaHeader: false,
          body: 'আসসালামু আলাইকুম {{1}}, আপনার মেসেজের উত্তর দিতে আমরা প্রস্তুত। উত্তর দিয়ে চ্যাট চালিয়ে যান।',
          bodyExamples: ['রিনা'],
          footer: null,
          buttons: [],
        }),
      ],
    );
    await context.addCookies([
      {
        name: 'dakly_session',
        value: fixture.token,
        url: baseURL!,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    expect(
      (
        await context.request.post('/api/me/active-store', {
          headers: { Origin: baseURL! },
          data: { storeId },
        })
      ).status(),
    ).toBe(204);

    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await openPage(page, `/chats?chat=${conversationId}`);
      await expect(page.getByText('Window over')).toBeVisible();
      await expect(page.getByLabel('Write a reply')).toBeHidden();
      await page.getByRole('combobox', { name: 'Template' }).click();
      await page.getByRole('option', { name: 'order_reply' }).click();
      await page.getByLabel('Variable {{1}}').fill('হাবিব');
      await expect(page.getByText('আসসালামু আলাইকুম হাবিব,')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Send template' })).toBeEnabled();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await page.screenshot({ path: resolve(dir, `template-panel-${width}.png`) });
    }
  } finally {
    await database.pool.query('delete from whatsapp_templates where store_id = $1', [storeId]);
    await database.pool.query('delete from messages where store_id = $1', [storeId]);
    await database.pool.query('delete from contact_identities where store_id = $1', [storeId]);
    await database.pool.query('delete from conversations where store_id = $1', [storeId]);
    await database.pool.query('delete from contacts where id = $1', [contactId]);
    await database.pool.query('delete from channel_connections where id = $1', [connectionId]);
    await database.pool.end();
  }
});
