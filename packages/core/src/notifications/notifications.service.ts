import { Inject, Injectable } from '@nestjs/common';

import type {
  NotificationCategory,
  NotificationListQuery,
  NotificationListResponse,
  NotificationResponse,
  NotificationStatus,
  SnoozeNotificationInput,
} from '@dakly/contracts/notifications';
import { fixNowAlertMinutes } from '@dakly/contracts/stores';
import type { Permission } from '@dakly/contracts/team';

import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { OutboxService } from '../platform/outbox/outbox.service';
import { MINUTE_MS } from '../platform/time';
import { TeamService } from '../team/team.service';
import { notificationError } from './notifications.errors';
import {
  type Notification,
  NotificationsRepository,
  type UnopenedCursor,
  type UnopenedFixNow,
  unopenedPageSize,
} from './notifications.repository';
import { PushSubscriptionsService } from './push-subscriptions.service';

export type NotifyInput = {
  type: string;
  category: NotificationCategory;
  dedupeKey: string;
  title: string;
  body?: string;
  actionUrl?: string;
  priority?: number;
} & (
  | { recipientPermission: Permission; assigneeUserId?: never; recipientUserId?: string }
  | { recipientPermission?: never; assigneeUserId: string | null; recipientUserId?: never }
);

type StatusChange = 'seen' | 'done' | 'snoozed';

// A reconnecting stream gets at most this many missed rows; the list has the rest.
const REPLAY_LIMIT = 100;

// Seen is a read receipt, so it only moves a new card. A done card stays done.
const movesFrom: Record<StatusChange, NotificationStatus[]> = {
  seen: ['new'],
  done: ['new', 'seen', 'snoozed'],
  snoozed: ['new', 'seen', 'snoozed'],
};

const PURGE_BATCH = 5000;

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(NotificationsRepository) private readonly repository: NotificationsRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PushSubscriptionsService) private readonly push: PushSubscriptionsService,
  ) {}

  async notify(
    storeId: string,
    { recipientPermission, assigneeUserId, recipientUserId, ...notification }: NotifyInput,
  ) {
    await this.transaction.run(storeId, async () => {
      const userIds =
        recipientPermission !== undefined
          ? await this.team.userIdsWithPermission(storeId, recipientPermission)
          : [await this.team.inboxNotificationRecipient(storeId, assigneeUserId)].filter(
              (id) => id != null,
            );
      const recipients = recipientUserId ? userIds.filter((id) => id === recipientUserId) : userIds;
      if (!recipients.length) return;
      const created = await this.repository.insertForUsers(storeId, recipients, notification);
      const occurredAt = this.clock.now().toISOString();
      await this.outbox.publishAll(
        created.map(({ id, userId, category }) => ({
          type: 'notification.created' as const,
          storeId,
          occurredAt,
          payload: { notificationId: id, userId, category },
        })),
      );
    });
  }

  async list(
    storeId: string,
    userId: string,
    query: NotificationListQuery,
  ): Promise<NotificationListResponse> {
    const rows = await this.repository.list(storeId, userId, query);
    const items = rows.slice(0, query.limit).map(toNotificationResponse);
    return { items, nextCursor: rows.length > query.limit ? items.at(-1)!.id : null };
  }

  async findForUser(storeId: string, userId: string, notificationId: string) {
    const row = await this.repository.findForUser(storeId, userId, notificationId);
    return row && toNotificationResponse(row);
  }

  async listCreatedAfter(storeId: string, userId: string, notificationId: string) {
    const rows = await this.repository.listCreatedAfter(
      storeId,
      userId,
      notificationId,
      REPLAY_LIMIT,
    );
    return rows.map(toNotificationResponse);
  }

  markAllSeen(storeId: string, userId: string): Promise<void> {
    return this.repository.markAllSeen(storeId, userId);
  }

  markSeen(storeId: string, userId: string, notificationId: string) {
    return this.changeStatus(storeId, userId, notificationId, { to: 'seen', snoozedUntil: null });
  }

  markDone(storeId: string, userId: string, notificationId: string) {
    return this.changeStatus(storeId, userId, notificationId, { to: 'done', snoozedUntil: null });
  }

  async snooze(
    storeId: string,
    userId: string,
    notificationId: string,
    { until }: SnoozeNotificationInput,
  ) {
    const snoozedUntil = new Date(until);
    if (snoozedUntil <= this.clock.now()) throw notificationError('SNOOZE_NOT_IN_FUTURE');
    await this.changeStatus(storeId, userId, notificationId, { to: 'snoozed', snoozedUntil });
  }

  // Two sweeps can overlap; the update moves only cards still snoozed, so the second does nothing.
  // NOTIF-R2, push part. A card is alerted once, when its owner's chosen wait has passed and it is
  // still unopened. The claim comes first and no store transaction is open while the push goes out.
  async escalateUnopenedFixNow() {
    const now = this.clock.now();
    const newest = new Date(now.getTime() - fixNowAlertMinutes.min * MINUTE_MS);
    const oldest = new Date(now.getTime() - fixNowAlertMinutes.max * MINUTE_MS);
    for (const storeId of await this.repository.storesWithUnopenedFixNow(oldest, newest)) {
      let after: UnopenedCursor | undefined;
      for (;;) {
        const page = await this.repository.unopenedFixNow(storeId, oldest, newest, after);
        for (const card of page) await this.alertIfDue(storeId, card, now);
        if (page.length < unopenedPageSize) break;
        const last = page[page.length - 1]!;
        after = { time: last.cursorTime, id: last.id };
      }
    }
  }

  private async alertIfDue(storeId: string, card: UnopenedFixNow, now: Date) {
    const preferences = await this.team.notificationPreferences(storeId, card.userId);
    if (!preferences?.fixNowAlertChannels.includes('push')) return;
    if (now.getTime() - card.createdAt.getTime() < preferences.fixNowAlertAfterMinutes * MINUTE_MS)
      return;
    if (!(await this.repository.claimEscalation(storeId, card.id, now))) return;
    await this.push.sendToUser(card.userId, {
      title: card.title,
      body: card.body,
      url: card.actionUrl,
    });
  }

  async wakeSnoozed() {
    const now = this.clock.now();
    for (const storeId of await this.repository.storesWithSnoozesDue(now))
      await this.repository.wakeSnoozed(storeId, now);
  }

  private async changeStatus(
    storeId: string,
    userId: string,
    notificationId: string,
    { to, snoozedUntil }: { to: StatusChange; snoozedUntil: Date | null },
  ) {
    const change = { from: movesFrom[to], to, snoozedUntil };
    if (await this.repository.changeStatus(storeId, userId, notificationId, change)) return;
    // The guarded update moved nothing: the card is missing, done, or already past this change.
    const current = await this.repository.findForUser(storeId, userId, notificationId);
    if (!current) throw notificationError('NOTIFICATION_NOT_FOUND');
    if (to === 'snoozed' && current.status === 'done') throw notificationError('NOTIFICATION_DONE');
  }

  // Notifications are kept 90 days. The daily maintenance job calls this for each store.
  async purgeExpired(storeId: string): Promise<void> {
    while (await this.repository.purgeExpiredBatch(storeId, PURGE_BATCH));
  }
}

function toNotificationResponse(row: Notification): NotificationResponse {
  return {
    ...row,
    snoozedUntil: row.snoozedUntil?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
