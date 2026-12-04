import { Inject, Injectable } from '@nestjs/common';

import { AnalyticsService } from '../analytics/analytics.service';
import { DueBookService } from '../due-book/due-book.service';
import { InboxService } from '../messaging/inbox.service';
import { AppError } from '../platform/errors/app-error';
import { StoresService } from '../stores/stores.service';
import { TeamService } from '../team/team.service';

@Injectable()
export class NotificationDigestService {
  constructor(
    @Inject(AnalyticsService)
    private readonly analytics: Pick<
      AnalyticsService,
      'calendarPeriods' | 'orders' | 'marketingRevenue'
    >,
    @Inject(DueBookService) private readonly dues: Pick<DueBookService, 'summary'>,
    @Inject(InboxService) private readonly inbox: Pick<InboxService, 'counts'>,
    @Inject(StoresService) private readonly stores: Pick<StoresService, 'isActive'>,
    @Inject(TeamService)
    private readonly team: Pick<TeamService, 'enabledOwnerId' | 'notificationPreferences'>,
  ) {}

  // The delivery path must recheck eligibility because a shop can change owners after preparation.
  async prepare(storeId: string) {
    if (!(await this.stores.isActive(storeId))) return null;
    const ownerUserId = await this.team.enabledOwnerId(storeId);
    if (!ownerUserId) return null;
    const preferences = await this.team.notificationPreferences(storeId, ownerUserId);
    if (!preferences || preferences.digest === 'off') return null;

    const { current } = await this.analytics.calendarPeriods(storeId, 'yesterday');
    const [orders, marketing, due, chatsNeedingAttention] = await Promise.all([
      this.analytics.orders(storeId, current),
      this.analytics.marketingRevenue(storeId, current),
      this.dues.summary(storeId),
      this.chatsNeedingAttention(storeId, ownerUserId),
    ]);
    return {
      ownerUserId,
      cadence: preferences.digest,
      day: current.through,
      orders: orders.total.toString(),
      marketingRevenuePoisha: marketing.total.toString(),
      chatsNeedingAttention,
      totalOwedPoisha: due.totalOwedPoisha,
    };
  }

  private async chatsNeedingAttention(storeId: string, userId: string): Promise<number | null> {
    try {
      return (await this.inbox.counts(storeId, { kind: 'user', userId })).needsYou;
    } catch (error) {
      if (error instanceof AppError && error.code === 'CHATS_DISABLED') return null;
      throw error;
    }
  }
}
