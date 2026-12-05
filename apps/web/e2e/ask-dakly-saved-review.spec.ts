import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

for (const stale of [false, true]) {
  test(`${stale ? 'rejects stale' : 'applies'} saved product changes from the private conversation`, async ({
    page,
    context,
    baseURL,
  }) => {
    const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
      token: string;
      storeIds: [string, string];
    };
    const [storeId] = storeIds;
    const threadId = randomUUID();
    const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
    const productReview = [
      {
        productId: randomUUID(),
        name: 'ঢাকাই জামদানি',
        version: 4,
        price: { before: 120000, after: 110000 },
        stock: { variantId: randomUUID(), before: 12, reserved: 3, after: 10 },
      },
    ];
    const { productId, stock } = productReview[0]!;
    try {
      await database.pool.query(
        "insert into products(id,store_id,name,price_poisha,version) values($1,$2,'ঢাকাই জামদানি',120000,4)",
        [productId, storeId],
      );
      await database.pool.query(
        "insert into product_variants(id,store_id,product_id,title,on_hand,reserved,is_default) values($1,$2,$3,'Default',12,3,true)",
        [stock.variantId, storeId, productId],
      );
      await database.pool.query(
        `insert into assistant_messages (id,store_id,user_id,thread_id,role,content,data_used)
       select gen_random_uuid(),store_id,user_id,$2,entry.role,entry.content,entry.metadata
       from memberships join (values ('user','জামদানির দাম ও স্টক বদলান','{}'::jsonb),
         ('assistant','পরিবর্তন দেখে নিন।',$3::jsonb)) entry(role,content,metadata)
       on true where store_id=$1 and built_in_role='owner' and status='active'`,
        [storeId, threadId, JSON.stringify({ sources: ['Your products'], productReview })],
      );
      await context.addCookies([
        { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
      ]);
      const selected = await context.request.post('/api/me/active-store', {
        data: { storeId },
        headers: { Origin: baseURL! },
      });
      expect(selected.status()).toBe(204);
      await openPage(page, `/ask-dakly?thread=${threadId}`);
      const action = page.getByRole('button', { name: 'View proposed changes' });
      await expect(action).toBeVisible();
      await page.reload();
      await action.click();
      const review = page.getByRole('dialog', { name: 'Proposed product changes' });
      await expect(review.getByText('ঢাকাই জামদানি')).toBeVisible();
      await expect(review.getByText('৳1,200 to ৳1,100')).toBeVisible();
      await expect(review.getByText('12 to 10')).toBeVisible();
      const apply = review.getByRole('button', { name: 'Apply' });
      await expect(apply).toBeDisabled();
      await review.getByLabel('Reason for the stock change').selectOption('Recount');
      if (stale)
        await database.pool.query(
          'update product_variants set reserved=4 where store_id=$1 and id=$2',
          [storeId, stock.variantId],
        );
      else await captureReview(page);

      await apply.click();
      if (stale) {
        await expect(review.getByRole('alert')).toHaveText(
          'A product changed since this proposal. Ask Dakly for a new proposal.',
        );
        await expect(apply).toBeDisabled();
      } else {
        await expect(review.getByRole('status')).toHaveText('Product changes applied.');
      }
      const { rows } = await database.pool.query(
        `select p.price_poisha::int as price, v.on_hand, v.reserved
       from products p join product_variants v on v.store_id=p.store_id and v.product_id=p.id
       where p.store_id=$1 and p.id=$2`,
        [storeId, productId],
      );
      expect(rows).toEqual(
        stale
          ? [{ price: 120000, on_hand: 12, reserved: 4 }]
          : [{ price: 110000, on_hand: 10, reserved: 3 }],
      );
    } finally {
      await database.pool.query(
        'delete from assistant_messages where store_id=$1 and thread_id=$2',
        [storeId, threadId],
      );
      await database.pool.query(
        'delete from product_bulk_edits where store_id=$1 and changes @> $2::jsonb',
        [storeId, JSON.stringify([{ productId }])],
      );
      await database.pool.query('delete from stock_movements where store_id=$1 and variant_id=$2', [
        storeId,
        stock.variantId,
      ]);
      await database.pool.query(
        'delete from product_variants where store_id=$1 and product_id=$2',
        [storeId, productId],
      );
      await database.pool.query('delete from products where store_id=$1 and id=$2', [
        storeId,
        productId,
      ]);
      await database.pool.end();
    }
  });
}

async function captureReview(page: Page) {
  const evidence = 'e2e-artifacts/home-6-saved-apply';
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${evidence}/saved-apply-${width}.png`, animations: 'disabled' });
  }
}
