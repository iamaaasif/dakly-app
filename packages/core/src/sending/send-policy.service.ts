import { Inject, Injectable } from '@nestjs/common';

import type { recipientSkipReasons } from '@dakly/contracts/campaigns';
import { releaseOneMessagingChannels } from '@dakly/contracts/channels';
import type { messageSendCategories } from '@dakly/contracts/chats';
import type { ConsentChannel, ConsentStatus, ContactKind } from '@dakly/contracts/contacts';
import type { SendingSettings } from '@dakly/contracts/stores';

import { ConsentService } from '../consents/consent.service';
import { ContactsService } from '../contacts/contacts.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError, PLATFORM_ERRORS } from '../platform/errors/app-error';
import { DAY_MS, HOUR_MS, startOfDayIn } from '../platform/time';
import { type StoreSendingSettings, StoresService } from '../stores/stores.service';
import { type MarketingSend, SendingRepository } from './sending.repository';

export type SendCategory = (typeof messageSendCategories)[number];
export type SendChannel = Exclude<ConsentChannel, 'email'>;
export type SkipReason = (typeof recipientSkipReasons)[number];

export type SendRequest = {
  contactId: string;
  channel: SendChannel;
  category: SendCategory;
  at: Date;
  // An approved WhatsApp template may open a chat whose 24-hour window is closed.
  sendsTemplate?: boolean;
  // A campaign sends to the number saved in whatsapp_phone; a workflow step sends to the chat.
  toWhatsappPhone?: boolean;
};

export type SendDecision =
  { action: 'send' } | { action: 'defer'; until: Date } | { action: 'skip'; reason: SkipReason };

// A window closes at a different time for each contact, so an audience brings them by contact.
export type AudienceRequest = Omit<SendRequest, 'contactId'> & {
  contactIds: string[];
  windowClosesAtOf?: ReadonlyMap<string, Date>;
};
// The phone, or the WhatsApp number, is frozen as the destination of a campaign recipient.
export type AudienceDecision = { contactId: string; phone: string | null; decision: SendDecision };
type CapReadOptions = {
  dispatch?: boolean;
  excludeCampaignRecipientId?: string;
  excludeWorkflowStepId?: string;
  includeCommittedFuture?: boolean;
};
type SendWindow = { windowClosesAt?: Date | null; excludeCampaignRecipientId?: string };

// The most contacts one checkAudience call takes: its consent read's limit.
export const AUDIENCE_PAGE_SIZE = ConsentService.AUDIENCE_LIMIT;

const SEND: SendDecision = { action: 'send' };
const WEEK_MS = 7 * 24 * HOUR_MS;

function skip(reason: SkipReason): SendDecision {
  return { action: 'skip', reason };
}

