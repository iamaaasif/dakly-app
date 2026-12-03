import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { weeklyPlanOutputSchema, type WeeklyPlan } from '@dakly/contracts/content-writing';
import { upcomingFestivals } from '@dakly/contracts/festival-calendar';
import type { StoreAccess } from '@dakly/contracts/team';

import { AiService } from '../ai/ai.service';
import { Clock } from '../platform/clock';
import { DAY_MS, startOfDayIn } from '../platform/time';
import { ProductsService } from '../products/products.service';
import { TeamService } from '../team/team.service';
import { UsageService } from '../usage/usage.service';
import { contentWriteError, writingFailure } from './content.errors';
import { ContentRepository } from './content.repository';
import { ContentService } from './content.service';
import { weeklyPlanV1 } from './prompts/weekly-plan.v1';

const planDays = 7;
const productsShown = 10;
const timeZone = 'Asia/Dhaka';
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone });

type SavedPlan = NonNullable<Awaited<ReturnType<ContentRepository['saveWeeklyPlan']>>>;

function planResponse(plan: SavedPlan): WeeklyPlan {
  return { ...plan, approvedAt: plan.approvedAt?.toISOString() ?? null };
}

@Injectable()
export class ContentWeeklyPlanService {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ContentService) private readonly content: ContentService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(UsageService) private readonly usage: UsageService,
    @Inject(ContentRepository) private readonly repository: ContentRepository,
  ) {}

  async latestShared(storeId: string): Promise<WeeklyPlan | null> {
    const plan = await this.repository.latestSharedPlan(storeId);
    return plan ? planResponse(plan) : null;
  }

  async approve(storeId: string, userId: string, planId: string): Promise<WeeklyPlan> {
    const plan = await this.repository.approveWeeklyPlan(storeId, userId, planId, this.clock.now());
    if (!plan) throw contentWriteError('CONTENT_PLAN_NOT_FOUND');
    return planResponse(plan);
  }

  async plan(storeId: string, userId: string, access: StoreAccess): Promise<WeeklyPlan> {
    if (!(await this.usage.hasAllowance(storeId, 'ai_content', 1)))
      throw contentWriteError('CONTENT_CREDITS_UNAVAILABLE');
    const start = startOfDayIn(timeZone, this.clock.now());
    // Noon of each day, so a time zone offset can never move the date.
    const dayAt = (index: number) =>
      dayKey.format(new Date(start.getTime() + index * DAY_MS + DAY_MS / 2));
    const days = Array.from({ length: planDays }, (_, index) => dayAt(index));
    const [brand, listed] = await Promise.all([
      this.content.brandProfile(storeId),
      this.team.canAccess(access, 'products', 'view')
        ? this.products.list(storeId, { limit: productsShown, sort: 'newest' })
        : { items: [] },
    ]);
    const products = listed.items.map(({ id, name, category }) => ({ id, name, category }));
    const names = new Map(products.map(({ id, name }) => [id, name]));
    const output = weeklyPlanOutputSchema.refine(({ items }) =>
      items.every(
        ({ day, productId }) => days.includes(day) && (productId === null || names.has(productId)),
      ),
    );
    const result = await this.ai.run(storeId, {
      purpose: 'content',
      usageReference: randomUUID(),
      usageQuantity: 1,
      tier: 'writer',
      prompt: weeklyPlanV1,
      input: JSON.stringify({
        days,
        products,
        festivals: upcomingFestivals(dayAt(0), planDays - 1, 5),
        brand: this.team.canAccess(access, 'social', 'view') ? brand : undefined,
      }),
      output,
    });
    if (result.kind !== 'output')
      throw writingFailure(result.kind === 'tool_calls' ? 'AI_OUTPUT_MISMATCH' : result.code);
    const saved = await this.repository.saveWeeklyPlan(storeId, userId, {
      aiRunId: result.aiRunId,
      items: result.output.items.map((item) => ({
        ...item,
        productName: item.productId ? (names.get(item.productId) ?? null) : null,
      })),
    });
    if (!saved) throw contentWriteError('CONTENT_UNAVAILABLE');
    return planResponse(saved);
  }
}
