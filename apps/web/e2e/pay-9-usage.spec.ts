import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

test('shows AI credits used and what they went on, grouped by billing category', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const [shop] = fixture.storeIds;
  const query = (sql: string, values: unknown[]) => database.pool.query(sql, values);
  const plan = randomUUID();
  try {
    await query(
      "insert into plans(id,code,name,monthly_price_poisha,yearly_price_poisha,limits,is_public) values($1::uuid,$1::text,'Usage page',0,0,$2,false)",
      [
        plan,
        { customers: 2000, seats: 2, ai_conversation: 10, ai_content: 5, ai_ask: 5, ai_scan: 5 },
      ],
    );
    await query(
      "insert into subscriptions(id,store_id,plan_id,status,current_period_price_poisha,current_period_start,current_period_end) values(gen_random_uuid(),$1,$2,'active',0,now() - interval '3 days',now() + interval '27 days')",
      [shop, plan],
    );
    for (const reference of [
      'ai-window:e2e-c1:2026-11-20T04:00:00Z',
      'ai-window:e2e-c2:2026-11-21T04:00:00Z',
      'ai-window:e2e-c3:2026-11-22T04:00:00Z',
      'photo:e2e-m1:0',
      'photo:e2e-m2:0',
      'voice:e2e-m3:0',
    ])
      await query(
        "insert into usage_events(id,store_id,unit,quantity,source,reference,period_start) select gen_random_uuid(),$1,'ai_conversation',1,'allowance',$2,(current_period_start at time zone 'UTC')::date from subscriptions where store_id=$1",
        [shop, reference],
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
    const evidence = process.env.PAY9_EVIDENCE;
    if (evidence) await mkdir(evidence, { recursive: true });
    for (const [width, height] of [
      [1440, 900],
      [1280, 900],
      [768, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/billing/usage');
      await expect(page.getByText(/^Resets /)).toBeVisible();
      await expect(page.getByRole('link', { name: 'Add AI credits' })).toBeVisible();
      await expect(page.getByRole('progressbar', { name: 'Customers' })).toHaveAttribute(
        'aria-valuemax',
        '2000',
      );
      await expect(page.getByRole('progressbar', { name: 'Team members' })).toHaveAttribute(
        'aria-valuemax',
        '2',
      );
      await expect(page.getByRole('listitem').filter({ hasText: 'Chat replies' })).toContainText(
        '6',
      );
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      if (evidence)
        await page.screenshot({ path: resolve(evidence, `usage-${width}.png`), fullPage: true });
    }
    await page.getByRole('link', { name: 'Overview' }).click();
    await expect(page).toHaveURL(/\/billing$/);
  } finally {
    await query("delete from usage_events where store_id=$1 and reference like '%e2e-%'", [shop]);
    await query('delete from subscriptions where store_id=$1', [shop]);
    await query('delete from plans where id=$1', [plan]);
    await database.pool.end();
  }
});