// The final send gate (A1): campaigns, workflows and staff replies call it in the transaction
// that moves a message to sending, and nothing else decides these rules.
@Injectable()
export class SendPolicyService {
  constructor(
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(ConsentService) private readonly consents: ConsentService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(SendingRepository) private readonly repository: SendingRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // Check eligibility and freeze the destination after the contact locks.
  async checkForSend(
    storeId: string,
    request: Omit<SendRequest, 'at'> & SendWindow,
    lockedContactExists?: boolean,
  ) {
    this.requireTransaction();
    if (!releaseOneMessagingChannels.includes(request.channel))
      return { decision: skip('no_address'), destination: null, at: this.clock.now() };
    const exists = lockedContactExists ?? (await this.lockForDispatch(storeId, request.contactId));
    const at = this.clock.now();
    if (!exists) return { decision: skip('no_address'), destination: null, at };
    const [checked] = await this.evaluateAudience(
      storeId,
      { ...request, contactIds: [request.contactId], at },
      {
        includeCommittedFuture: true,
        excludeCampaignRecipientId: request.excludeCampaignRecipientId,
      },
    );
    return { decision: checked!.decision, destination: checked!.phone, at };
  }

  // Workflow gates take this lock before locking the workflow, then pass the result to the check.
  async lockForDispatch(storeId: string, contactId: string) {
    this.requireTransaction();
    await this.repository.lockContact(storeId, contactId);
    try {
      await this.contacts.lockForConsent(storeId, [contactId]);
      return true;
    } catch (error) {
      if (error instanceof AppError && error.code === 'CONTACT_NOT_FOUND') return false;
      throw error;
    }
  }

  async check(storeId: string, request: SendRequest & SendWindow): Promise<SendDecision> {
    if (request.category === 'marketing') this.requireTransaction();
    if (!releaseOneMessagingChannels.includes(request.channel)) return skip('no_address');
    const reason = await this.recipientReason(storeId, request);
    if (reason) return skip(reason);
    if (request.category !== 'marketing') return SEND;

    // Quiet hours come before the cap, so a deferred message is counted when it is sent.
    const settings = await this.stores.sendingSettings(storeId);
    const quietUntil = quietEnd(request.channel, request.at, settings);
    if (quietUntil) return { action: 'defer', until: quietUntil };
    const limit = await this.dailyLimitLeft(storeId, request.channel, request.at, settings);
    if (limit && limit.left <= 0) return { action: 'defer', until: limit.resetsAt };
    await this.repository.lockContact(storeId, request.contactId);
    const sends = await this.listWeekOfSends(storeId, [request.contactId], request.at, {
      dispatch: true,
    });
    return capReached(sends, request, settings.frequencyCap) ? skip('frequency_cap') : SEND;
  }

  private async recipientReason(
    storeId: string,
    request: SendRequest & SendWindow,
  ): Promise<SkipReason | undefined> {
    const contact = await this.contacts.findRecipient(storeId, request.contactId);
    const [consent] =
      contact && request.category === 'marketing'
        ? await this.consents.current(storeId, [request.contactId], request.channel)
        : [];
    return recipientSkip(contact, consent?.status, request);
  }

  // The recipient and workflow stay locked while the runner prepares the final time and cap check.
  async recheckRetryRecipient(
    storeId: string,
    request: Omit<SendRequest, 'at'>,
    lockedContactExists?: boolean,
  ) {
    this.requireTransaction();
    if (!releaseOneMessagingChannels.includes(request.channel))
      return { decision: skip('no_address'), at: this.clock.now() };
    const exists = lockedContactExists ?? (await this.lockForDispatch(storeId, request.contactId));
    const at = this.clock.now();
    const reason = exists ? await this.recipientReason(storeId, { ...request, at }) : 'no_address';
    return { decision: reason ? skip(reason) : SEND, at };
  }

  // Prepare cap evidence under the contact lock using settings locked at the start of the gate.
  async prepareMarketingRetryCheck(
    storeId: string,
    {
      contactId,
      workflowStepId,
      campaignRecipientId,
      channel,
      settings,
    }: {
      contactId: string;
      channel: SendRequest['channel'];
      workflowStepId?: string;
      campaignRecipientId?: string;
      settings: StoreSendingSettings;
    },
  ) {
    this.requireTransaction();
    const { frequencyCap } = settings;
    const sends = await this.listWeekOfSends(storeId, [contactId], this.clock.now(), {
      excludeWorkflowStepId: workflowStepId,
      excludeCampaignRecipientId: campaignRecipientId,
      includeCommittedFuture: true,
    });
    const limit = await this.dailyLimitLeft(storeId, channel, this.clock.now(), settings);
    return (): { decision: SendDecision; at: Date } => {
      const at = this.clock.now();
      const until = quietEnd(channel, at, settings);
      if (until) return { decision: { action: 'defer', until }, at };
      if (limit && limit.left <= 0)
        return { decision: { action: 'defer', until: limit.resetsAt }, at };
      const weekStart = new Date(at.getTime() - WEEK_MS);
      const counted = sends.filter((send) => send.sentAt > weekStart);
      const reached = capReached(counted, { channel, at }, frequencyCap);
      return { decision: reached ? skip('frequency_cap') : SEND, at };
    };
  }

  // Approval freezes these skips with the same rules, a page at a time and with no lock. The
  // check inside the send transaction can still skip a queued recipient, never send a skipped one.
  async checkAudience(storeId: string, request: AudienceRequest): Promise<AudienceDecision[]> {
    return this.evaluateAudience(storeId, request);
  }

  private async evaluateAudience(
    storeId: string,
    {
      contactIds,
      channel,
      category,
      at,
      windowClosesAt,
      windowClosesAtOf,
      sendsTemplate,
      toWhatsappPhone,
    }: AudienceRequest & SendWindow,
    capRead?: CapReadOptions,
  ): Promise<AudienceDecision[]> {
    const contacts = new Map(
      (await this.contacts.findRecipients(storeId, contactIds)).map((row) => [
        row.id,
        { ...row, hasPhone: row.phone !== null, hasWhatsappPhone: row.whatsappPhone !== null },
      ]),
    );
    const isMarketing = category === 'marketing';
    const consents = isMarketing
      ? await this.consents.currentForAudience(storeId, contactIds, channel)
      : [];
    const consentOf = new Map(consents.map((row) => [row.contactId, row.status]));
    const limits = isMarketing
      ? await this.audienceLimits(storeId, { contactIds, channel, at }, capRead)
      : undefined;
    return contactIds.map((contactId) => {
      const contact = contacts.get(contactId);
      const request = {
        channel,
        category,
        at,
        windowClosesAt: windowClosesAtOf?.get(contactId) ?? windowClosesAt,
        sendsTemplate,
        toWhatsappPhone,
      };
      const reason = recipientSkip(contact, consentOf.get(contactId), request);
      const decision = reason ? skip(reason) : (limits?.(contactId) ?? SEND);
      const destination = channel === 'whatsapp' ? contact?.whatsappPhone : contact?.phone;
      return { contactId, phone: destination ?? null, decision };
    });
  }

  // The cap lock must last until the caller marks the message sending and commits.
  private requireTransaction(): void {
    if (!this.transaction.isOpen())
      throw new AppError('STORE_TRANSACTION_REQUIRED', PLATFORM_ERRORS.STORE_TRANSACTION_REQUIRED);
  }

  private async audienceLimits(
    storeId: string,
    { contactIds, channel, at }: Pick<AudienceRequest, 'contactIds' | 'channel' | 'at'>,
    capRead?: CapReadOptions,
  ): Promise<(contactId: string) => SendDecision> {
    const settings = await this.stores.sendingSettings(storeId);
    const quietUntil = quietEnd(channel, at, settings);
    if (quietUntil) return () => ({ action: 'defer', until: quietUntil });
    const limit = await this.dailyLimitLeft(storeId, channel, at, settings);
    let left = limit?.left ?? Infinity;
    const sendsOf = new Map<string, MarketingSend[]>();
    for (const send of await this.listWeekOfSends(storeId, contactIds, at, capRead)) {
      const own = sendsOf.get(send.contactId);
      if (own) own.push(send);
      else sendsOf.set(send.contactId, [send]);
    }
    return (contactId) => {
      if (capReached(sendsOf.get(contactId) ?? [], { channel, at }, settings.frequencyCap))
        return skip('frequency_cap');
      // Each recipient that would be sent uses one of the day's remaining messages.
      if (left-- <= 0 && limit) return { action: 'defer', until: limit.resetsAt };
      return SEND;
    };
  }

  // How many marketing messages the shop may still send today on SMS or WhatsApp, and when the
  // count starts again.
  private async dailyLimitLeft(
    storeId: string,
    channel: SendChannel,
    at: Date,
    settings: StoreSendingSettings,
  ): Promise<{ left: number; resetsAt: Date } | undefined> {
    if (channel !== 'sms' && channel !== 'whatsapp') return undefined;
    const rules = channelRules(channel, settings);
    if (!rules?.dailyLimit.on) return undefined;
    const dayStart = startOfDayIn(settings.timeZone, at);
    const sent = await this.repository.countChannelSends(storeId, channel, {
      after: new Date(dayStart.getTime() - 1),
      until: at,
    });
    return {
      left: rules.dailyLimit.perDay - sent,
      resetsAt: new Date(dayStart.getTime() + DAY_MS),
    };
  }

  // Live checks count committed rows even if another worker's clock was ahead.
  private listWeekOfSends(
    storeId: string,
    contactIds: string[],
    at: Date,
    capRead?: CapReadOptions,
  ) {
    return this.repository.listMarketingSends(storeId, contactIds, {
      after: new Date(at.getTime() - WEEK_MS),
      until: at,
      ...capRead,
    });
  }
}

// Checks 1 to 4 in feature 09, in order: what the contact, its consent and the channel decide.
function recipientSkip(
  contact:
    | {
        kind: ContactKind;
        isBlocked: boolean;
        isOverPlanLimit: boolean;
        hasPhone: boolean;
        hasWhatsappPhone: boolean;
      }
    | undefined,
  consent: ConsentStatus | undefined,
  {
    channel,
    category,
    at,
    windowClosesAt,
    sendsTemplate,
    toWhatsappPhone,
  }: Pick<SendRequest, 'channel' | 'category' | 'at' | 'sendsTemplate' | 'toWhatsappPhone'> &
    SendWindow,
): SkipReason | undefined {
  if (!contact) return 'no_address';
  if (contact.isBlocked) return 'blocked';
  if (category === 'marketing') {
    if (contact.kind === 'not_customer') return 'not_customer';
    if (contact.isOverPlanLimit) return 'over_plan_limit';
    if (consent !== 'granted') return 'no_consent';
  }
  if (!hasAddress(contact, channel, toWhatsappPhone)) return 'no_address';
  if (!windowAllowsSend({ channel, category, at, sendsTemplate }, windowClosesAt))
    return 'window_closed';
  return undefined;
}

function hasAddress(
  contact: { hasPhone: boolean; hasWhatsappPhone: boolean },
  channel: SendChannel,
  toWhatsappPhone: boolean | undefined,
): boolean {
  if (channel === 'sms') return contact.hasPhone;
  return channel !== 'whatsapp' || !toWhatsappPhone || contact.hasWhatsappPhone;
}

// A WhatsApp marketing message is an approved template, which reaches a person at any time. A
// reply of any other kind needs an open 24-hour window.
function windowAllowsSend(
  {
    channel,
    category,
    at,
    sendsTemplate,
  }: Pick<SendRequest, 'channel' | 'category' | 'at' | 'sendsTemplate'>,
  closesAt?: Date | null,
): boolean {
  if (channel === 'sms') return true;
  // A template reaches a person at any time. Marketing has no other way out on WhatsApp.
  if (channel === 'whatsapp' && sendsTemplate) return true;
  if (channel === 'whatsapp' && category === 'marketing') return false;
  return !!closesAt && at < closesAt;
}

function capReached(
  sends: MarketingSend[],
  { channel, at }: Pick<SendRequest, 'channel' | 'at'>,
  { perChannelPerDay, perSevenDays }: SendingSettings['frequencyCap'],
): boolean {
  const dayStart = new Date(at.getTime() - 24 * HOUR_MS);
  const onChannelToday = sends.filter(
    (send) => send.channel === channel && send.sentAt > dayStart,
  ).length;
  return onChannelToday >= perChannelPerDay || sends.length >= perSevenDays;
}

export function quietEnd(
  channel: SendChannel,
  at: Date,
  settings: StoreSendingSettings,
): Date | undefined {
  if (channelRules(channel, settings)?.quietHoursOn === false) return undefined;
  return quietHoursEnd(at, settings.quietHours, settings.timeZone);
}

// Messenger and Instagram have no rules of their own; they keep the shared hours.
function channelRules(channel: SendChannel, { sms, whatsapp }: StoreSendingSettings) {
  if (channel === 'sms') return sms;
  return channel === 'whatsapp' ? whatsapp : undefined;
}

// Quiet hours always span midnight.
function quietHoursEnd(
  at: Date,
  { startHour, endHour }: SendingSettings['quietHours'],
  timeZone: string,
): Date | undefined {
  const local = localClock(at, timeZone);
  if (local.hour >= endHour && local.hour < startHour) return undefined;
  const hoursToEnd = (endHour - local.hour + 24) % 24;
  const intoHour = (local.minute * 60 + local.second) * 1000 + at.getUTCMilliseconds();
  return new Date(at.getTime() + hoursToEnd * HOUR_MS - intoHour);
}

function localClock(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((entry) => entry.type === type)?.value);
  return { hour: part('hour'), minute: part('minute'), second: part('second') };
}
