import 'reflect-metadata';

import { describe, expect, it, vi } from 'vitest';

import type { NotificationPreferences } from '@dakly/contracts/stores';

import type { AnalyticsService } from '../analytics/analytics.service';
import type { DueBookService } from '../due-book/due-book.service';
import type { InboxService } from '../messaging/inbox.service';
import { AppError } from '../platform/errors/app-error';
import type { StoresService } from '../stores/stores.service';
import type { TeamService } from '../team/team.service';
import { PrepareNotificationDigestJob } from './jobs/prepare-notification-digest.job';
import { NotificationDigestService } from './notification-digest.service';

const storeId = '019c01ea-cf15-7d31-a7f5-d73d66007ad8';
const ownerUserId = '019c01ea-cf15-7d31-a7f5-d73d66007ad9';
const yesterday = { from: '2026-12-03', through: '2026-12-03' };
const preferences = {
  digest: 'daily',
  fixNowAlertAfterMinutes: 120,
  fixNowAlertChannels: [],
} satisfies NotificationPreferences;

function fixture() {
  const stores = { isActive: vi.fn<StoresService['isActive']>().mockResolvedValue(true) };
  const team = {
    enabledOwnerId: vi.fn<TeamService['enabledOwnerId']>().mockResolvedValue(ownerUserId),
    notificationPreferences: vi
      .fn<TeamService['notificationPreferences']>()
      .mockResolvedValue(preferences),
  };
  const analytics = {
    calendarPeriods: vi.fn<AnalyticsService['calendarPeriods']>().mockResolvedValue({
      asOf: '2026-12-03T19:00:00.000Z',
      timeZone: 'Asia/Dhaka',
      current: yesterday,
      previous: { from: '2026-12-02', through: '2026-12-02' },
    }),
    orders: vi.fn<AnalyticsService['orders']>().mockResolvedValue({ total: 7n, points: [] }),
    marketingRevenue: vi.fn<AnalyticsService['marketingRevenue']>().mockResolvedValue({
      total: 9007199254740993n,
      points: [],
    }),
  };
  const inbox = {
    counts: vi.fn<InboxService['counts']>().mockResolvedValue({
      all: 17,
      mine: 3,
      unassigned: 9,
      unreplied: 12,
      ai_handling: 2,
      order_request: 1,
      not_customers: 0,
      spam: 0,
      unread: 10,
      needsYou: 4,
      snoozed: 2,
      resolved: 8,
    }),
  };
  const dues = {
    summary: vi.fn<DueBookService['summary']>().mockResolvedValue({
      totalOwedPoisha: 123400,
      customersOwing: 12,
      overdueOwedPoisha: 1200,
      overdueCustomers: 1,
      neverRemindedCustomers: 2,
      collectedLast7DaysPoisha: 5000,
    }),
  };
  const service = new NotificationDigestService(analytics, dues, inbox, stores, team);
  return { service, stores, team, analytics, inbox, dues };
}

