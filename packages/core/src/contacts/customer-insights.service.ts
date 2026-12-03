import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { customerInsightKinds } from '@dakly/contracts/contacts';
import { customerInsightSources } from '@dakly/contracts/contacts';
import {
  INSIGHT_PERIOD_DAYS,
  insightFiguresSchema,
  MIN_INSIGHT_ORDERS,
  type CustomerInsightsResponse,
  type InsightFigures,
} from '@dakly/contracts/customer-insights';

import { AiService } from '../ai/ai.service';
import { CustomerPurchaseKpisService } from '../orders/customer-purchase-kpis.service';
import { Clock } from '../platform/clock';
import { DAY_MS } from '../platform/time';
import { StoresService } from '../stores/stores.service';
import { contactError } from './contacts.errors';
import { insightModelInput, isGroundedInFigures } from './customer-insight-sentences';
import { CustomerInsightsRepository, type InsightWindow } from './customer-insights.repository';
import { customerInsight } from './prompts/customer-insight.v2';

const sentencesSchema = z.object({
  fact: z.string().trim().min(1).max(300),
  tip: z.string().trim().min(1).max(300),
});

type InsightSource = (typeof customerInsightSources)[number];
type InsightKind = (typeof customerInsightKinds)[number];

// The cards read orders as the shop sees them: Facebook is every chat and comment channel,
// store is everything the owner or a checkout link entered.
const SOURCES: Record<InsightSource, readonly string[] | null> = {
  all: null,
  shopify: ['shopify'],
  facebook: ['messenger', 'instagram', 'whatsapp', 'comment'],
  store: ['order_link', 'manual', 'pos_csv', 'khata_import'],
};

const CAMPAIGN_PREPARATION_MS = 60 * 60 * 1000;

const CARD_ORDER: readonly InsightKind[] = [
  'first_product_regulars',
  'due_to_reorder',
  'best_time',
  'loyalty_steps',
  'places',
];

@Injectable()
export class CustomerInsightsService {
  constructor(
    @Inject(CustomerInsightsRepository) private readonly repository: CustomerInsightsRepository,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(CustomerPurchaseKpisService) private readonly purchases: CustomerPurchaseKpisService,
  ) {}

  async list(storeId: string, source: InsightSource): Promise<CustomerInsightsResponse> {
    const window = await this.window(storeId, source);
    const ordersInPeriod = await this.repository.ordersInPeriod(storeId, window);
    const ready = ordersInPeriod >= MIN_INSIGHT_ORDERS;
    const [rows, kpis] = ready
      ? await Promise.all([
          this.repository.visible(storeId, source),
          this.purchases.forPeriod(storeId, window),
        ])
      : ([[], null] as const);
    const insights = rows
      .map((row) => ({
        id: row.id,
        kind: row.kind,
        figures: insightFiguresSchema.parse(row.figures),
        factText: row.factText,
        tipText: row.tipText,
        builtAt: row.builtAt.toISOString(),
      }))
      .sort((a, b) => CARD_ORDER.indexOf(a.kind) - CARD_ORDER.indexOf(b.kind));
    const bestTime = insights.find(({ figures }) => figures.kind === 'best_time')?.figures;
    const bestSlot = bestTime?.kind === 'best_time' ? bestTime.topSlots[0] : undefined;
    const suggestedCampaignTime =
      bestSlot &&
      (await this.repository.nextCampaignTime(storeId, {
        weekday: bestSlot.weekday,
        hour: bestSlot.hour,
        timeZone: window.timeZone,
        earliest: new Date(this.clock.now().getTime() + CAMPAIGN_PREPARATION_MS),
      }));
    return {
      source,
      suggestedCampaignTime,
      periodStart: window.periodStart,
      periodEnd: window.periodEnd,
      ordersInPeriod,
      kpis,
      ready,
      insights,
    };
  }

  async hide(storeId: string, userId: string, insightId: string): Promise<void> {
    const found = await this.repository.hide(storeId, insightId, userId, this.clock.now());
    if (!found) throw contactError('CUSTOMER_INSIGHT_NOT_FOUND');
  }

  // Safe to run twice: the numbers are replaced, never added to.
  async rebuild(storeId: string): Promise<void> {
    for (const source of customerInsightSources) {
      const window = await this.window(storeId, source);
      if ((await this.repository.ordersInPeriod(storeId, window)) < MIN_INSIGHT_ORDERS) continue;
      const builtAt = this.clock.now();
      const figures: InsightFigures[] = [
        {
          kind: 'first_product_regulars',
          ...(await this.repository.firstProductRegulars(storeId, window)),
        },
        { kind: 'due_to_reorder', ...(await this.repository.dueToReorder(storeId, window)) },
        { kind: 'best_time', ...(await this.repository.bestTime(storeId, window)) },
        { kind: 'loyalty_steps', ...(await this.repository.loyaltySteps(storeId, window)) },
        { kind: 'places', ...(await this.repository.places(storeId, window)) },
      ];
      for (const card of figures) {
        const insightId = await this.repository.save(storeId, {
          kind: card.kind,
          source,
          periodStart: window.periodStart,
          periodEnd: window.periodEnd,
          figures: card,
          builtAt,
        });
        if (insightId) await this.writeSentences(storeId, insightId, card);
      }
    }
  }

  // The model only words numbers it was given. A failed or ungrounded answer leaves the card with
  // its figures and no sentences; the next build tries again.
  private async writeSentences(storeId: string, insightId: string, figures: InsightFigures) {
    const result = await this.ai.run(storeId, {
      tier: 'fast',
      purpose: 'summary',
      prompt: customerInsight,
      input: insightModelInput(figures),
      output: sentencesSchema,
    });
    if (result.kind !== 'output') return;
    const { fact, tip } = result.output;
    if (!isGroundedInFigures(`${fact} ${tip}`, figures)) return;
    await this.repository.saveSentences(storeId, insightId, { fact, tip }, result.aiRunId);
  }

  private async window(storeId: string, source: InsightSource): Promise<InsightWindow> {
    const timeZone = await this.stores.timeZone(storeId);
    const now = this.clock.now();
    const periodEnd = new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
    const periodStart = new Date(
      Date.parse(`${periodEnd}T00:00:00Z`) - (INSIGHT_PERIOD_DAYS - 1) * DAY_MS,
    )
      .toISOString()
      .slice(0, 10);
    return { timeZone, periodStart, periodEnd, sources: SOURCES[source] };
  }
}
