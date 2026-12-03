import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConsentService } from '../consents/consent.service';
import type { ContactsService } from '../contacts/contacts.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { StoresService, StoreSendingSettings } from '../stores/stores.service';
import { type SendRequest, SendPolicyService, quietEnd } from './send-policy.service';
import type { SendingRepository } from './sending.repository';

const messaging = vi.hoisted(() => ({ smsAvailable: true }));

vi.mock('@dakly/contracts/channels', async (importOriginal) => {
  const channels = await importOriginal<typeof import('@dakly/contracts/channels')>();
  return {
    ...channels,
    get releaseOneMessagingChannels() {
      return messaging.smsAvailable
        ? [...channels.releaseOneMessagingChannels, 'sms']
        : channels.releaseOneMessagingChannels;
    },
  };
});

const STORE_ID = '0193a3c4-5d1e-7b8f-9a0b-1c2d3e4f5a6b';
const CONTACT_ID = '0193a3c4-5d1e-7b8f-9a0b-2c3d4e5f6a7b';
// Asia/Dhaka is UTC+6 all year, so 12:00 in Dhaka is 06:00 UTC.
const NOON_DHAKA = new Date('2026-11-16T06:00:00Z');
const HOUR = 60 * 60 * 1000;
const settings: StoreSendingSettings = {
  timeZone: 'Asia/Dhaka',
  quietHours: { startHour: 21, endHour: 9 },
  frequencyCap: { perChannelPerDay: 1, perSevenDays: 3 },
  onlyOwnersAndAdminsApprove: true,
  sms: { quietHoursOn: true, dailyLimit: { on: true, perDay: 2000 } },
  whatsapp: { quietHoursOn: true, dailyLimit: { on: true, perDay: 1000 } },
};

type MarketingSend = { channel: string; sentAt: Date };
type Contact = {
  kind: 'customer' | 'lead' | 'not_customer';
  isBlocked: boolean;
  isOverPlanLimit: boolean;
  hasPhone: boolean;
  hasWhatsappPhone: boolean;
};

