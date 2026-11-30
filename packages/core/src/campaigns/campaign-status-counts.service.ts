import { Inject, Injectable } from '@nestjs/common';

import type {
  CampaignStatusCountsQuery,
  CampaignStatusCountsResponse,
} from '@dakly/contracts/campaigns';

import { CampaignStatusCountsRepository } from './campaign-status-counts.repository';

@Injectable()
export class CampaignStatusCountsService {
  constructor(
    @Inject(CampaignStatusCountsRepository)
    private readonly repository: CampaignStatusCountsRepository,
  ) {}

  async counts(
    storeId: string,
    query: CampaignStatusCountsQuery,
  ): Promise<CampaignStatusCountsResponse> {
    const counts: CampaignStatusCountsResponse = {
      all: 0,
      draft: 0,
      waiting_approval: 0,
      approving: 0,
      scheduled: 0,
      sending: 0,
      paused: 0,
      sent: 0,
      cancelled: 0,
      failed: 0,
    };
    for (const { status, total } of await this.repository.countByStatus(storeId, query)) {
      counts[status] = total;
      counts.all += total;
    }
    return counts;
  }
}
