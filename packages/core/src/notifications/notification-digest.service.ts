import { Inject, Injectable } from '@nestjs/common';

import { formatCount, formatMoney } from '@dakly/contracts/money';

import { AnalyticsService } from '../analytics/analytics.service';
import { DueBookService } from '../due-book/due-book.service';
import { InboxService } from '../messaging/inbox.service';
import { AppError } from '../platform/errors/app-error';
import { StoresService } from '../stores/stores.service';
import { TeamService } from '../team/team.service';

export type DigestTarget = { ownerUserId: string; cadence: 'daily' | 'weekly'; day: string };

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

  async queuedTarget(storeId: string): Promise<DigestTarget | null> {
    if (!(await this.stores.isActive(storeId))) return null;
    const ownerUserId = await this.team.enabledOwnerId(storeId);
    if (!ownerUserId) return null;
    const preferences = await this.team.notificationPreferences(storeId, ownerUserId);
    if (!preferences || preferences.digest === 'off') return null;

    const { current } = await this.analytics.calendarPeriods(storeId, 'yesterday');
    return { ownerUserId, cadence: preferences.digest, day: current.through };
  }

  async prepare(storeId: string, expected?: DigestTarget) {
    const target = await this.queuedTarget(storeId);
    if (!target || (expected && !sameDigestTarget(target, expected))) return null;
    const period = { from: target.day, through: target.day };
    const [orders, marketing, due, chatsNeedingAttention] = await Promise.all([
      this.analytics.orders(storeId, period),
      this.analytics.marketingRevenue(storeId, period),
      this.dues.summary(storeId),
      this.chatsNeedingAttention(storeId, target.ownerUserId),
    ]);
    return {
      ...target,
      orders: orders.total.toString(),
      marketingRevenuePoisha: marketing.total.toString(),
      chatsNeedingAttention,
      totalOwedPoisha: due.totalOwedPoisha,
    };
  }

  async prepareWhatsApp(storeId: string, expected?: DigestTarget) {
    const digest = await this.prepare(storeId, expected);
    if (!digest) return null;
    const { ownerUserId, cadence, day, orders, marketingRevenuePoisha, chatsNeedingAttention } =
      digest;
    const { totalOwedPoisha } = digest;
    if (!(await this.isCurrentTarget(storeId, digest))) return null;

    return {
      ownerUserId,
      cadence,
      day,
      content: {
        orders: formatCount(BigInt(orders)),
        marketingRevenue: formatMoney(BigInt(marketingRevenuePoisha)),
        chatsNeedingAttention:
          chatsNeedingAttention === null ? 'তথ্য নেই' : formatCount(chatsNeedingAttention),
        totalOwed: formatMoney(totalOwedPoisha),
        suggestion: digestSuggestion(chatsNeedingAttention, totalOwedPoisha),
      },
    };
  }

  async isCurrentTarget(storeId: string, expected: DigestTarget) {
    const current = await this.queuedTarget(storeId);
    return !!current && sameDigestTarget(current, expected);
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

function sameDigestTarget(current: DigestTarget, expected: DigestTarget) {
  return (
    current.ownerUserId === expected.ownerUserId &&
    current.cadence === expected.cadence &&
    current.day === expected.day
  );
}

function digestSuggestion(chatsNeedingAttention: number | null, totalOwedPoisha: number) {
  if (chatsNeedingAttention !== null && chatsNeedingAttention > 0)
    return 'যেসব চ্যাটে উত্তর দেওয়া দরকার, সেগুলো আগে দেখুন।';
  if (totalOwedPoisha > 0) return 'বাকির তালিকা দেখে কাদের সঙ্গে যোগাযোগ করবেন ঠিক করুন।';
  return 'অর্ডারের তালিকা দেখে পরের কাজ ঠিক করুন।';
}
