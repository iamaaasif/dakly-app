import { Inject, Injectable } from '@nestjs/common';

import {
  insightFiguresSchema,
  MIN_INSIGHT_ORDERS,
  type InsightCampaignAudience,
  type InsightFigures,
} from '@dakly/contracts/customer-insights';
import { MAX_HAND_PICKED_CONTACTS } from '@dakly/contracts/segments';
import type { StoreAccess } from '@dakly/contracts/team';

import { SegmentsService } from '../segments/segments.service';
import { TeamService } from '../team/team.service';
import { contactError } from './contacts.errors';
import { CustomerInsightsRepository, type InsightWindow } from './customer-insights.repository';
import { CustomerInsightsService } from './customer-insights.service';

const audienceLimit = MAX_HAND_PICKED_CONTACTS + 1;

@Injectable()
export class CustomerInsightCampaignService {
  constructor(
    @Inject(CustomerInsightsRepository) private readonly repository: CustomerInsightsRepository,
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
    @Inject(SegmentsService) private readonly segments: SegmentsService,
    @Inject(TeamService) private readonly team: TeamService,
  ) {}

  async prepare(
    storeId: string,
    insightId: string,
    member: { userId: string; access: StoreAccess },
  ): Promise<InsightCampaignAudience> {
    const { userId, access } = member;
    if (
      !this.team.canAccess(access, 'customers', 'view') ||
      !this.team.canAccess(access, 'segments', 'edit')
    )
      throw contactError('INSIGHT_CAMPAIGN_FORBIDDEN');
    const card = await this.repository.findVisible(storeId, insightId);
    if (!card) throw contactError('CUSTOMER_INSIGHT_NOT_FOUND');
    const window = await this.insights.window(storeId, card.source);
    if ((await this.repository.ordersInPeriod(storeId, window)) < MIN_INSIGHT_ORDERS)
      throw contactError('INSIGHT_CAMPAIGN_UNAVAILABLE');
    const { name, contacts } = await this.audience(
      storeId,
      window,
      insightFiguresSchema.parse(card.figures),
    );
    if (!contacts.length) throw contactError('INSIGHT_CAMPAIGN_UNAVAILABLE');
    if (contacts.length > MAX_HAND_PICKED_CONTACTS)
      throw contactError('INSIGHT_CAMPAIGN_TOO_LARGE');
    const segment = await this.segments.createOneOff(
      storeId,
      {
        name,
        rules: {
          match: 'all',
          conditions: [{ field: 'contact', operator: 'is_any_of', values: contacts }],
        },
      },
      { kind: 'user', userId },
    );
    return { segmentId: segment.id };
  }

  private async audience(storeId: string, window: InsightWindow, figures: InsightFigures) {
    if (figures.kind === 'due_to_reorder')
      return {
        name: 'Due to reorder',
        contacts: await this.repository.reorderAudience(storeId, window, audienceLimit),
      };
    const district = figures.kind === 'places' ? figures.districts[0]?.district : undefined;
    if (!district) throw contactError('INSIGHT_CAMPAIGN_UNAVAILABLE');
    return {
      name: `Orders from ${district}`.slice(0, 80),
      contacts: await this.repository.districtAudience(storeId, window, district, audienceLimit),
    };
  }
}
