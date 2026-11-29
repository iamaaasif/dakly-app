import { Inject, Injectable } from '@nestjs/common';

import type { WebsiteChatMessage } from '@dakly/contracts/website-chat';

import { WebsiteVisitorHistoryRepository } from './website-visitor-history.repository';

@Injectable()
export class WebsiteVisitorHistoryService {
  constructor(
    @Inject(WebsiteVisitorHistoryRepository)
    private readonly repository: WebsiteVisitorHistoryRepository,
  ) {}

  async list(
    storeId: string,
    input: { channelConnectionId: string; visitorId: string; after?: string; limit: number },
  ): Promise<WebsiteChatMessage[]> {
    const rows = await this.repository.list(storeId, input);
    return rows.map(({ id, authorType, body, createdAt }) => ({
      id,
      from: authorType === 'customer' ? 'visitor' : 'shop',
      text: body ?? '',
      createdAt: createdAt.toISOString(),
    }));
  }
}
