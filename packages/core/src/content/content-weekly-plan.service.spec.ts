import { describe, expect, it } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';

import type { AiRequest, AiService } from '../ai/ai.service';
import type { Clock } from '../platform/clock';
import type { ProductsService } from '../products/products.service';
import type { TeamService } from '../team/team.service';
import type { UsageService } from '../usage/usage.service';
import { ContentWeeklyPlanService } from './content-weekly-plan.service';
import type { ContentRepository } from './content.repository';
import type { ContentService } from './content.service';

const storeId = '40e63a5e-4024-45c1-aada-dd7566a54876';
const scarf = '9f99e63a-fa1d-4d86-b1de-48fb9059c03d';
const aiRunId = 'e82b0bbf-ceb9-4e58-b46b-9327e94d781d';
const userId = '95ab20e6-1625-4949-b720-2a4aaafadf05';
const planId = 'eb624f7b-5a98-4fc5-b44d-e646b1029b6d';
// 2026-11-29 11:00 in Dhaka.
const now = new Date('2026-11-29T05:00:00Z');

const access = (products: 'view' | 'none'): StoreAccess => ({
  role: 'custom',
  areas: { products, social: 'edit' },
  seeFullPhone: false,
  exportLists: false,
  refund: false,
});

type Item = { day: string; kind: string; idea: string; title: string; productId: string | null };
const item = (overrides: Partial<Item> = {}): Item => ({
  day: '2026-11-30',
  kind: 'facebook_post',
  idea: 'New arrival',
  title: 'Show the new cotton scarves',
  productId: scarf,
  ...overrides,
});
const three = (...first: Item[]) =>
  [
    ...first,
    item({ day: '2026-12-02' }),
    item({ day: '2026-12-04' }),
    item({ day: '2026-12-05' }),
  ].slice(0, 3);

function service(items: Item[], options: { allowance?: boolean; inputs?: string[] } = {}) {
  let listed = 0;
  const instance = new ContentWeeklyPlanService(
    {
      run: async (_store: string, request: AiRequest<{ items: Item[] }>) => {
        options.inputs?.push(request.input);
        const parsed = request.output.safeParse({ items });
        return parsed.success
          ? { kind: 'output', output: parsed.data, aiRunId }
          : { kind: 'failure', code: 'AI_OUTPUT_MISMATCH', aiRunId };
      },
    } as unknown as AiService,
    { now: () => now } as Clock,
    { brandProfile: async () => ({ voice: 'Warm' }) } as unknown as ContentService,
    {
      list: async () => {
        listed += 1;
        return { items: [{ id: scarf, name: 'Cotton scarf', category: 'Accessories' }] };
      },
    } as unknown as ProductsService,
    {
      canAccess: (entry: StoreAccess, area: 'products' | 'social') =>
        ['view', 'edit'].includes(entry.areas[area] ?? ''),
    } as unknown as TeamService,
    { hasAllowance: async () => options.allowance ?? true } as unknown as UsageService,
    {
      saveWeeklyPlan: async (_store, _user, plan) => ({ ...plan, id: planId, approvedAt: null }),
    } satisfies Pick<ContentRepository, 'saveWeeklyPlan'> as ContentRepository,
  );
  return { instance, listed: () => listed };
}

describe('ContentWeeklyPlanService', () => {
  it('returns the ideas with the name of each product they point at', async () => {
    const { instance } = service(three(item(), item({ day: '2026-12-01', productId: null })));
    const plan = await instance.plan(storeId, userId, access('view'));
    expect(plan).toMatchObject({ id: planId, approvedAt: null });
    expect(plan.aiRunId).toBe(aiRunId);
    expect(plan.items[0]).toMatchObject({ day: '2026-11-30', productName: 'Cotton scarf' });
    expect(plan.items.find(({ productId }) => productId === null)?.productName).toBeNull();
  });

  it('gives the model the seven Dhaka days from today, with the festivals in that window', async () => {
    const inputs: string[] = [];
    const { instance } = service(three(item()), { inputs });
    await instance.plan(storeId, userId, access('view'));
    const sent = JSON.parse(inputs[0]!) as { days: string[]; festivals: unknown[] };
    expect(sent.days).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(sent.festivals).toEqual([]);
  });

  it('refuses a plan with a day outside the week or a product the shop does not have', async () => {
    const outside = service(three(item({ day: '2026-12-20' })));
    await expect(outside.instance.plan(storeId, userId, access('view'))).rejects.toMatchObject({
      code: 'CONTENT_INVALID',
    });
    const foreign = service(three(item({ productId: '11111111-1111-4111-8111-111111111111' })));
    await expect(foreign.instance.plan(storeId, userId, access('view'))).rejects.toMatchObject({
      code: 'CONTENT_INVALID',
    });
  });

  it('does not read products for a member who cannot see them, so a product id is refused', async () => {
    const { instance, listed } = service(three(item()));
    await expect(instance.plan(storeId, userId, access('none'))).rejects.toMatchObject({
      code: 'CONTENT_INVALID',
    });
    expect(listed()).toBe(0);
  });

  it('stops before the model when the shop has no AI credits', async () => {
    const { instance } = service(three(item()), { allowance: false });
    await expect(instance.plan(storeId, userId, access('view'))).rejects.toMatchObject({
      code: 'CONTENT_CREDITS_UNAVAILABLE',
    });
  });
});
