import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

const evidence = resolve(process.cwd(), '../../docs/design/evidence/pol-5');
const phase = process.env.POL5_PHASE ?? 'after';

// Fingertip size from the accessibility rules; icon-only controls are the usual offenders.
async function smallTargets(page: Page) {
  return page.evaluate(() => {
    // A pseudo-element hit area counts, as it does for the 20 px checkbox and the switch.
    const reaches = (element: Element) => {
      const hitArea = getComputedStyle(element, '::after');
      return (
        hitArea.position === 'absolute' &&
        parseFloat(hitArea.height) >= 44 &&
        parseFloat(hitArea.width) >= 44
      );
    };
    const exempt = (element: Element) =>
      element.getAttribute('role') === 'checkbox' ||
      (element instanceof HTMLInputElement && ['checkbox', 'radio', 'file'].includes(element.type));
    const describe = (element: HTMLElement) => {
      const box = element.getBoundingClientRect();
      const name = element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 30);
      return `${element.tagName} ${Math.round(box.width)}x${Math.round(box.height)} ${name ?? ''}`;
    };
    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        'button, [role="tab"], input:not([type="hidden"]), select',
      ),
    ];
    return controls
      .filter((element) => {
        const box = element.getBoundingClientRect();
        const small = box.height < 43.5 || box.width < 43.5;
        return box.width > 1 && small && !exempt(element) && !reaches(element);
      })
      .map(describe);
  });
}

async function capture(
  page: Page,
  screen: readonly [string, string],
  report: Record<string, string[]>,
) {
  const [name, path] = screen;
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await page.screenshot({
      path: resolve(evidence, `${name}-${phase}-${width}.png`),
      animations: 'disabled',
    });
    if (width === 360) {
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth, `${name} scrolls sideways`).toBeLessThanOrEqual(width);
      report[name] = await smallTargets(page);
    }
  }
}

test('chats, orders and products fit a 360 px phone with fingertip-sized controls', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string; storeIds: string[] };
  const storeId = fixture.storeIds[0]!;
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const productId = randomUUID();
  const variantId = `0${randomUUID().slice(1)}`;
  const orderId = randomUUID();
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  try {
    const current = await context.request.get('/api/me/context');
    const { contextTag } = await current.json();
    const selected = await context.request.post('/api/me/active-store', {
      data: { storeId },
      headers: { Origin: baseURL!, 'X-Session-Context': contextTag },
    });
    expect(selected.status()).toBe(204);
    await database.pool.query(
      'insert into products (id,store_id,name,price_poisha,is_stock_tracked) values ($1,$2,$3,125000,true)',
      [productId, storeId, 'Cotton Panjabi'],
    );
    await database.pool.query(
      `insert into product_variants (id,store_id,product_id,title,on_hand,reserved)
       values ($1,$2,$3,'M',5,1)`,
      [variantId, storeId, productId],
    );
    await database.pool.query(
      `insert into orders (id,store_id,number,source,created_by_type,stage,buyer_name,recipient_name,
        recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
        delivery_charge_poisha,cod_amount_poisha,created_at)
        values ($1,$2,1050,'manual','user','to_pack','Karim Ahmed','Karim Ahmed',
          '01701000015','House 14, Mirpur','Dhaka',125000,6000,131000,now() - interval '3 hours')`,
      [orderId, storeId],
    );
    await database.pool.query(
      `insert into order_items (id,store_id,order_id,variant_id,product_name,variant_title,quantity,
        unit_price_poisha,is_stock_tracked)
        values ($1,$2,$3,$4,'Cotton Panjabi','M',1,125000,true)`,
      [randomUUID(), storeId, orderId, variantId],
    );
    await mkdir(evidence, { recursive: true });
    const screens = [
      ['chats', '/chats'],
      ['orders', '/orders'],
      ['order-new', '/orders/new'],
      ['order-detail', `/orders/${orderId}`],
      ['products', '/products'],
      ['product-new', '/products/new'],
      ['product-edit', `/products/${productId}`],
    ] as const;
    const report: Record<string, string[]> = {};
    for (const screen of screens) await capture(page, screen, report);
    expect(report).toEqual(Object.fromEntries(screens.map(([name]) => [name, []])));
  } finally {
    await database.pool.query('delete from orders where id = $1', [orderId]);
    await database.pool.query('delete from product_variants where product_id = $1', [productId]);
    await database.pool.query('delete from products where id = $1', [productId]);
    await database.pool.end();
  }
});
