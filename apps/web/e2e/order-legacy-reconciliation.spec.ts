import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test('an owner waits for a legacy Nagad receipt and reconciles the recorded advance', async ({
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
       values ($1,$2,2409,'manual','user','to_confirm','Rina','Rina','01710000005','Mirpur','Dhaka',381000,6000,null,375000,'advance_paid')`,
      [orderId, storeId],
    );
    await database.pool.query(
      `insert into payment_gateway_credentials (id,store_id,gateway,mode,account_label,ciphertext,key_version)
       values ($1,$2,'nagad','live','Nagad fixture','\\x00',1)`,
      [credentialId, storeId],
    );
    await database.pool.query(
      `insert into payment_intents (id,store_id,flow,gateway,purpose,credential_id,order_id,amount_poisha,
         merchant_reference,gateway_payment_id,status,expires_at)
       values ($1,$2,'shop','nagad','order_advance',$3,$4,6000,$5,$6,'pending',now()+interval '1 hour')`,
      [intentId, storeId, credentialId, orderId, intentId, `gateway-${intentId}`],
    );

    await page.setViewportSize({ width: 360, height: 800 });
    await openPage(page, `/orders?selected=${orderId}`);
    const order = page.getByRole('dialog', { name: 'Order #2409' });
    const advance = order.getByRole('region', { name: 'Earlier advance' });
    await expect(advance.getByText('Waiting for Nagad verification')).toBeVisible();
    await expect(advance.getByRole('button', { name: 'Review advance' })).toHaveCount(0);
    await advance.screenshot({ path: testInfo.outputPath('legacy-advance-waiting-360.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await advance.screenshot({ path: testInfo.outputPath('legacy-advance-waiting-1440.png') });

    // The fixture simulates a durable verifier result. It never calls Nagad.
    await database.pool.query(
      `update payment_intents set status='succeeded',gateway_transaction_id=$2,
       verified_amount_poisha=amount_poisha,succeeded_at=now() where id=$1`,
      [intentId, `receipt-${intentId}`],
    );
    await advance.getByRole('button', { name: 'Request Nagad check' }).click();
    await advance.getByRole('button', { name: 'Review advance' }).click();
    const review = page.getByRole('dialog', { name: 'Reconcile an earlier advance' });
    await expect(review.getByText('Verified Nagad advance')).toBeVisible();
    await expect(review.getByText('৳60', { exact: true })).toBeVisible();
    await review.getByLabel('Original manual advance in taka').fill('৩০.২৫');
    await review.getByLabel('Original record reference').fill('রসিদ-২৪০৯');
    await review.screenshot({ path: testInfo.outputPath('legacy-advance-review-1440.png') });
    await page.setViewportSize({ width: 360, height: 800 });
    await review.screenshot({ path: testInfo.outputPath('legacy-advance-review-360.png') });
    await review.getByRole('button', { name: 'Save advance breakdown' }).click();
    await expect(order.getByText('Advance breakdown saved.')).toBeVisible();
    const {
      rows: [saved],
    } = await database.pool.query(
      `select manual_advance_paid_poisha::integer as manual, advance_paid_poisha::integer as advance,
       cod_amount_poisha::integer as cod from orders where id=$1`,
      [orderId],
    );
    expect(saved).toEqual({ manual: 3025, advance: 9025, cod: 371975 });
    const {
      rows: [audit],
    } = await database.pool.query(
      "select reason from audit_log where entity_id=$1 and action='order.advance_reconciled'",
      [orderId],
    );
    expect(audit).toEqual({ reason: 'Original advance record রসিদ-২৪০৯' });
  } finally {
    await database.pool.query('delete from audit_log where store_id=$1 and entity_id=$2', [
      storeId,
      orderId,
    ]);
    await database.pool.query('delete from payment_events where payment_intent_id=$1', [intentId]);
    await database.pool.query('delete from payment_intents where id=$1', [intentId]);
    await database.pool.query('delete from payment_gateway_credentials where id=$1', [
      credentialId,
    ]);
    await database.pool.query('delete from orders where id=$1', [orderId]);
    await database.pool.end();
  }
});