describe('NotificationDigestService', () => {
  it.each(['daily', 'weekly'] as const)(
    'prepares %s facts using the shop’s yesterday and the enabled owner',
    async (digest) => {
      const { service, team, analytics, inbox, dues } = fixture();
      team.notificationPreferences.mockImplementation(async (shop, user) =>
        shop === storeId && user === ownerUserId ? { ...preferences, digest } : undefined,
      );
      analytics.orders.mockImplementation(async (shop, period) => ({
        total: shop === storeId && period.from === yesterday.from ? 7n : 0n,
        points: [],
      }));

      expect(await service.prepare(storeId)).toEqual({
        ownerUserId,
        cadence: digest,
        day: '2026-12-03',
        orders: '7',
        marketingRevenuePoisha: '9007199254740993',
        chatsNeedingAttention: 4,
        totalOwedPoisha: 123400,
      });
      expect(analytics.calendarPeriods).toHaveBeenCalledWith(storeId, 'yesterday');
      expect(analytics.marketingRevenue).toHaveBeenCalledWith(storeId, yesterday);
      expect(inbox.counts).toHaveBeenCalledWith(storeId, { kind: 'user', userId: ownerUserId });
      expect(dues.summary).toHaveBeenCalledWith(storeId);
    },
  );

  it.each(['inactive shop', 'missing owner', 'missing preferences', 'opted out'] as const)(
    'prepares no digest when eligibility fails (%s)',
    async (reason) => {
      const { service, stores, team, analytics } = fixture();
      if (reason === 'inactive shop') stores.isActive.mockResolvedValue(false);
      if (reason === 'missing owner') team.enabledOwnerId.mockResolvedValue(undefined);
      if (reason === 'missing preferences')
        team.notificationPreferences.mockResolvedValue(undefined);
      if (reason === 'opted out')
        team.notificationPreferences.mockResolvedValue({ ...preferences, digest: 'off' });

      expect(await service.prepare(storeId)).toBeNull();
      expect(analytics.calendarPeriods).not.toHaveBeenCalled();
    },
  );

  it('keeps a disabled Chats extension distinct from zero chats', async () => {
    const { service, inbox } = fixture();
    inbox.counts.mockRejectedValue(new AppError('CHATS_DISABLED', { status: 403, message: 'Off' }));
    await expect(service.prepare(storeId)).resolves.toMatchObject({ chatsNeedingAttention: null });
    const counts = fixture();
    const existing = await counts.inbox.counts(storeId, { kind: 'user', userId: ownerUserId });
    counts.inbox.counts.mockResolvedValue({ ...existing, needsYou: 0 });
    await expect(counts.service.prepare(storeId)).resolves.toMatchObject({
      chatsNeedingAttention: 0,
    });
  });

  it('propagates a report failure instead of preparing incomplete facts', async () => {
    const { service, inbox } = fixture();
    const failure = new Error('Inbox report unavailable');
    inbox.counts.mockRejectedValue(failure);
    await expect(service.prepare(storeId)).rejects.toBe(failure);
  });

  it('prepares exact digest values and one suggestion for waiting chats', async () => {
    const { service } = fixture();
    await expect(service.prepareWhatsApp(storeId)).resolves.toEqual({
      ownerUserId,
      cadence: 'daily',
      day: '2026-12-03',
      content: {
        orders: '7',
        marketingRevenue: '৳9,00,71,99,25,47,409.93',
        chatsNeedingAttention: '4',
        totalOwed: '৳1,234',
        suggestion: 'যেসব চ্যাটে উত্তর দেওয়া দরকার, সেগুলো আগে দেখুন।',
      },
    });
  });

  it('reports unavailable chat counts and suggests reviewing outstanding dues', async () => {
    const { service, inbox } = fixture();
    inbox.counts.mockRejectedValue(new AppError('CHATS_DISABLED', { status: 403, message: 'Off' }));
    await expect(service.prepareWhatsApp(storeId)).resolves.toMatchObject({
      content: {
        chatsNeedingAttention: 'তথ্য নেই',
        suggestion: 'বাকির তালিকা দেখে কাদের সঙ্গে যোগাযোগ করবেন ঠিক করুন।',
      },
    });
  });

  it('discards the prepared content if the owner changes or opts out', async () => {
    const replacement = fixture();
    replacement.team.enabledOwnerId
      .mockResolvedValueOnce(ownerUserId)
      .mockResolvedValue('019c01ea-cf15-7d31-a7f5-d73d66007ada');
    await expect(replacement.service.prepareWhatsApp(storeId)).resolves.toBeNull();

    const optedOut = fixture();
    optedOut.team.notificationPreferences
      .mockResolvedValueOnce(preferences)
      .mockResolvedValue({ ...preferences, digest: 'off' });
    await expect(optedOut.service.prepareWhatsApp(storeId)).resolves.toBeNull();
  });

  it('skips a queued job after the report day or cadence changes', async () => {
    const { analytics, service } = fixture();
    await expect(
      service.prepareWhatsApp(storeId, { ownerUserId, cadence: 'daily', day: '2026-12-02' }),
    ).resolves.toBeNull();
    await expect(
      service.prepareWhatsApp(storeId, { ownerUserId, cadence: 'weekly', day: '2026-12-03' }),
    ).resolves.toBeNull();
    expect(analytics.orders).not.toHaveBeenCalled();
  });

  it('does not return private figures to the queue after a valid preparation', async () => {
    const dispatch = vi.fn(async () => undefined);
    const job = new PrepareNotificationDigestJob({ dispatch });
    await expect(
      job.handle({ storeId, ownerUserId, cadence: 'daily', day: '2026-12-03' }),
    ).resolves.toBeUndefined();
    expect(dispatch).toHaveBeenCalledWith(storeId, {
      ownerUserId,
      cadence: 'daily',
      day: '2026-12-03',
    });
  });
});