describe('SendPolicyService', () => {
  let contact: Contact | undefined;
  let consent: 'granted' | 'withdrawn' | 'not_answered' | undefined;
  let sends: (MarketingSend & { workflowStepId?: string })[];
  let isTransactionOpen: boolean;
  let service: SendPolicyService;
  let clockAt: Date;
  let afterLock: () => void;
  let current: StoreSendingSettings;
  let smsSentToday: number;
  let countedChannels: string[];

  beforeEach(() => {
    messaging.smsAvailable = true;
    contact = {
      kind: 'customer',
      isBlocked: false,
      isOverPlanLimit: false,
      hasPhone: true,
      hasWhatsappPhone: true,
    };
    isTransactionOpen = true;
    consent = 'granted';
    sends = [];
    clockAt = NOON_DHAKA;
    afterLock = () => undefined;
    current = settings;
    smsSentToday = 0;
    countedChannels = [];
    // The batch reads answer the same for every contact id they are given.
    const contacts = {
      lockForConsent: async () => undefined,
      findRecipient: async () => contact,
      findRecipients: async (_storeId: string, ids: string[]) =>
        contact
          ? ids.map((id) => ({
              ...contact!,
              id,
              phone: contact!.hasPhone ? '01712345678' : null,
              whatsappPhone: contact!.hasWhatsappPhone ? '01812345678' : null,
            }))
          : [],
    };
    const consents = {
      current: async () => (consent ? [{ contactId: CONTACT_ID, status: consent }] : []),
      currentForAudience: async (_storeId: string, ids: string[]) =>
        consent ? ids.map((contactId) => ({ contactId, status: consent })) : [],
    };
    const stores = {
      sendingSettings: async () => current,
    };
    const repository = {
      lockContact: async () => afterLock(),
      countChannelSends: async (_storeId: string, channel: string) => {
        countedChannels.push(channel);
        return smsSentToday;
      },
      listMarketingSends: async (
        _storeId: string,
        ids: string[],
        {
          after,
          until,
          excludeWorkflowStepId,
          includeCommittedFuture,
        }: {
          after: Date;
          until: Date;
          excludeWorkflowStepId?: string;
          includeCommittedFuture?: boolean;
        },
      ) =>
        ids.flatMap((contactId) =>
          sends
            .filter(
              (send) =>
                send.sentAt > after &&
                (includeCommittedFuture || send.sentAt <= until) &&
                (!excludeWorkflowStepId || send.workflowStepId !== excludeWorkflowStepId),
            )
            .map((send) => ({ ...send, contactId })),
        ),
    };
    service = new SendPolicyService(
      contacts as unknown as ContactsService,
      consents as unknown as ConsentService,
      stores as unknown as StoresService,
      repository as unknown as SendingRepository,
      { isOpen: () => isTransactionOpen } as unknown as StoreTransaction,
      { now: () => clockAt } satisfies Clock,
    );
  });

  function request(change: Partial<SendRequest> = {}): SendRequest {
    return {
      contactId: CONTACT_ID,
      channel: 'sms',
      category: 'marketing',
      at: NOON_DHAKA,
      ...change,
    };
  }

  function sentBefore(hours: number, channel = 'sms'): MarketingSend {
    return { channel, sentAt: new Date(NOON_DHAKA.getTime() - hours * HOUR) };
  }

  it('skips legacy SMS sends and retries under the release 1 policy', async () => {
    messaging.smsAvailable = false;
    const blocked = { action: 'skip', reason: 'no_address' };
    const sms = request({ category: 'transactional' });

    await expect(service.check(STORE_ID, sms)).resolves.toEqual(blocked);
    await expect(service.checkForSend(STORE_ID, sms)).resolves.toEqual({
      decision: blocked,
      destination: null,
      at: NOON_DHAKA,
    });
    await expect(service.recheckRetryRecipient(STORE_ID, sms)).resolves.toEqual({
      decision: blocked,
      at: NOON_DHAKA,
    });
  });

  it('freezes the eligibility phone and checks the cap at the time after the contact lock', async () => {
    const later = new Date(NOON_DHAKA.getTime() + 1000);
    sends.push({ channel: 'sms', sentAt: later });
    afterLock = () => {
      clockAt = later;
    };
    expect(
      await service.checkForSend(STORE_ID, {
        contactId: CONTACT_ID,
        channel: 'sms',
        category: 'marketing',
      }),
    ).toEqual({
      decision: { action: 'skip', reason: 'frequency_cap' },
      destination: '01712345678',
      at: later,
    });
  });

  it.each(['messenger', 'instagram', 'whatsapp'] as const)(
    'uses the current %s reply window at dispatch',
    async (channel) => {
      const windowClosesAt = new Date(NOON_DHAKA.getTime() + HOUR);
      const reply = { ...request({ channel, category: 'staff_reply' }), windowClosesAt };
      expect((await service.checkForSend(STORE_ID, reply)).decision).toEqual({ action: 'send' });
      afterLock = () => {
        clockAt = windowClosesAt;
      };
      expect((await service.checkForSend(STORE_ID, reply)).decision).toEqual({
        action: 'skip',
        reason: 'window_closed',
      });
    },
  );

  it('lets a WhatsApp template reopen a closed window, but not a Messenger one', async () => {
    const closed = new Date(NOON_DHAKA.getTime() - HOUR);
    const base = { windowClosesAt: closed, sendsTemplate: true };
    const decision = async (
      channel: 'whatsapp' | 'messenger',
      category: 'staff_reply' | 'marketing',
    ) =>
      (await service.checkForSend(STORE_ID, { ...request({ channel, category }), ...base }))
        .decision;
    expect(await decision('whatsapp', 'staff_reply')).toEqual({ action: 'send' });
    expect(await decision('messenger', 'staff_reply')).toEqual({
      action: 'skip',
      reason: 'window_closed',
    });
    expect(await decision('whatsapp', 'marketing')).toEqual({ action: 'send' });
  });

  it('sends a workflow template to a contact who only ever chatted on WhatsApp', async () => {
    contact!.hasWhatsappPhone = false;
    const { decision } = await service.checkForSend(STORE_ID, {
      ...request({ channel: 'whatsapp', category: 'marketing' }),
      sendsTemplate: true,
    });
    expect(decision).toEqual({ action: 'send' });
  });

  it('never sends free text as WhatsApp marketing', async () => {
    const decision = await service.checkForSend(STORE_ID, {
      ...request({ channel: 'whatsapp', category: 'marketing' }),
      sendsTemplate: false,
    });
    expect(decision.decision).toEqual({ action: 'skip', reason: 'window_closed' });
  });

  it('keeps SMS eligible without a chat window', async () => {
    expect((await service.checkForSend(STORE_ID, request())).decision).toEqual({ action: 'send' });
  });

  it('keeps a marketing send capped when the worker clock is past the anniversary', async () => {
    sends.push(sentBefore(24));
    clockAt = new Date(NOON_DHAKA.getTime() - 50);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(NOON_DHAKA.getTime() + 50));
      expect(
        await service.checkForSend(STORE_ID, {
          contactId: CONTACT_ID,
          channel: 'sms',
          category: 'marketing',
        }),
      ).toEqual({
        decision: { action: 'skip', reason: 'frequency_cap' },
        destination: '01712345678',
        at: clockAt,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends marketing SMS to a consented customer in the afternoon', async () => {
    expect(await service.check(STORE_ID, request())).toEqual({ action: 'send' });
  });

  const skipCases = [
    ['no_address', 'a deleted contact', () => (contact = undefined), {}],
    ['no_address', 'an SMS to a contact with no phone', () => (contact!.hasPhone = false), {}],
    ['blocked', 'a blocked contact', () => (contact!.isBlocked = true), {}],
    ['not_customer', 'a Not a customer contact', () => (contact!.kind = 'not_customer'), {}],
    [
      'over_plan_limit',
      'a contact past the plan limit',
      () => (contact!.isOverPlanLimit = true),
      {},
    ],
    ['no_consent', 'a contact who never answered', () => (consent = undefined), {}],
    ['no_consent', 'a withdrawal after approval', () => (consent = 'withdrawn'), {}],
    ['no_consent', 'an import grant that was undone', () => (consent = 'not_answered'), {}],
    [
      'window_closed',
      'Messenger before inbound messages exist',
      () => {},
      { channel: 'messenger' },
    ],
    [
      'no_address',
      'a WhatsApp template to a contact with no WhatsApp number',
      () => (contact!.hasWhatsappPhone = false),
      { channel: 'whatsapp', category: 'marketing', toWhatsappPhone: true },
    ],
    ['frequency_cap', 'a second SMS within 24 hours', () => sends.push(sentBefore(23)), {}],
    [
      'frequency_cap',
      'a fourth message in 7 days across channels',
      () => sends.push(sentBefore(30), sentBefore(60, 'whatsapp'), sentBefore(100, 'messenger')),
      {},
    ],
  ] as const;

  const audiencePhone = (channel: string) => {
    if (channel === 'whatsapp') return contact?.hasWhatsappPhone ? '01812345678' : null;
    return contact?.hasPhone ? '01712345678' : null;
  };

  it.each(skipCases)('skips as %s for %s', async (reason, _case, arrange, change) => {
    arrange();

    expect(await service.check(STORE_ID, request(change))).toEqual({ action: 'skip', reason });
  });

  it.each([
    ...skipCases,
    ['send', 'a consented customer', () => {}, {}],
    [
      'send',
      'a transactional SMS without consent',
      () => (consent = undefined),
      { category: 'transactional' },
    ],
    ['defer', 'marketing in quiet hours', () => {}, { at: new Date('2026-11-16T16:00:00Z') }],
  ] as const)(
    'decides an audience as check does: %s for %s',
    async (_result, _case, arrange, change) => {
      arrange();
      const { channel, category, at, toWhatsappPhone } = request(change);
      const ids = [CONTACT_ID, '0193a3c4-5d1e-7b8f-9a0b-3c4d5e6f7a8b'];

      const audience = await service.checkAudience(STORE_ID, {
        contactIds: ids,
        channel,
        category,
        at,
        toWhatsappPhone,
      });

      const decision = await service.check(STORE_ID, request(change));
      expect(audience).toEqual(
        ids.map((contactId) => ({
          contactId,
          phone: audiencePhone(channel),
          decision,
        })),
      );
    },
  );

  it('sends a WhatsApp template without an open window, to the number the shop holds', async () => {
    const request = {
      channel: 'whatsapp',
      category: 'marketing',
      at: NOON_DHAKA,
      sendsTemplate: true,
    } as const;

    expect(await service.check(STORE_ID, { ...request, contactId: CONTACT_ID })).toEqual({
      action: 'send',
    });
    expect(await service.checkAudience(STORE_ID, { ...request, contactIds: [CONTACT_ID] })).toEqual(
      [{ contactId: CONTACT_ID, phone: '01812345678', decision: { action: 'send' } }],
    );
  });

  it('checks an audience outside a store transaction', async () => {
    isTransactionOpen = false;

    expect(
      await service.checkAudience(STORE_ID, {
        contactIds: [CONTACT_ID],
        channel: 'sms',
        category: 'marketing',
        at: NOON_DHAKA,
      }),
    ).toEqual([{ contactId: CONTACT_ID, phone: '01712345678', decision: { action: 'send' } }]);
  });

  it('sends again once the last SMS is 24 hours old and the week has room', async () => {
    sends.push(sentBefore(24), sentBefore(30, 'messenger'));

    expect(await service.check(STORE_ID, request())).toEqual({ action: 'send' });
  });

  it('does not count a message on another channel toward the daily cap', async () => {
    sends.push(sentBefore(1, 'messenger'));

    expect(await service.check(STORE_ID, request())).toEqual({ action: 'send' });
  });

  it.each([
    ['20:59 sends', '2026-11-16T14:59:00Z', { action: 'send' }],
    [
      '21:00 defers to 09:00 the next day',
      '2026-11-16T15:00:00Z',
      { action: 'defer', until: new Date('2026-11-17T03:00:00Z') },
    ],
    [
      '23:30 on 31 December defers to 09:00 on 1 January',
      '2026-12-31T17:30:00Z',
      { action: 'defer', until: new Date('2027-01-01T03:00:00Z') },
    ],
    [
      '03:15:20 defers to 09:00 the same day',
      '2026-11-16T21:15:20.500Z',
      { action: 'defer', until: new Date('2026-11-17T03:00:00Z') },
    ],
    ['09:00 sends', '2026-11-17T03:00:00Z', { action: 'send' }],
  ])('in Dhaka time, %s', async (_case, at, decision) => {
    expect(await service.check(STORE_ID, request({ at: new Date(at) }))).toEqual(decision);
  });

  it('rechecks consent and quiet hours after the lock without counting the resend twice', async () => {
    const stepId = 'earlier-step';
    sends.push({ ...sentBefore(1), workflowStepId: stepId });
    const retry = { contactId: CONTACT_ID, channel: 'sms', category: 'marketing' } as const;
    async function recheck() {
      const recipient = await service.recheckRetryRecipient(STORE_ID, retry);
      if (recipient?.decision.action !== 'send') return recipient;
      const check = await service.prepareMarketingRetryCheck(STORE_ID, {
        channel: 'sms',
        contactId: CONTACT_ID,
        workflowStepId: stepId,
        settings,
      });
      return check();
    }
    expect(await recheck()).toEqual({
      decision: { action: 'send' },
      at: NOON_DHAKA,
    });
    const late = new Date('2026-11-16T20:00:00Z');
    afterLock = () => {
      clockAt = late;
    };
    expect(await recheck()).toEqual({
      decision: { action: 'defer', until: new Date('2026-11-17T03:00:00Z') },
      at: late,
    });
    afterLock = () => {
      consent = 'withdrawn';
      clockAt = NOON_DHAKA;
    };
    expect(await recheck()).toEqual({
      decision: { action: 'skip', reason: 'no_consent' },
      at: NOON_DHAKA,
    });
  });

  it('checks quiet hours before the cap', async () => {
    sends.push(sentBefore(1));

    expect(
      await service.check(STORE_ID, request({ at: new Date('2026-11-16T15:00:00Z') })),
    ).toEqual({ action: 'defer', until: new Date('2026-11-17T03:00:00Z') });
  });

  it('sends transactional SMS in quiet hours, over the cap and without marketing consent', async () => {
    consent = 'withdrawn';
    contact!.kind = 'not_customer';
    sends.push(sentBefore(1), sentBefore(2), sentBefore(3));

    expect(
      await service.check(
        STORE_ID,
        request({ category: 'transactional', at: new Date('2026-11-16T16:00:00Z') }),
      ),
    ).toEqual({ action: 'send' });
  });

  it.each(['transactional', 'staff_reply'] as const)(
    'still skips a blocked contact for %s',
    async (category) => {
      contact!.isBlocked = true;

      expect(await service.check(STORE_ID, request({ category }))).toEqual({
        action: 'skip',
        reason: 'blocked',
      });
    },
  );

  it('skips a transactional SMS to a contact with no phone', async () => {
    contact!.hasPhone = false;

    expect(await service.check(STORE_ID, request({ category: 'transactional' }))).toEqual({
      action: 'skip',
      reason: 'no_address',
    });
  });

  it('lets a staff reply through after STOP', async () => {
    consent = 'withdrawn';

    expect(await service.check(STORE_ID, request({ category: 'staff_reply' }))).toEqual({
      action: 'send',
    });
  });

  it('refuses a marketing check outside a store transaction', async () => {
    isTransactionOpen = false;

    await expect(service.check(STORE_ID, request())).rejects.toMatchObject({
      code: 'STORE_TRANSACTION_REQUIRED',
    });
  });

  it('checks a transactional send outside a store transaction', async () => {
    isTransactionOpen = false;

    expect(await service.check(STORE_ID, request({ category: 'transactional' }))).toEqual({
      action: 'send',
    });
  });

  describe('SMS rules', () => {
    const limit = (perDay: number, on = true) => ({
      ...settings,
      sms: { quietHoursOn: true, dailyLimit: { on, perDay } },
    });
    const NIGHT = new Date('2026-11-16T17:00:00Z'); // 23:00 in Dhaka

    it('defers marketing SMS to the next local midnight once the day limit is used', async () => {
      current = limit(2000);
      smsSentToday = 2000;
      expect(await service.check(STORE_ID, request())).toEqual({
        action: 'defer',
        until: new Date('2026-11-16T18:00:00Z'),
      });
      smsSentToday = 1999;
      expect(await service.check(STORE_ID, request())).toEqual({ action: 'send' });
    });

    it('does not apply the SMS limit when it is off, or to another channel', async () => {
      smsSentToday = 5000;
      current = limit(2000, false);
      expect(await service.check(STORE_ID, request())).toEqual({ action: 'send' });
      current = limit(2000);
      expect(await messengerAt(NOON_DHAKA)).toEqual({ action: 'send' });
    });

    it('lets marketing SMS go out at night when quiet hours are off for SMS only', async () => {
      current = { ...settings, sms: { quietHoursOn: false, dailyLimit: { on: false, perDay: 1 } } };
      expect(await service.check(STORE_ID, request({ at: NIGHT }))).toEqual({ action: 'send' });
      expect((await messengerAt(NIGHT)).action).toBe('defer');
    });

    async function messengerAt(at: Date) {
      const [row] = await service.checkAudience(STORE_ID, {
        contactIds: [CONTACT_ID],
        channel: 'messenger',
        category: 'marketing',
        at,
        windowClosesAtOf: new Map([[CONTACT_ID, new Date(at.getTime() + HOUR)]]),
      });
      return row!.decision;
    }

    it('sends only the messages left today when an audience is checked', async () => {
      current = limit(3);
      smsSentToday = 1;
      const ids = ['a', 'b', 'c', 'd'];
      const checked = await service.checkAudience(STORE_ID, {
        contactIds: ids,
        channel: 'sms',
        category: 'marketing',
        at: NOON_DHAKA,
      });
      expect(checked.map((row) => row.decision.action)).toEqual(['send', 'send', 'defer', 'defer']);
    });

    it('defers a retry once the limit is used', async () => {
      current = limit(10);
      smsSentToday = 10;
      const check = await service.prepareMarketingRetryCheck(STORE_ID, {
        channel: 'sms',
        contactId: CONTACT_ID,
        settings: current,
      });
      expect(check().decision).toEqual({
        action: 'defer',
        until: new Date('2026-11-16T18:00:00Z'),
      });
    });
  });

  describe('WhatsApp rules', () => {
    const whatsapp = (quietHoursOn: boolean, on: boolean, perDay = 1000) => ({
      ...settings,
      whatsapp: { quietHoursOn, dailyLimit: { on, perDay } },
    });
    const NIGHT = new Date('2026-11-16T17:00:00Z'); // 23:00 in Dhaka
    // WhatsApp marketing is held at the template check (CAMP-1) before these rules run, so the
    // two parts are checked directly.
    const limitLeft = (channel: 'sms' | 'whatsapp', rules: StoreSendingSettings) =>
      (
        service as unknown as {
          dailyLimitLeft: (
            storeId: string,
            channel: string,
            at: Date,
            settings: StoreSendingSettings,
          ) => Promise<{ left: number; resetsAt: Date } | undefined>;
        }
      ).dailyLimitLeft(STORE_ID, channel, NOON_DHAKA, rules);

    it('defers WhatsApp marketing at night until quiet hours end', () => {
      expect(quietEnd('whatsapp', NIGHT, whatsapp(true, true))).toEqual(
        new Date('2026-11-17T03:00:00Z'),
      );
    });

    it('lets WhatsApp marketing go out at night with its own switch off, while SMS still waits', () => {
      const rules = whatsapp(false, true);
      expect(quietEnd('whatsapp', NIGHT, rules)).toBeUndefined();
      expect(quietEnd('sms', NIGHT, rules)).toEqual(new Date('2026-11-17T03:00:00Z'));
    });

    it('counts WhatsApp sends, not SMS, and runs out at the limit until local midnight', async () => {
      smsSentToday = 1000;
      const used = await limitLeft('whatsapp', whatsapp(true, true));
      expect(countedChannels).toEqual(['whatsapp']);
      expect(used).toEqual({ left: 0, resetsAt: new Date('2026-11-16T18:00:00Z') });
      smsSentToday = 999;
      expect((await limitLeft('whatsapp', whatsapp(true, true)))?.left).toBe(1);
    });

    it('has no WhatsApp limit when it is off, and the SMS limit ignores the WhatsApp one', async () => {
      smsSentToday = 5000;
      expect(await limitLeft('whatsapp', whatsapp(true, false))).toBeUndefined();
      expect((await limitLeft('sms', whatsapp(true, false)))?.left).toBe(-3000);
    });
  });
});
