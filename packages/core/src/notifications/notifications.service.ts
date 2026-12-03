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
  unopenedPageSize,
} from './notifications.repository';
import { PushSubscriptionsService } from './push-subscriptions.service';

type NotificationContent = {
  type: string;
  category: NotificationCategory;
  dedupeKey: string;
  title: string;
  body?: string;
  actionUrl?: string;
  priority?: number;
};

export type NotifyInput = NotificationContent &
  (
    | { recipientPermission: Permission; assigneeUserId?: never; recipientUserId?: string }
    | { recipientPermission?: never; assigneeUserId: string | null; recipientUserId?: never }
  );

type StatusChange = 'seen' | 'done' | 'snoozed';

// A reconnecting stream gets at most this many missed rows; the list has the rest.
const REPLAY_LIMIT = 100;
const ESCALATION_SWEEP_GRACE_MINUTES = 2;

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
      if (recipients.length) await this.publish(storeId, recipients, notification);
    });
  }

  notifyOwner(storeId: string, notification: NotificationContent): Promise<boolean> {
    return this.transaction.run(storeId, async () => {
      const userId = await this.team.enabledOwnerId(storeId);
      if (!userId) return false;
      await this.publish(storeId, [userId], notification);
      return true;
    });
  }

  eraseCustomerNotices(
    storeId: string,
    { profileUrl, incomingMessageIds }: { profileUrl: string; incomingMessageIds: string[] },
  ): Promise<void> {
    return this.repository.deleteCustomerNotices(storeId, {
      profileUrl,
      handoverKeys: incomingMessageIds.map((id) => `handover:${id}`),
    });
  }

  private async publish(storeId: string, userIds: string[], notification: NotificationContent) {
    const created = await this.repository.insertForUsers(storeId, userIds, notification);
    const occurredAt = this.clock.now().toISOString();
    await this.outbox.publishAll(
      created.map(({ id, userId, category }) => ({
        type: 'notification.created' as const,
        storeId,
        occurredAt,
        payload: { notificationId: id, userId, category },
      })),
    );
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
  // The grace covers the next sweep after a 24-hour wait without resurfacing old cards.
  async escalateUnopenedFixNow() {
    const now = this.clock.now();
    const newest = new Date(now.getTime() - fixNowAlertMinutes.min * MINUTE_MS);
    const oldest = new Date(
      now.getTime() - (fixNowAlertMinutes.max + ESCALATION_SWEEP_GRACE_MINUTES) * MINUTE_MS,
    );
    for (const storeId of await this.repository.storesWithUnopenedFixNow(oldest, newest)) {
      const ownerId = await this.team.inboxNotificationRecipient(storeId, null);
      if (!ownerId) continue;
      const preferences = await this.team.notificationPreferences(storeId, ownerId);
      if (!preferences?.fixNowAlertChannels.includes('push')) continue;
      const due = new Date(now.getTime() - preferences.fixNowAlertAfterMinutes * MINUTE_MS);
      await this.alertOwner(storeId, ownerId, { from: oldest, to: due, now });
    }
  }

  // Claim the unopened card before sending so overlapping sweeps send once without a database lock.
  private async alertOwner(
    storeId: string,
    userId: string,
    { from, to, now }: { from: Date; to: Date; now: Date },
  ) {
    let after: UnopenedCursor | undefined;
    for (;;) {
      const page = await this.repository.unopenedFixNow(storeId, { userId, from, to, after });
      for (const card of page) {
        if (await this.repository.claimEscalation(storeId, card.id, now)) {
          await this.push.sendToUser(userId, {
            title: card.title,
            body: card.body,
            url: card.actionUrl,
          });
        }
      }
      const last = page.at(-1);
      if (!last || page.length < unopenedPageSize) return;
      after = { time: last.cursorTime, id: last.id };
    }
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
