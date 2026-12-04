import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AutomationGraph, AutomationStep } from '@dakly/contracts/automations/graph';
import { automationTemplates } from '@dakly/contracts/automations/templates';
import { releaseOneMessagingChannels } from '@dakly/contracts/channels';

import type { AuditService } from '../audit/audit.service';
import type { CommentAutomationRepliesService } from '../comments/comment-automation-replies.service';
import type { ConsentService } from '../consents/consent.service';
import type { ContactsService } from '../contacts/contacts.service';
import type { LinksService, NewTrackedLink } from '../links/links.service';
import type {
  MessagingService,
  OutgoingMessage,
  PreparedSms,
} from '../messaging/messaging.service';
import type { NotificationsService, NotifyInput } from '../notifications/notifications.service';
import type { BuyerOrdersService } from '../orders/buyer-orders.service';
import type { OrderConfirmationService } from '../orders/order-confirmation.service';
import type { OrderReportingService } from '../orders/order-reporting.service';
import type { Clock } from '../platform/clock';
import * as env from '../platform/config/env';
import type { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import type { ErrorReporter } from '../platform/logging/error-reporter';
import { runWithJobContext } from '../platform/logging/job-context';
import type { SegmentsService } from '../segments/segments.service';
import {
  type SendDecision,
  SendPolicyService,
  type SkipReason,
} from '../sending/send-policy.service';
import type { StoresService } from '../stores/stores.service';
import type { WalletService } from '../wallets/wallet.service';
import type { WhatsAppTemplateLookupService } from '../whatsapp-templates/whatsapp-template-lookup.service';
import { AutomationActionsService } from './automation-actions.service';
import { AutomationConditionsService } from './automation-conditions.service';
import { AutomationMessengerSendService } from './automation-messenger-send.service';
import { AutomationOrderTextService } from './automation-order-text.service';
import type {
  AutomationRunsRepository,
  ClaimedRun,
  NewRunStep,
  RunChange,
  RunClaim,
  RunStepChange,
} from './automation-runs.repository';
import { AutomationRunsService } from './automation-runs.service';
import { AutomationSendRetryService } from './automation-send-retry.service';
import { AutomationSmsDeliveryService } from './automation-sms-delivery.service';
import type { AutomationsService } from './automations.service';

const STORE_ID = '0196f5a2-3c4d-7e8f-9a0b-1c2d3e4f5a01';
const RUN_ID = '0196f5a2-3c4d-7e8f-9a0b-1c2d3e4f5a02';
const CONTACT_ID = '0196f5a2-3c4d-7e8f-9a0b-1c2d3e4f5a03';
const SEGMENT_ID = '0196f5a2-3c4d-7e8f-9a0b-1c2d3e4f5a04';
const AUTOMATION_ID = '0196f5a2-3c4d-7e8f-9a0b-1c2d3e4f5a05';
const ORDER_ID = '0196f5a2-3c4d-7e8f-9a0b-1c2d3e4f5a06';
const HOUR = 60 * 60 * 1000;
// Monday 16 November 2026, 11:00 in Dhaka (UTC+6).
const now = new Date('2026-11-16T05:00:00Z');
const claimedAt = new Date('2026-11-16T04:59:00Z');
const end: AutomationStep = { kind: 'exit' };
const wait: AutomationStep = {
  kind: 'wait',
  wait: { until: 'duration', minutes: 60 },
  next: 'end',
};

function graphWith(first: AutomationStep): AutomationGraph {
  return {
    trigger: { key: 'consent_given', filters: [] },
    reEntry: { rule: 'once' },
    workflowFilters: [],
    goal: null,
    exitConditions: [],
    firstStepKey: 'first',
    steps: { first, yes: end, no: end, end },
  };
}

// One claimed run in memory. A move applies only under the claim it was given, as in Postgres.
class FakeRunsRepository {
  run!: ClaimedRun & { id: string; lastError?: string | null };
  steps: (NewRunStep & Pick<RunStepChange, 'providerMessageId'>)[] = [];

  constructor(readonly schedulerTime: () => Promise<Date>) {}

  async findRun(_storeId: string, runId: string) {
    return runId === this.run.id ? this.run : undefined;
  }

  async moveRun(_storeId: string, claim: RunClaim, change: RunChange) {
    const { run } = this;
    if (
      run.status !== 'running' ||
      run.currentStepKey !== claim.stepKey ||
      run.claimedAt?.getTime() !== claim.claimedAt.getTime()
    )
      return false;
    this.run = { ...run, ...change };
    return true;
  }

  beforeDispatchLock: () => void = () => undefined;

  async moveRunIfLive(
    storeId: string,
    claim: RunClaim,
    change: RunChange,
    gate?: 'first_send' | 'retry',
  ) {
    if (gate) this.beforeDispatchLock();
    const { automationStatus, isVersionStopped } = this.run;
    if (automationStatus !== 'active' || isVersionStopped) return false;
    return this.moveRun(storeId, claim, change);
  }

  async startWork(storeId: string, claim: RunClaim, claimedAt: Date) {
    if (!(await this.moveRun(storeId, claim, { status: 'running', claimedAt }))) return undefined;
    this.run = { ...this.run, attempts: this.run.attempts + 1 };
    return { attempts: this.run.attempts, claimedAt };
  }

  async insertStep(_storeId: string, _runId: string, _contactId: string, step: NewRunStep) {
    this.steps.push(step);
  }

  async listSentSteps() {
    return [];
  }

  async findSendingStep(_storeId: string, _runId: string, stepKey: string) {
    const step = this.steps.find((row) => row.stepKey === stepKey && row.outcome === 'sending');
    return (
      step && {
        id: step.id!,
        firstTriedAt: step.firstTriedAt ?? null,
        latestDispatchAt: step.sentAt ?? null,
        optOutUrl: step.optOutUrl ?? null,
        destinationHash: step.destinationHash ?? null,
        providerMessageId: step.providerMessageId ?? null,
      }
    );
  }

  async changeStep(_storeId: string, _runId: string, stepKey: string, change: RunStepChange) {
    const retryDetails =
      change.outcome === 'sending' ? {} : { destinationHash: null, optOutUrl: null };
    this.steps = this.steps.map((row) =>
      row.stepKey === stepKey ? { ...row, ...change, ...retryDetails } : row,
    );
  }
}

const send: AutomationStep = {
  kind: 'send',
  category: 'marketing',
  channels: ['sms'],
  message: { text: 'নতুন কালেকশন এসেছে', buttons: [] },
  ifNotReachable: 'skip',
  reviewBeforeSending: false,
  next: 'end',
};
const optOutUrl = 'https://links.dakly.test/s/Ab3dE6gH';
const redirectUrl = 'https://links.dakly.test/Rt4rE1xY';

describe('AutomationRunsService', () => {
  const jobId = 'workflow-job-lease-1';
  const reportJob = vi.fn();
  let repository: FakeRunsRepository;
  let tags: string[];
  let segmentMembers: string[];
  let placedOrder: boolean;
  let clockNow: Date;
  let databaseNow: Date | undefined;
  let decision: SendDecision;
  let recheckReason: SkipReason | undefined;
  let recheckDefer: Date | undefined;
  let duringRecheck: () => void;
  let duringPhoneRead: () => void;
  let finalQuietUntil: Date | undefined;
  let contactPhone: string;
  let websiteUrl: string | null;
  let sent: OutgoingMessage[];
  let chatRoutes: Record<'messenger' | 'instagram', { lastInboundAt: Date } | undefined>;
  let savedLinks: NewTrackedLink[];
  let chatSent: { channel: string; buttons?: unknown[]; content: string }[];
  let unreachableChannels: string[];
  let senderLookupError: Error | undefined;
  let providerError: Error | undefined;
  let schedulerUnavailable: 'during submission' | 'after authorization' | undefined;
  let submissionChecked: boolean;
  let submissionCommitted: boolean;
  let failAfterPause: boolean;
  let balance: number;
  let ledger: { key: string; kind: 'reserve' | 'charge' | 'release'; quantity: number }[];
  let pausedForBalance: string[];
  let service: AutomationRunsService;
  let checkForSend: SendPolicyService['checkForSend'];
  let notices: { storeId: string; notice: NotifyInput }[];

  function enableSmsFixture() {
    const includes = releaseOneMessagingChannels.includes.bind(releaseOneMessagingChannels);
    vi.spyOn(releaseOneMessagingChannels, 'includes').mockImplementation(
      (channel) => channel === 'sms' || includes(channel),
    );
  }

  function start(first: AutomationStep, change: Partial<ClaimedRun> = {}, runId = RUN_ID) {
    repository.run = {
      id: runId,
      automationId: AUTOMATION_ID,
      templateKey: null,
      contactId: CONTACT_ID,
      triggerKey: 'trigger-1',
      status: 'running',
      currentStepKey: 'first',
      claimedAt,
      wakeAt: claimedAt,
      attempts: 0,
      graph: graphWith(first),
      isVersionStopped: false,
      automationStatus: 'active',
      balanceResumedAt: null,
      hasBalanceResumeSendAllowance: false,
      reviewApprovedStepKey: null,
      lastError: 'The SMS provider did not answer; trying again',
      ...change,
    };
    return service.continueRun(
      STORE_ID,
      { runId, stepKey: 'first', claimedAt },
      { kind: 'system' },
    );
  }

  let obsoleteWork = false;
  let duringTagsRead: () => void;

  beforeEach(() => {
    obsoleteWork = false;
    duringTagsRead = () => undefined;
    websiteUrl = null;
    placedOrder = false;
    reportJob.mockClear();
    vi.spyOn(env, 'loadEnv').mockReturnValue({
      CODE_HASH_KEY: Buffer.alloc(32, 5).toString('base64'),
    } as env.Env);
    repository = new FakeRunsRepository(async () => {
      const during = schedulerUnavailable === 'during submission' && submissionChecked;
      const after = schedulerUnavailable === 'after authorization' && submissionCommitted;
      if ((during || after) && !sent.length)
        throw new Error('Scheduler clock unavailable before provider dispatch');
      return databaseNow ?? clockNow;
    });
    tags = [];
    segmentMembers = [];
    clockNow = now;
    databaseNow = undefined;
    decision = { action: 'send' };
    recheckReason = undefined;
    recheckDefer = undefined;
    duringRecheck = () => undefined;
    duringPhoneRead = () => undefined;
    finalQuietUntil = undefined;
    contactPhone = '01712345678';
    sent = [];
    chatRoutes = { messenger: undefined, instagram: undefined };
    chatSent = [];
    unreachableChannels = [];
    notices = [];
    providerError = undefined;
    schedulerUnavailable = undefined;
    submissionChecked = false;
    submissionCommitted = false;
    failAfterPause = false;
    senderLookupError = undefined;
    balance = 10;
    ledger = [];
    // Reservations by key, as the ledger keeps them; a repeated key changes nothing.
    const wallets = {
      lockForReservation: async () => undefined,
      reserve: async (
        _storeId: string,
        { quantity, idempotencyKey }: { quantity: number; idempotencyKey: string },
      ) => {
        if (ledger.some((entry) => entry.key === idempotencyKey)) return;
        if (balance < quantity)
          throw new AppError('WALLET_BALANCE_TOO_LOW', { status: 409, message: 'Too low' });
        balance -= quantity;
        ledger.push({ key: idempotencyKey, kind: 'reserve', quantity });
      },
      findByIdempotencyKey: async (_storeId: string, key: string) =>
        ledger.some((entry) => entry.key === key)
          ? { entryId: key, balanceQuantity: balance }
          : undefined,
      charge: async (
        _storeId: string,
        {
          reservationId,
          quantity,
          idempotencyKey,
        }: { reservationId: string; quantity: number; idempotencyKey: string },
      ) => {
        balance += ledger.find((entry) => entry.key === reservationId)!.quantity - quantity;
        ledger.push({ key: idempotencyKey, kind: 'charge', quantity });
      },
      release: async (
        _storeId: string,
        { reservationId, idempotencyKey }: { reservationId: string; idempotencyKey: string },
      ) => {
        const reserved = ledger.find((entry) => entry.key === reservationId)!.quantity;
        balance += reserved;
        ledger.push({ key: idempotencyKey, kind: 'release', quantity: reserved });
      },
    };
    const contacts = {
      findTags: async () => {
        duringTagsRead();
        return tags;
      },
      findRecipients: async () => [{ phone: contactPhone }],
      getPhoneForSend: async () => {
        duringPhoneRead();
        return contactPhone;
      },
      changeTag: async (
        _storeId: string,
        _contactId: string,
        { tag, change }: { tag: string; change: 'add' | 'remove' },
      ) => {
        tags = change === 'add' ? [...new Set([...tags, tag])] : tags.filter((t) => t !== tag);
      },
    };
    const segments = {
      hasContact: async (_storeId: string, segmentId: string, contactId: string) =>
        segmentId === SEGMENT_ID && segmentMembers.includes(contactId),
    };
    const recheck = (): SendDecision => {
      duringRecheck();
      if (recheckReason) return { action: 'skip', reason: recheckReason };
      return recheckDefer ? { action: 'defer', until: recheckDefer } : { action: 'send' };
    };
    checkForSend = async (_storeId, request) => {
      submissionChecked = true;
      const unreachable = unreachableChannels.includes(request.channel);
      return {
        decision: unreachable ? ({ action: 'skip', reason: 'window_closed' } as const) : decision,
        destination: contactPhone,
        at: clockNow,
      };
    };
    const sendPolicy = {
      lockForDispatch: async () => true,
      check: async () => decision,
      checkForSend: (...args: Parameters<SendPolicyService['checkForSend']>) =>
        checkForSend(...args),
      recheckRetryRecipient: async () => ({ decision: recheck(), at: clockNow }),
      prepareMarketingRetryCheck: async () => () => ({
        decision: finalQuietUntil
          ? { action: 'defer' as const, until: finalQuietUntil }
          : { action: 'send' as const },
        at: clockNow,
      }),
    };
    const stores = {
      sendingSettings: async () => ({ timeZone: 'Asia/Dhaka' }),
      isSuspended: async () => false,
      isWorkObsolete: async () => obsoleteWork,
      settings: async () => ({ websiteUrl }),
    };
    // Like the SMS driver: the same operation key sends nothing new.
    const messaging = {
      hasInboundReplyAfterOperation: async () => false,
      latestChatRoute: async (
        _storeId: string,
        _contactId: string,
        channel: 'messenger' | 'instagram',
      ) => {
        const route = chatRoutes[channel];
        return (
          route && {
            connectionId: 'connection-1',
            identityId: 'identity-1',
            address: 'igsid-1',
            ...route,
          }
        );
      },
      sendCampaignMessage: async (
        _storeId: string,
        input: { channel: string; buttons?: unknown[]; content: string },
      ) => {
        chatSent.push(input);
        return { status: 'sent', externalMessageId: 'mid-1' } as const;
      },
      prepareSender: async (storeId: string) => {
        if (senderLookupError) throw senderLookupError;
        return { storeId, name: undefined };
      },
      prepareSms: async (storeId: string, contactId: string) => ({
        storeId,
        contactId,
        to: contactPhone,
        sender: undefined,
      }),
      send: async (_storeId: string, message: OutgoingMessage, prepared: PreparedSms) => {
        if (message.destination !== undefined && message.destination !== prepared.to)
          throw new AppError('MESSAGING_DESTINATION_CHANGED', {
            status: 409,
            message: "The contact's phone changed after this message was decided",
          });
        if (providerError) throw providerError;
        if (!sent.some((earlier) => earlier.operationKey === message.operationKey))
          sent.push({ ...message, destination: prepared.to });
        return { providerMessageId: 'sms-1', parts: 1, credits: 1 };
      },
    };
    savedLinks = [];
    const links = {
      create: async (_storeId: string, asked: NewTrackedLink[]) => {
        savedLinks.push(...asked);
        return asked.map(({ kind }) => ({
          id: 'link-1',
          code: 'Ab3dE6gH',
          url: kind === 'redirect' ? redirectUrl : optOutUrl,
        }));
      },
      sampleRedirectUrl: () => 'https://links.dakly.test/00000000',
      sampleOptOutUrl: () => 'https://links.dakly.test/s/00000000',
    };
    // The workflow pauses once, for the first run short of credits.
    pausedForBalance = [];
    const automations = {
      pauseForBalance: async (_storeId: string, automationId: string) => {
        if (!pausedForBalance.includes(automationId)) pausedForBalance.push(automationId);
      },
    };
    const transaction = {
      run: async (_storeId: string, work: () => Promise<unknown>) => {
        const result = await work();
        if (submissionChecked) submissionCommitted = true;
        if (failAfterPause && pausedForBalance.length)
          throw new Error('worker stopped after the balance pause committed');
        return result;
      },
    };
    const orders = {
      progress: async () => ({
        isConfirmed: false,
        isCancelled: false,
        isAwaitingConfirmation: true,
      }),
    } as unknown as OrderReportingService;
    const orderText = new AutomationOrderTextService(
      orders,
      {} as OrderConfirmationService,
      {
        notify: async (storeId: string, notice: NotifyInput) => {
          notices.push({ storeId, notice });
        },
      } as NotificationsService,
    );
    const buyerOrders = {
      hasPlacedOrder: async () => placedOrder,
      lastDeliveredProduct: async () => undefined,
    } as BuyerOrdersService;
    const conditions = new AutomationConditionsService(
      segments as unknown as SegmentsService,
      sendPolicy as unknown as SendPolicyService,
      messaging as unknown as MessagingService,
      contacts as unknown as ContactsService,
      orders,
      repository as unknown as AutomationRunsRepository,
      buyerOrders,
      links as unknown as LinksService,
    );
    service = new AutomationRunsService(
      repository as unknown as AutomationRunsRepository,
      transaction as unknown as StoreTransaction,
      contacts as unknown as ContactsService,
      sendPolicy as unknown as SendPolicyService,
      stores as unknown as StoresService,
      messaging as unknown as MessagingService,
      orderText,
      links as unknown as LinksService,
      wallets as unknown as WalletService,
      new AutomationSmsDeliveryService(
        messaging as unknown as MessagingService,
        wallets as unknown as WalletService,
        { reportJob } as unknown as ErrorReporter,
        repository as unknown as AutomationRunsRepository,
      ),
      new AutomationSendRetryService(
        repository as unknown as AutomationRunsRepository,
        transaction as unknown as StoreTransaction,
        stores as unknown as StoresService,
        sendPolicy as unknown as SendPolicyService,
        contacts as unknown as ContactsService,
        conditions,
      ),
      new AutomationMessengerSendService(
        messaging as unknown as MessagingService,
        sendPolicy as unknown as SendPolicyService,
        orderText,
        repository as unknown as AutomationRunsRepository,
        { check: async () => ({ problem: 'unused' }) } as unknown as WhatsAppTemplateLookupService,
        contacts as unknown as ContactsService,
        links as unknown as LinksService,
        stores as unknown as StoresService,
        buyerOrders,
        { sameCategory: async () => undefined, boughtTogether: async () => undefined },
      ),
      conditions,
      automations as unknown as AutomationsService,
      new AutomationActionsService(
        {} as CommentAutomationRepliesService,
        contacts as unknown as ContactsService,
        { record: async () => undefined } as AuditService,
        { createFromAutomation: async () => true },
        { notify: async () => undefined },
        { handOverFromWorkflow: async () => 'no_active_chat' },
      ),
      { scheduleEventWait: async () => undefined },
      { hasHigherPriority: async () => false },
    );
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['an open window', '2026-11-15T19:00:00Z', '2026-11-16T17:00:00Z'],
    ['a window past the lead time', '2026-11-15T06:30:00Z', '2026-11-16T05:00:00Z'],
    ['a closed window', '2026-11-14T22:00:00Z', '2026-11-16T05:00:00Z'],
  ])('schedules the Messenger closing wait for %s', async (_case, inbound, wakeAt) => {
    chatRoutes.messenger = { lastInboundAt: new Date(inbound) };
    chatRoutes.instagram = { lastInboundAt: new Date('2026-11-16T04:00:00Z') };

    const next = await start({
      kind: 'wait',
      wait: { until: 'window_closing', minutesBefore: 60 },
      next: 'end',
    });

    expect(next).toBeUndefined();
    expect(repository.run).toMatchObject({
      status: 'waiting',
      currentStepKey: 'end',
      wakeAt: new Date(wakeAt),
    });
  });

  it.each([
    [{ until: 'duration', minutes: 90 }, '2026-11-16T06:30:00.000Z'],
    [
      { until: 'event', event: 'tapped', stepKey: 'first', timeoutMinutes: 60 },
      '2026-11-16T06:00:00.000Z',
    ],
    [{ until: 'window_closing', minutesBefore: 60 }, '2026-11-16T05:00:00.000Z'],
    [{ until: 'time_of_day', time: '12:30' }, '2026-11-16T06:30:00.000Z'],
    [{ until: 'time_of_day', time: '10:00' }, '2026-11-17T04:00:00.000Z'],
    [{ until: 'time_of_day', time: '11:00' }, '2026-11-16T05:00:00.000Z'],
    [{ until: 'weekday', weekday: 'wed', time: '09:00' }, '2026-11-18T03:00:00.000Z'],
    [{ until: 'weekday', weekday: 'mon', time: '10:00' }, '2026-11-23T04:00:00.000Z'],
    [{ until: 'weekday', weekday: 'mon', time: '20:00' }, '2026-11-16T14:00:00.000Z'],
  ] as const)(
    'waits for %o until %s in store time and moves to the next step',
    async (until, wakeAt) => {
      const next = await start({ kind: 'wait', wait: until, next: 'end' });

      expect(next).toBeUndefined();
      expect(repository.run).toMatchObject({
        status: 'waiting',
        currentStepKey: 'end',
        wakeAt: new Date(wakeAt),
        attempts: 0,
        lastError: null,
      });
      expect(repository.steps).toEqual([{ stepKey: 'first', kind: 'wait', outcome: 'scheduled' }]);
    },
  );

  it('picks the same random path for the same run and splits many runs by the percentages', async () => {
    const split: AutomationStep = {
      kind: 'random_split',
      paths: [
        { percent: 30, next: 'yes' },
        { percent: 70, next: 'no' },
      ],
    };
    const first = await start(split);
    expect((await start(split))!.stepKey).toBe(first!.stepKey);
    expect(first).toEqual({ runId: RUN_ID, stepKey: first!.stepKey, claimedAt: now });

    let yes = 0;
    for (let index = 0; index < 1000; index++) {
      const runId = `0196f5a2-3c4d-7e8f-9a0b-${String(index).padStart(12, '0')}`;
      if ((await start(split, {}, runId))!.stepKey === 'yes') yes++;
    }
    expect(yes).toBeGreaterThan(250);
    expect(yes).toBeLessThan(350);
  });

  it('retires an old claimed step without sending or recording a new attempt', async () => {
    obsoleteWork = true;
    expect(await start(send)).toBeUndefined();
    expect(repository.run).toMatchObject({
      status: 'failed',
      lastError: 'This workflow run was retired when the shop closed',
    });
    expect(repository.steps).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('ends the run at an exit step', async () => {
    await start(end);

    expect(repository.run).toMatchObject({ status: 'done', finishedAt: now, lastError: null });
    expect(repository.steps).toEqual([{ stepKey: 'first', kind: 'exit', outcome: 'done' }]);
  });

  it.each([
    [{ isVersionStopped: true }, 'version_stopped'],
    [{ automationStatus: 'archived' }, 'archived'],
  ] as const)('exits a run when %o', async (change, exitReason) => {
    await start(wait, change);

    expect(repository.run).toMatchObject({ status: 'exited', exitReason, finishedAt: now });
    expect(repository.steps).toEqual([]);
  });

  it('holds a run of a paused workflow on its step with its wake time', async () => {
    await start(wait, { automationStatus: 'paused' });

    expect(repository.run).toMatchObject({
      status: 'waiting',
      currentStepKey: 'first',
      wakeAt: claimedAt,
    });
    expect(repository.steps).toEqual([]);
  });

  it('fails a run whose step job started more than 10 times without a committed step', async () => {
    await start(wait, { attempts: 9 });
    expect(repository.run.status).toBe('waiting');

    await start(wait, { attempts: 10 });
    expect(repository.run).toMatchObject({
      status: 'failed',
      lastError: 'This step failed too many times in a row',
    });
  });

  it('changes nothing for a worker whose claim was taken over', async () => {
    await start(end);
    repository.run = { ...repository.run, status: 'running', claimedAt: now };
    repository.steps = [];

    const next = await service.continueRun(
      STORE_ID,
      { runId: RUN_ID, stepKey: 'first', claimedAt },
      { kind: 'system' },
    );

    expect(next).toBeUndefined();
    expect(repository.run).toMatchObject({ status: 'running', claimedAt: now });
    expect(repository.steps).toEqual([]);
  });
  describe('conditions and exits', () => {
    const condition: AutomationStep = {
      kind: 'condition',
      paths: [
        { condition: { kind: 'in_segment', segmentId: SEGMENT_ID }, next: 'yes' },
        { condition: { kind: 'has_tag', tag: 'vip' }, next: 'no' },
      ],
      elseNext: 'end',
    };
    const withGraph = (graph: Partial<AutomationGraph>) => ({
      graph: { ...graphWith(wait), ...graph },
    });

    it('takes the first path that holds, then a later one, then Else', async () => {
      tags = ['vip'];
      segmentMembers = [CONTACT_ID];
      expect(await start(condition)).toEqual({ runId: RUN_ID, stepKey: 'yes', claimedAt: now });
      segmentMembers = [];
      expect(await start(condition)).toMatchObject({ stepKey: 'no' });
      tags = [];
      expect(await start(condition)).toMatchObject({ stepKey: 'end' });
      expect(repository.steps.map((step) => step.outcome)).toEqual(['path_1', 'path_2', 'else']);
    });

    it('holds reachable when the gate would send a transactional message on the channel', async () => {
      const reachable: AutomationStep = {
        kind: 'condition',
        paths: [{ condition: { kind: 'reachable', channel: 'sms' }, next: 'yes' }],
        elseNext: 'end',
      };
      expect(await start(reachable)).toMatchObject({ stepKey: 'yes' });
    });

    it('chooses the order path only when the customer placed an order', async () => {
      const condition: AutomationStep = {
        kind: 'condition',
        paths: [
          { condition: { kind: 'replied', stepKey: 'first', buttonKeys: [] }, next: 'yes' },
          { condition: { kind: 'placed_order' }, next: 'no' },
        ],
        elseNext: 'end',
      };
      expect(await start(condition)).toMatchObject({ stepKey: 'end' });
      placedOrder = true;
      expect(await start(condition)).toMatchObject({ stepKey: 'no' });
    });

    it('exits on the goal before an exit condition, then on a failing workflow filter', async () => {
      tags = ['ordered', 'vip'];
      const goals = {
        goal: { kind: 'got_tag', tag: 'ordered' },
        exitConditions: [{ kind: 'got_tag', tag: 'vip' }],
      } as const;
      await start(wait, withGraph({ goal: goals.goal, exitConditions: [...goals.exitConditions] }));
      expect(repository.run).toMatchObject({ status: 'exited', exitReason: 'goal' });

      await start(wait, withGraph({ exitConditions: [...goals.exitConditions] }));
      expect(repository.run).toMatchObject({ status: 'exited', exitReason: 'exit_condition' });

      await start(wait, withGraph({ workflowFilters: [{ kind: 'has_tag', tag: 'gold' }] }));
      expect(repository.run).toMatchObject({ status: 'exited', exitReason: 'workflow_filter' });
      expect(repository.steps).toEqual([]);
    });
  });

  it.each([false, true])(
    'skips a disabled legacy SMS step when review before sending is %s',
    async (reviewBeforeSending) => {
      const releasePolicy = new SendPolicyService(
        {} as ContactsService,
        {} as ConsentService,
        {} as StoresService,
        {} as ConstructorParameters<typeof SendPolicyService>[3],
        { isOpen: () => true } as StoreTransaction,
        { now: () => clockNow } as Clock,
      );
      checkForSend = releasePolicy.checkForSend.bind(releasePolicy);
      senderLookupError = new Error('Disabled SMS should not look up a sender');

      expect(await start({ ...send, reviewBeforeSending })).toMatchObject({ stepKey: 'end' });

      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'skipped', skipReason: 'no_address' }),
      ]);
      expect(sent).toEqual([]);
      expect(ledger).toEqual([]);
    },
  );

  it('notifies order staff when a COD confirmation cannot reach the customer in chat', async () => {
    const ask = automationTemplates.cod_order_confirmation.graph.steps.ask!;
    chatRoutes.messenger = { lastInboundAt: new Date(now.getTime() - 30 * HOUR) };
    unreachableChannels = ['messenger'];

    await start(ask, {
      templateKey: 'cod_order_confirmation',
      triggerOrderId: ORDER_ID,
    });

    expect(repository.steps).toEqual([
      expect.objectContaining({ outcome: 'skipped', skipReason: 'window_closed' }),
    ]);
    expect(chatSent).toEqual([]);
    expect(sent).toEqual([]);
    expect(notices).toEqual([
      {
        storeId: STORE_ID,
        notice: expect.objectContaining({
          type: 'order_confirmation_needs_staff',
          category: 'fix_now',
          dedupeKey: `order-confirmation:${ORDER_ID}`,
          recipientPermission: 'orders.edit',
          actionUrl: `/orders?selected=${ORDER_ID}`,
        }),
      },
    ]);
  });

  describe('send', () => {
    beforeEach(enableSmsFixture);

    it('sends SMS after the gate with the opt-out link and the step operation key', async () => {
      const next = await start(send);

      expect(sent).toEqual([
        {
          channel: 'sms',
          contactId: CONTACT_ID,
          body: `নতুন কালেকশন এসেছে\n${optOutUrl}`,
          operationKey: `run:${RUN_ID}:first`,
          destination: '01712345678',
        },
      ]);
      expect(next).toEqual({ runId: RUN_ID, stepKey: 'end', claimedAt: now });
      expect(repository.steps).toEqual([
        expect.objectContaining({
          stepKey: 'first',
          kind: 'send',
          category: 'marketing',
          channel: 'sms',
          optOutUrl: null,
          destinationHash: null,
          outcome: 'sent',
          providerMessageId: 'sms-1',
          sentAt: now,
        }),
      ]);
    });

    it('dispatches without another clock read after authorizing submission', async () => {
      schedulerUnavailable = 'after authorization';

      await start(send);

      expect(submissionCommitted).toBe(true);
      expect(sent).toHaveLength(1);
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sent' })]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve', 'charge']);
    });

    it('does not call the provider if the final authorization clock read fails', async () => {
      schedulerUnavailable = 'during submission';

      await expect(start(send)).rejects.toThrow('Scheduler clock unavailable');
      expect(sent).toEqual([]);
      expect(repository.steps).toEqual([]);
      expect(ledger).toEqual([]);
    });

    it('lets the replacement worker reserve once after an authorization failure', async () => {
      schedulerUnavailable = 'during submission';
      await expect(start(send)).rejects.toThrow('Scheduler clock unavailable');
      schedulerUnavailable = undefined;
      repository.run = { ...repository.run, status: 'running', claimedAt: now };
      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );
      expect(sent).toHaveLength(1);
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sent' })]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve', 'charge']);
    });

    it('sends a transactional SMS without an opt-out link', async () => {
      await start({ ...send, category: 'transactional' });

      expect(sent.map((message) => message.body)).toEqual(['নতুন কালেকশন এসেছে']);
    });

    it('waits for the end of quiet hours without writing a step', async () => {
      decision = { action: 'defer', until: new Date('2026-11-17T03:00:00Z') };

      await start(send);

      expect(sent).toEqual([]);
      expect(repository.run).toMatchObject({
        status: 'waiting',
        currentStepKey: 'first',
        wakeAt: new Date('2026-11-17T03:00:00Z'),
      });
      expect(repository.steps).toEqual([]);
    });

    it('skips an unreachable contact and goes on, or exits when the step says so', async () => {
      decision = { action: 'skip', reason: 'no_consent' };
      expect(await start(send)).toMatchObject({ stepKey: 'end' });

      repository.steps = [];
      await start({ ...send, ifNotReachable: 'exit' });
      expect(repository.run).toMatchObject({ status: 'exited', exitReason: 'not_reachable' });
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'skipped', skipReason: 'no_consent' }),
      ]);
      expect(sent).toEqual([]);
    });

    it('skips a Messenger-only step as no_address when the contact has no chat', async () => {
      await start({ ...send, channels: ['messenger'] });

      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'skipped', skipReason: 'no_address' }),
      ]);
    });

    it('sends an Instagram step on the Instagram chat as text, without reply buttons', async () => {
      chatRoutes.instagram = { lastInboundAt: new Date(now.getTime() - 2 * HOUR) };
      const buttons = [{ key: 'yes', label: 'দেখুন' }];

      expect(
        await start({ ...send, channels: ['instagram'], message: { ...send.message, buttons } }),
      ).toMatchObject({ stepKey: 'end' });

      expect(chatSent).toEqual([
        expect.objectContaining({
          channel: 'instagram',
          content: 'নতুন কালেকশন এসেছে',
          buttons: [],
        }),
      ]);
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'sent', channel: 'instagram' }),
      ]);
    });

    it.each([true, false])('sends a tracked link only when enabled (%s)', async (trackLinks) => {
      chatRoutes.messenger = { lastInboundAt: new Date(now.getTime() - HOUR) };
      const targetUrl = 'https://shop.example.com/collection';
      const ownLink = 'https://links.dakly.test/c/order-confirmation';
      const text = `দেখুন (${targetUrl})। ${ownLink}`;
      const step = { ...send, message: { ...send.message, text, trackLinks } };

      await start({ ...step, channels: ['messenger'] });

      const expected = trackLinks ? text.replace(targetUrl, redirectUrl) : text;
      expect(chatSent).toEqual([expect.objectContaining({ content: expected })]);
      expect(repository.steps).toContainEqual(
        expect.objectContaining({ kind: 'send', renderedText: expected }),
      );
      expect(savedLinks).toEqual(
        trackLinks
          ? [
              {
                kind: 'redirect',
                sourceType: 'automation',
                targetUrl,
                sourceId: repository.steps[0]?.id,
                contactId: repository.run.contactId,
              },
            ]
          : [],
      );
    });

    it('keeps the original link if rewriting would exceed the Messenger text limit', async () => {
      chatRoutes.messenger = { lastInboundAt: new Date(now.getTime() - HOUR) };
      const target = 'https://a.co';
      const text = `${'a'.repeat(639 - target.length)} ${target}`;
      await start({
        ...send,
        channels: ['messenger'],
        message: { ...send.message, text, trackLinks: true },
      });

      expect(chatSent).toEqual([expect.objectContaining({ content: text })]);
      expect(savedLinks).toEqual([]);
    });

    it('fills the storefront field before tracking the shop’s link', async () => {
      websiteUrl = 'https://shop.example.com/collections/new';
      chatRoutes.messenger = { lastInboundAt: new Date(now.getTime() - HOUR) };
      await start({
        ...send,
        channels: ['messenger'],
        message: { ...send.message, text: 'নতুন কালেকশন দেখুন: {link}', trackLinks: true },
      });

      expect(chatSent).toEqual([
        expect.objectContaining({ content: `নতুন কালেকশন দেখুন: ${redirectUrl}` }),
      ]);
      expect(savedLinks).toEqual([expect.objectContaining({ targetUrl: websiteUrl })]);
    });

    it.each([null, 'javascript:alert(1)'])(
      'stops a message that needs an unavailable storefront (%s)',
      async (unavailable) => {
        websiteUrl = unavailable;
        chatRoutes.messenger = { lastInboundAt: new Date(now.getTime() - HOUR) };
        await start({
          ...send,
          channels: ['messenger'],
          message: { ...send.message, text: 'নতুন কালেকশন দেখুন: {link}', trackLinks: true },
        });

        expect(chatSent).toEqual([]);
        expect(savedLinks).toEqual([]);
        expect(repository.run.status).toBe('failed');
        expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'failed' })]);
      },
    );

    it('skips an Instagram-only step as no_address when the contact never wrote there', async () => {
      chatRoutes.messenger = { lastInboundAt: new Date(now.getTime() - HOUR) };
      unreachableChannels = ['instagram'];

      await start({ ...send, channels: ['instagram'] });

      expect(chatSent).toEqual([]);
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'skipped', skipReason: 'no_address' }),
      ]);
    });

    it('goes from Messenger to Instagram, then SMS, when the earlier window is closed', async () => {
      chatRoutes.messenger = { lastInboundAt: new Date(now.getTime() - 30 * HOUR) };
      chatRoutes.instagram = { lastInboundAt: new Date(now.getTime() - HOUR) };
      unreachableChannels = ['messenger'];

      await start({ ...send, channels: ['messenger', 'instagram', 'sms'] });

      expect(chatSent.map(({ channel }) => channel)).toEqual(['instagram']);
      expect(sent).toEqual([]);
    });

    it('does not expire a send early when the worker clock is fast', async () => {
      databaseNow = new Date(claimedAt.getTime() + 24 * HOUR - 60_000);
      clockNow = new Date(claimedAt.getTime() + 24 * HOUR + 60_000);

      await start(send);

      expect(sent).toHaveLength(1);
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sent' })]);
    });

    it('starts the retry deadline on the sweep clock while keeping the send time', async () => {
      databaseNow = now;
      clockNow = new Date(now.getTime() - 6 * 60_000);
      providerError = new Error('Connection closed before the provider replied');

      await runWithJobContext(() => start(send), jobId);

      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'sending', sentAt: clockNow, firstTriedAt: now }),
      ]);
      expect(repository.run).toMatchObject({
        status: 'waiting',
        wakeAt: new Date(now.getTime() + 60_000),
      });
    });

    it('skips an expired send without a sender lookup when the worker clock is slow', async () => {
      databaseNow = new Date(claimedAt.getTime() + 24 * HOUR + 60_000);
      clockNow = new Date(claimedAt.getTime() + 24 * HOUR - 60_000);
      senderLookupError = new Error('Sender lookup unavailable');

      expect(await start(send)).toMatchObject({ stepKey: 'end' });

      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'late' })]);
      expect(sent).toEqual([]);
      expect(ledger).toEqual([]);
    });

    it('skips a send that was due more than a day before it runs', async () => {
      clockNow = new Date(claimedAt.getTime() + 25 * HOUR);

      await start(send);

      expect(sent).toEqual([]);
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'late' })]);
    });

    it('exits on a refreshed goal when the send also becomes late during the lock wait', async () => {
      const wakeAt = new Date(now.getTime() - 24 * HOUR + 30_000);
      repository.beforeDispatchLock = () => {
        tags = ['paid'];
        databaseNow = new Date(now.getTime() + 60_000);
      };

      await start(send, {
        wakeAt,
        graph: { ...graphWith(send), goal: { kind: 'got_tag', tag: 'paid' } },
      });

      expect(repository.run).toMatchObject({ status: 'exited', exitReason: 'goal' });
      expect(repository.steps).toEqual([]);
      expect(ledger).toEqual([]);
      expect(sent).toEqual([]);
    });

    it('retries a temporary error with back-off, then sends the same text once', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      expect(repository.run).toMatchObject({
        status: 'waiting',
        currentStepKey: 'first',
        wakeAt: new Date(now.getTime() + 60 * 1000),
        lastError: 'The SMS provider did not answer; trying again',
      });

      expect(reportJob).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ errorCode: 'INTERNAL_ERROR' }),
        jobId,
        { runId: RUN_ID, stepKey: 'first' },
      );

      // The gate's cap is not asked again for a send already counted.
      decision = { action: 'skip', reason: 'frequency_cap' };
      providerError = undefined;
      clockNow = new Date(now.getTime() + 2 * 60 * 1000);
      repository.run = { ...repository.run, status: 'running', claimedAt: clockNow };
      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );

      expect(sent.map((message) => message.body)).toEqual([`নতুন কালেকশন এসেছে\n${optOutUrl}`]);
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'sent', sentAt: clockNow }),
      ]);
      expect(repository.run).toMatchObject({ currentStepKey: 'end', lastError: null });
    });

    it('reports an uncertain response even when the settlement clock is unavailable', async () => {
      providerError = new Error('connection reset');
      schedulerUnavailable = 'after authorization';

      await expect(runWithJobContext(() => start(send), jobId)).rejects.toThrow(
        'Scheduler clock unavailable before provider dispatch',
      );

      expect(reportJob).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ errorCode: 'INTERNAL_ERROR' }),
        jobId,
        { runId: RUN_ID, stepKey: 'first' },
      );
    });

    it('rejects an uncertain response report without a worker job id', async () => {
      providerError = new Error('connection reset');

      await expect(start(send)).rejects.toThrow('Workflow SMS reporting requires a worker job ID');

      expect(reportJob).not.toHaveBeenCalled();
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sending' })]);
    });

    it('keeps the original cap time when a slower worker settles a retry', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      clockNow = new Date(now.getTime() - 50);
      databaseNow = now;
      repository.run = { ...repository.run, status: 'running', claimedAt: clockNow };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );

      expect(sent).toHaveLength(1);
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'sent', firstTriedAt: now, sentAt: now }),
      ]);
    });

    it('holds a resend when the workflow pauses before the dispatch lock', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      repository.run = { ...repository.run, status: 'running', claimedAt: now };
      repository.beforeDispatchLock = () => {
        repository.run = { ...repository.run, automationStatus: 'paused' };
      };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.run).toMatchObject({ status: 'waiting', currentStepKey: 'first' });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sending' })]);
      expect(ledger).toEqual([expect.objectContaining({ kind: 'reserve' })]);
    });

    it('renews a deferred retry after a long dispatch lock wait', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      repository.run = { ...repository.run, status: 'running', claimedAt: now };
      const afterWait = new Date(now.getTime() + 6 * 60_000);
      finalQuietUntil = new Date(afterWait.getTime() + HOUR);
      repository.beforeDispatchLock = () => {
        databaseNow = afterWait;
      };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(repository.run).toMatchObject({
        status: 'waiting',
        claimedAt: afterWait,
        wakeAt: finalQuietUntil,
      });
      expect(sent).toEqual([]);
    });

    it('prepares on the next claim when a top-up makes an unprepared send eligible', async () => {
      const wakeAt = new Date(now.getTime() - 25 * HOUR);
      const resumedAt = new Date(wakeAt.getTime() + 23 * HOUR);
      const read = repository.findRun.bind(repository);
      let reads = 0;
      repository.findRun = async (storeId, runId) => {
        const snapshot = await read(storeId, runId);
        if (++reads === 2) {
          repository.run = {
            ...repository.run,
            balanceResumedAt: resumedAt,
            hasBalanceResumeSendAllowance: true,
          };
        }
        return snapshot;
      };

      await start(send, { wakeAt });

      expect(repository.run).toMatchObject({ status: 'waiting', wakeAt });
      expect(ledger).toEqual([]);
      expect(sent).toEqual([]);

      repository.run = { ...repository.run, status: 'running', claimedAt: now };
      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(sent).toHaveLength(1);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve', 'charge']);
    });

    it('ends an uncertain send when the goal is reached during the resend check', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(
        () =>
          start(send, { graph: { ...graphWith(send), goal: { kind: 'got_tag', tag: 'paid' } } }),
        jobId,
      );
      providerError = undefined;
      repository.run = { ...repository.run, status: 'running', claimedAt: now };
      duringRecheck = () => {
        tags = ['paid'];
      };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.run).toMatchObject({ status: 'exited', exitReason: 'goal' });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'unconfirmed' })]);
      expect(ledger).toEqual([expect.objectContaining({ kind: 'reserve' })]);
    });

    it('fails the step before a resend when consent was withdrawn meanwhile', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      recheckReason = 'no_consent';
      repository.run = { ...repository.run, status: 'running', claimedAt: now };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'unconfirmed', skipReason: 'no_consent' }),
      ]);
      expect(repository.run).toMatchObject({ currentStepKey: 'end' });
    });

    it('waits out quiet hours before a resend, then sends after they end', async () => {
      // 20:50 in Dhaka: the provider does not answer.
      clockNow = new Date('2026-11-16T14:50:00Z');
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send, { wakeAt: clockNow }), jobId);
      expect(reportJob).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ errorCode: 'INTERNAL_ERROR' }),
        jobId,
        { runId: RUN_ID, stepKey: 'first' },
      );
      providerError = undefined;

      // 02:00: inside quiet hours, so the run waits until 09:00 and the row stays sending.
      clockNow = new Date('2026-11-16T20:00:00Z');
      recheckDefer = new Date('2026-11-17T03:00:00Z');
      repository.run = { ...repository.run, status: 'running', claimedAt: clockNow };
      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );
      expect(repository.run).toMatchObject({ status: 'waiting', wakeAt: recheckDefer });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sending' })]);
      expect(sent).toEqual([]);

      clockNow = new Date('2026-11-17T03:01:00Z');
      recheckDefer = undefined;
      repository.run = { ...repository.run, status: 'running', claimedAt: clockNow };
      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sent' })]);
      expect(sent).toHaveLength(1);
    });

    it('ends a resend to a contact whose phone no longer matches the saved hash as unconfirmed', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      expect(repository.steps).toEqual([
        expect.objectContaining({ destinationHash: expect.stringMatching(/^[a-f0-9]{64}$/u) }),
      ]);
      providerError = undefined;
      contactPhone = '01812345678';
      repository.run = { ...repository.run, status: 'running', claimedAt: now };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.run.lastError).toContain("The contact's phone changed");
      expect(repository.run.lastError).toContain('credits stay reserved');
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'unconfirmed', destinationHash: null, optOutUrl: null }),
      ]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);
    });

    it('leaves a legacy send with incomplete retry details unconfirmed', async () => {
      repository.steps = [{ id: 'legacy', stepKey: 'first', kind: 'send', outcome: 'sending' }];

      await start(send);

      expect(sent).toEqual([]);
      expect(repository.run).toMatchObject({ status: 'failed', currentStepKey: 'first' });
      expect(repository.run.lastError).toContain('credits stay reserved');
      expect(repository.steps).toEqual([
        expect.objectContaining({ id: 'legacy', outcome: 'unconfirmed' }),
      ]);
      expect(ledger).toEqual([]);
    });

    it.each(['no first attempt time', 'future first attempt time', 'known provider ID'] as const)(
      'does not submit an uncertain send again with %s',
      async (badData) => {
        providerError = new Error('connection reset');
        await runWithJobContext(() => start(send), jobId);
        const previous = repository.steps[0]!;
        if (badData === 'no first attempt time') delete previous.firstTriedAt;
        if (badData === 'future first attempt time')
          previous.firstTriedAt = new Date(now.getTime() + HOUR);
        if (badData === 'known provider ID') previous.providerMessageId = 'accepted-before-crash';
        providerError = undefined;
        repository.run = { ...repository.run, status: 'running', claimedAt: now };

        await service.continueRun(
          STORE_ID,
          { runId: RUN_ID, stepKey: 'first', claimedAt: now },
          { kind: 'system' },
        );

        expect(sent).toEqual([]);
        expect(repository.steps).toEqual([
          expect.objectContaining({
            outcome: 'unconfirmed',
            destinationHash: null,
            optOutUrl: null,
          }),
        ]);
        expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);
        if (badData === 'known provider ID')
          expect(repository.steps[0]?.providerMessageId).toBe('accepted-before-crash');
      },
    );

    it('does not send when the final phone lookup crosses the retry deadline', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      const firstTriedAt = new Date(now.getTime() - 36 * HOUR + 1000);
      repository.steps[0]!.firstTriedAt = firstTriedAt;
      providerError = undefined;
      duringPhoneRead = () => {
        databaseNow = new Date(now.getTime() + 2000);
      };
      repository.run = { ...repository.run, status: 'running', claimedAt: now, wakeAt: now };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.run.lastError).toContain('The SMS provider did not answer for 36 hours');
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'unconfirmed', firstTriedAt }),
      ]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);
    });

    it('defers a marketing retry when quiet hours start during the final phone read', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      const until = new Date(now.getTime() + HOUR);
      duringPhoneRead = () => {
        finalQuietUntil = until;
      };
      repository.run = { ...repository.run, status: 'running', claimedAt: now };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.run).toMatchObject({ status: 'waiting', wakeAt: until });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sending' })]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);
    });

    it('ends a retry when quiet hours start after its due cutoff has passed', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      duringPhoneRead = () => {
        finalQuietUntil = new Date(now.getTime() + HOUR);
        databaseNow = new Date(now.getTime() + 2000);
      };
      repository.run = {
        ...repository.run,
        status: 'running',
        claimedAt: now,
        wakeAt: new Date(now.getTime() - 24 * HOUR + 1000),
      };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.run).toMatchObject({ status: 'running', currentStepKey: 'end' });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'unconfirmed' })]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);
    });

    it('does not resend a message whose run was due more than a day ago', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      clockNow = new Date(now.getTime() + 26 * HOUR);
      repository.run = { ...repository.run, status: 'running', claimedAt: clockNow, wakeAt: now };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'unconfirmed' })]);
      expect(repository.run).toMatchObject({ currentStepKey: 'end' });
    });

    it('wakes at the retry deadline when quiet hours last longer', async () => {
      const deadline = new Date(now.getTime() + 36 * HOUR);
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      clockNow = new Date(deadline.getTime() - HOUR);
      recheckDefer = new Date(deadline.getTime() + HOUR);
      repository.run = {
        ...repository.run,
        status: 'running',
        claimedAt: clockNow,
        wakeAt: clockNow,
      };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );

      expect(sent).toEqual([]);
      expect(repository.run).toMatchObject({ status: 'waiting', wakeAt: deadline });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sending' })]);
    });

    it('fails the run with a readable reason after 36 hours of temporary errors', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      clockNow = new Date(now.getTime() + 36 * HOUR);
      repository.run = { ...repository.run, status: 'running', claimedAt: clockNow };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );

      expect(repository.run).toMatchObject({
        status: 'failed',
        currentStepKey: 'first',
        lastError: expect.stringContaining('The SMS provider did not answer for 36 hours.'),
      });
      expect(repository.run.lastError).toContain('credits stay reserved');
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'unconfirmed' })]);
    });

    it('fails the run with the message of a refused send', async () => {
      providerError = new AppError('SMS_SEND_REFUSED', {
        status: 422,
        message: 'The SMS provider refused the message',
      });

      await start(send);

      expect(repository.run).toMatchObject({
        status: 'failed',
        lastError: 'The SMS provider refused the message',
      });
    });
  });

  describe('credits', () => {
    beforeEach(enableSmsFixture);

    const key = `run:${RUN_ID}:first`;

    it('reserves the parts with the gate and charges them once sent', async () => {
      await start(send);

      expect(ledger).toEqual([
        { key, kind: 'reserve', quantity: 1 },
        { key: `${key}:charge`, kind: 'charge', quantity: 1 },
      ]);
      expect(balance).toBe(9);
    });

    it('releases the credits when the provider definitively refuses', async () => {
      providerError = new AppError('SMS_SEND_REFUSED', {
        status: 422,
        message: 'The provider refused the message',
      });

      await start(send);

      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve', 'release']);
      expect(balance).toBe(10);
    });

    it('retains an authorized send when an unexpected AppError follows authorization', async () => {
      providerError = new AppError('MESSAGING_PREPARATION_FAILED', {
        status: 500,
        message: 'The provider response was incomplete',
      });
      await runWithJobContext(() => start(send), jobId);
      expect(repository.run).toMatchObject({ status: 'waiting' });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sending' })]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);

      clockNow = new Date(now.getTime() + 36 * HOUR);
      repository.run = {
        ...repository.run,
        status: 'running',
        claimedAt: clockNow,
        wakeAt: clockNow,
      };
      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );

      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'unconfirmed' })]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);
    });

    // The first try may have reached the provider, so these end the step and keep the credits.
    async function afterUnknownOutcome(change: Partial<ClaimedRun> = {}) {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      providerError = undefined;
      repository.run = { ...repository.run, status: 'running', claimedAt: now, ...change };
      return service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: now },
        { kind: 'system' },
      );
    }

    it.each([
      ['a stopped version', { isVersionStopped: true }, 'exited'],
      ['an archived workflow', { automationStatus: 'archived' }, 'exited'],
      ['the attempts limit', { attempts: 10 }, 'failed'],
    ] as const)(
      'keeps the credits reserved when %s ends a run whose send is unconfirmed',
      async (_case, change, status) => {
        await afterUnknownOutcome(change);

        expect(repository.run.status).toBe(status);
        expect(repository.run.lastError).toContain(
          'The SMS provider did not confirm this message, so its credits stay reserved',
        );
        if (status === 'failed')
          expect(repository.run.lastError).toContain('This step failed too many times in a row');
        expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'unconfirmed' })]);
        expect(ledger).toEqual([{ key, kind: 'reserve', quantity: 1 }]);
        expect(balance).toBe(9);
      },
    );

    it('keeps the credits reserved when the resend check refuses', async () => {
      recheckReason = 'no_consent';
      await afterUnknownOutcome();

      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'unconfirmed', skipReason: 'no_consent' }),
      ]);
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);
      expect(balance).toBe(9);
    });

    it('keeps the credits reserved after 36 hours with no answer', async () => {
      providerError = new Error('connection reset');
      await runWithJobContext(() => start(send), jobId);
      clockNow = new Date(now.getTime() + 36 * HOUR);
      repository.run = { ...repository.run, status: 'running', claimedAt: clockNow };

      await service.continueRun(
        STORE_ID,
        { runId: RUN_ID, stepKey: 'first', claimedAt: clockNow },
        { kind: 'system' },
      );

      expect(repository.run.status).toBe('failed');
      expect(ledger.map((entry) => entry.kind)).toEqual(['reserve']);
      expect(balance).toBe(9);
    });

    it('reserves nothing when the workflow was paused before the gate', async () => {
      const read = repository.findRun.bind(repository);
      // The pause commits between the step's first read and its gate transaction.
      let reads = 0;
      repository.findRun = async (storeId: string, runId: string) => {
        const found = await read(storeId, runId);
        if (++reads === 1) repository.run = { ...repository.run, automationStatus: 'paused' };
        return found && { ...found };
      };

      await start(send);

      expect(repository.run).toMatchObject({ status: 'waiting', currentStepKey: 'first' });
      expect(ledger).toEqual([]);
      expect(sent).toEqual([]);
    });

    it('holds a send step set to review before sending until a person approves it', async () => {
      await start({ ...send, reviewBeforeSending: true });

      expect(repository.run).toMatchObject({
        status: 'waiting',
        wakeAt: null,
        currentStepKey: 'first',
      });
      expect(repository.run.heldForReviewAt).toBeInstanceOf(Date);
      expect(ledger).toEqual([]);
      expect(sent).toEqual([]);
    });

    it('sends a reviewed step once it is approved', async () => {
      await start({ ...send, reviewBeforeSending: true }, { reviewApprovedStepKey: 'first' });

      expect(sent).toHaveLength(1);
    });

    it('pauses the workflow on a short balance and leaves the run waiting at its send', async () => {
      balance = 0;

      expect(await start(send)).toBeUndefined();

      expect(pausedForBalance).toEqual([AUTOMATION_ID]);
      expect(repository.run).toMatchObject({
        status: 'waiting',
        currentStepKey: 'first',
        wakeAt: claimedAt,
        attempts: 0,
      });
      expect(repository.steps).toEqual([]);
      expect(sent).toEqual([]);
      expect(ledger).toEqual([]);
    });

    it('commits the waiting run before the worker can stop after a balance pause', async () => {
      balance = 0;
      failAfterPause = true;

      await expect(start(send)).rejects.toThrow('worker stopped after the balance pause committed');

      expect(pausedForBalance).toEqual([AUTOMATION_ID]);
      expect(repository.run).toMatchObject({
        status: 'waiting',
        currentStepKey: 'first',
        wakeAt: claimedAt,
        attempts: 0,
        lastError: null,
      });
      expect(ledger).toEqual([]);
    });

    it('after a balance pause, skips a send due over a day ago as no_credits and sends a newer one', async () => {
      // Due at claimedAt; the top-up that ended the pause came 25 hours later.
      clockNow = new Date(claimedAt.getTime() + 26 * HOUR);
      const pausedAt = new Date(claimedAt.getTime() + 25 * HOUR);
      expect(await start(send, { balanceResumedAt: pausedAt })).toMatchObject({ stepKey: 'end' });
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'skipped', skipReason: 'no_credits' }),
      ]);

      repository.steps = [];
      await start({ ...send, ifNotReachable: 'exit' }, { balanceResumedAt: pausedAt });
      expect(repository.run).toMatchObject({ status: 'exited', exitReason: 'not_reachable' });

      repository.steps = [];
      clockNow = new Date(claimedAt.getTime() + 23 * HOUR);
      await start(send, { balanceResumedAt: pausedAt });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sent' })]);
      expect(sent).toHaveLength(1);
    });

    it('sends when balance resumed just before the cutoff and the sweep runs just after it', async () => {
      clockNow = new Date(claimedAt.getTime() + 24 * HOUR + 1000);
      await start(send, {
        balanceResumedAt: new Date(claimedAt.getTime() + 24 * HOUR - 1000),
        hasBalanceResumeSendAllowance: true,
      });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'sent' })]);
      expect(sent).toHaveLength(1);
    });

    it('uses a balance resume that commits after the run was first loaded', async () => {
      const read = repository.findRun.bind(repository);
      const resumedAt = new Date(claimedAt.getTime() + 25 * HOUR);
      clockNow = new Date(claimedAt.getTime() + 26 * HOUR);
      repository.findRun = async (storeId: string, runId: string) => {
        const found = await read(storeId, runId);
        repository.run = { ...repository.run, balanceResumedAt: resumedAt };
        return found;
      };

      await start(send);

      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'skipped', skipReason: 'no_credits' }),
      ]);
      expect(sent).toEqual([]);
      expect(ledger).toEqual([]);
    });

    it('judges a held send at the balance resume, so a later manual pause makes it late', async () => {
      // Two hours old at the resume, then held a day longer by a manual pause.
      clockNow = new Date(claimedAt.getTime() + 30 * HOUR);

      await start(send, {
        balanceResumedAt: new Date(claimedAt.getTime() + 2 * HOUR),
        hasBalanceResumeSendAllowance: false,
      });

      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'late' })]);
    });

    it('keeps the late rule for a send due after the last balance resume', async () => {
      clockNow = new Date(claimedAt.getTime() + 25 * HOUR);

      await start(send, { balanceResumedAt: new Date(claimedAt.getTime() - HOUR) });

      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'late' })]);
    });

    it('skips as no_credits a send that came due during a balance pause, also after two pauses', async () => {
      // Due 30 hours ago, during the second of two balance pauses; the first ended before it.
      const firstResume = new Date(claimedAt.getTime() - 2 * HOUR);
      const secondResume = new Date(claimedAt.getTime() + 29 * HOUR);
      clockNow = new Date(claimedAt.getTime() + 30 * HOUR);
      await start(send, { balanceResumedAt: secondResume });
      expect(repository.steps).toEqual([
        expect.objectContaining({ outcome: 'skipped', skipReason: 'no_credits' }),
      ]);

      repository.steps = [];
      await start(send, { balanceResumedAt: firstResume });
      expect(repository.steps).toEqual([expect.objectContaining({ outcome: 'late' })]);
    });
  });

  describe('action', () => {
    const addVip: AutomationStep = {
      kind: 'action',
      action: { action: 'add_tag', tag: 'vip' },
      next: 'end',
    };

    it('retires a tag action if recovery happens after its preflight', async () => {
      duringTagsRead = () => {
        obsoleteWork = true;
      };
      expect(await start(addVip)).toBeUndefined();
      expect(repository.run).toMatchObject({
        status: 'failed',
        lastError: 'This workflow run was retired when the shop closed',
      });
      expect(tags).toEqual([]);
      expect(repository.steps).toEqual([]);
    });

    it('adds and removes a tag on the contact with the step', async () => {
      await start(addVip);
      expect(tags).toEqual(['vip']);
      expect(repository.steps).toEqual([{ stepKey: 'first', kind: 'action', outcome: 'done' }]);

      await start({ kind: 'action', action: { action: 'remove_tag', tag: 'vip' }, next: 'end' });
      expect(tags).toEqual([]);
    });

    it('leaves the tags alone for a worker whose claim was taken over meanwhile', async () => {
      // The stale worker read the run just before another sweep claimed it again.
      const read = repository.findRun.bind(repository);
      repository.findRun = async (storeId: string, runId: string) => {
        const current = await read(storeId, runId);
        repository.run = { ...repository.run, claimedAt: now };
        return current && { ...current };
      };

      await start(addVip);

      expect(tags).toEqual([]);
      expect(repository.steps).toEqual([]);
    });

    it('fails the run on an action with no owning service yet', async () => {
      await start({
        kind: 'action',
        action: { action: 'give_coupon', discount: { kind: 'free_delivery' }, validDays: 7 },
        next: 'end',
      });

      expect(repository.run).toMatchObject({
        status: 'failed',
        lastError: 'This action is not available yet',
      });
    });
  });
});
