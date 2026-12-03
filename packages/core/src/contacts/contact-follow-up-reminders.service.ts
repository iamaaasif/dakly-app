import { Inject, Injectable } from '@nestjs/common';

import { NotificationsService } from '../notifications/notifications.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { DAY_MS } from '../platform/time';
import { StoresService } from '../stores/stores.service';
import {
  ContactFollowUpRemindersRepository,
  followUpReminderPageSize,
} from './contact-follow-up-reminders.repository';

const shopPageSize = 100;
const catchUpDays = 7;

@Injectable()
export class ContactFollowUpRemindersService {
  constructor(
    @Inject(ContactFollowUpRemindersRepository)
    private readonly repository: ContactFollowUpRemindersRepository,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async remindDue() {
    const now = this.clock.now();
    let after: string | null = null;
    for (;;) {
      const shops = await this.stores.maintenanceStoreIds(after, shopPageSize);
      for (const storeId of shops) await this.remindShop(storeId, now);
      if (shops.length < shopPageSize) return;
      after = shops.at(-1) ?? null;
    }
  }

  async remindShop(storeId: string, now: Date) {
    const start = new Date(now.getTime() - catchUpDays * DAY_MS);
    let after: string | null = null;
    for (;;) {
      const next = await this.transaction.run(storeId, async () => {
        if (!(await this.stores.isActive(storeId))) return null;
        const rows = await this.repository.dueAssigned(storeId, { start, end: now }, after);
        for (const task of rows) {
          if (!task.assigneeUserId || !task.dueAt) continue;
          await this.notifications.notify(storeId, {
            type: 'contact.follow_up_due',
            category: 'activity',
            dedupeKey: `contact.follow-up:${task.id}:${task.dueAt.toISOString()}`,
            recipientPermission: 'customers.view',
            recipientUserId: task.assigneeUserId,
            title: 'A customer follow-up is due',
            actionUrl: `/customers/${task.contactId}?tab=activity`,
          });
        }
        return rows.length === followUpReminderPageSize ? (rows.at(-1)?.id ?? null) : null;
      });
      if (!next) return;
      after = next;
    }
  }
}
