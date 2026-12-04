import { Inject, Injectable } from '@nestjs/common';

import { announcementSchema } from '@dakly/contracts/admin-announcements';
import type { ShopAnnouncements } from '@dakly/contracts/shop-announcements';

import { BillingService } from '../billing/billing.service';
import { Clock } from '../platform/clock';
import { AppError } from '../platform/errors/app-error';
import { AnnouncementsRepository } from './announcements.repository';

@Injectable()
export class AnnouncementsService {
  constructor(
    @Inject(AnnouncementsRepository) private readonly repository: AnnouncementsRepository,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(storeId: string): Promise<ShopAnnouncements> {
    const planId = await this.currentPlan(storeId);
    const rows = await this.repository.active(storeId, planId, this.clock.now());
    const items = rows.map(({ value }) => {
      const { id, kind, display, bangla, english, startsAt, endsAt } =
        announcementSchema.parse(value);
      return { id, kind, display, bangla, english, startsAt, endsAt };
    });
    return { items };
  }

  private async currentPlan(storeId: string): Promise<string | null> {
    try {
      const subscription = await this.billing.currentSubscription(storeId);
      return subscription.status === 'cancelled' ? null : subscription.planId;
    } catch (error) {
      if (error instanceof AppError && error.code === 'SUBSCRIPTION_NOT_FOUND') return null;
      throw error;
    }
  }
}
