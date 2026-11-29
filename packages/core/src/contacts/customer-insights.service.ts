import { Inject, Injectable } from '@nestjs/common';

import type { customerInsightKinds } from '@dakly/contracts/contacts';
import { customerInsightSources } from '@dakly/contracts/contacts';
import {
  INSIGHT_PERIOD_DAYS,
  insightFiguresSchema,
  MIN_INSIGHT_ORDERS,
  type CustomerInsightsResponse,
  type InsightFigures,
} from '@dakly/contracts/customer-insights';

import { Clock } from '../platform/clock';
import { DAY_MS } from '../platform/time';
import { StoresService } from '../stores/stores.service';
import { contactError } from './contacts.errors';
import { CustomerInsightsRepository, type InsightWindow } from './customer-insights.repository';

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
  ) {}

  async list(storeId: string, source: InsightSource): Promise<CustomerInsightsResponse> {
    const window = await this.window(storeId, source);
    const ordersInPeriod = await this.repository.ordersInPeriod(storeId, window);
    const ready = ordersInPeriod >= MIN_INSIGHT_ORDERS;
    const rows = ready ? await this.repository.visible(storeId, source) : [];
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
    return {
      source,
      periodStart: window.periodStart,
      periodEnd: window.periodEnd,
      ordersInPeriod,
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
        await this.repository.save(storeId, {
          kind: card.kind,
          source,
          periodStart: window.periodStart,
          periodEnd: window.periodEnd,
          figures: card,
          builtAt,
        });
      }
    }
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
