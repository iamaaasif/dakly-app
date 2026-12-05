import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test('an owner records a Nagad refund and sees the new COD balance', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = fixture.storeIds;
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const orderId = randomUUID();
  const credentialId = randomUUID();
  const intentId = randomUUID();
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);

  try {
    await database.pool.query(
      `insert into orders (id,store_id,number,source,created_by_type,stage,buyer_name,recipient_name,
        recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,advance_paid_poisha,
        manual_advance_paid_poisha,cod_amount_poisha,payment_status)
       values ($1,$2,2408,'manual','user','to_confirm','Rina','Rina','01710000005','Mirpur','Dhaka',600000,600000,0,0,'paid')`,
      [orderId, storeId],
    );
    await database.pool.query(
      `insert into payment_gateway_credentials (id,store_id,gateway,mode,account_label,ciphertext,key_version)
       values ($1,$2,'nagad','live','Nagad fixture','\\x00',1)`,
      [credentialId, storeId],
    );
    await database.pool.query(
      `insert into payment_intents (id,store_id,flow,gateway,purpose,credential_id,order_id,amount_poisha,
         verified_amount_poisha,merchant_reference,gateway_transaction_id,status,expires_at)
       values ($1,$2,'shop','nagad','order_full',$3,$4,600000,600000,$5,$6,'succeeded',now())`,
      [intentId, storeId, credentialId, orderId, intentId, `fake-nagad-${intentId}`],
    );

    await page.setViewportSize({ width: 360, height: 800 });
    await openPage(page, `/orders?selected=${orderId}`);
    const order = page.getByRole('dialog', { name: 'Order #2408' });
    await order.getByRole('button', { name: 'Record refund' }).click();
    const refund = page.getByRole('dialog', { name: 'Record Nagad refund' });
    const amount = refund.getByLabel('Refund amount in taka');
    await amount.fill('5500');
    await expect(refund.getByLabel('Shop owner’s authenticator code')).toBeVisible();
    await refund.screenshot({ path: testInfo.outputPath('order-refund-360.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await refund.screenshot({ path: testInfo.outputPath('order-refund-1440.png') });
    await amount.fill('30');
    await expect(refund.getByLabel('Shop owner’s authenticator code')).toHaveCount(0);
    await refund.getByLabel('Nagad refund reference').fill('browser-refund-1');
    await refund.getByLabel('Reason').fill('Returned through the Nagad panel');
    const recorded = page.waitForResponse(
      (response) => response.url().endsWith('/refunds') && response.request().method() === 'POST',
    );
    await refund.getByRole('button', { name: 'Record refund' }).click();
    expect((await recorded).status()).toBe(201);
    await expect(order.getByText('Refund recorded.', { exact: true })).toBeVisible();
    const balance = await database.pool.query('select cod_amount_poisha from orders where id=$1', [
      orderId,
    ]);
    expect(Number(balance.rows[0]?.cod_amount_poisha)).toBe(3000);
  } finally {
    await database.pool.query('delete from refunds where payment_intent_id=$1', [intentId]);
    await database.pool.query('delete from payment_events where payment_intent_id=$1', [intentId]);
    await database.pool.query('delete from payment_intents where id=$1', [intentId]);
    await database.pool.query('delete from payment_gateway_credentials where id=$1', [
      credentialId,
    ]);
    await database.pool.query('delete from orders where id=$1', [orderId]);
    await database.pool.end();
  }
});
