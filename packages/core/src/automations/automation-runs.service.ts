import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import type { AutomationStep } from '@dakly/contracts/automations/graph';
import { restockCategoryProblem } from '@dakly/contracts/automations/restock-recommendation';
import { backInStockProductField } from '@dakly/contracts/automations/text';
import { releaseOneMessagingChannels } from '@dakly/contracts/channels';
import { countSmsParts } from '@dakly/contracts/sms';

import { ContactsService } from '../contacts/contacts.service';
import { LinksService } from '../links/links.service';
import { MessagingService } from '../messaging/messaging.service';
import { newId } from '../platform/database/new-id';
import { StoreTransaction } from '../platform/database/store-transaction';
import { SendPolicyService } from '../sending/send-policy.service';
import { StoresService } from '../stores/stores.service';
import { WalletService } from '../wallets/wallet.service';
import { AutomationActionsService } from './automation-actions.service';
import { AutomationConditionsService } from './automation-conditions.service';
import { AutomationEventWakeService } from './automation-event-wake.service';
import { AutomationMessengerSendService } from './automation-messenger-send.service';
import { AutomationOrderTextService } from './automation-order-text.service';
import { AutomationPriorityService } from './automation-priority.service';
import {
  AutomationRunsRepository,
  type ClaimedRun,
  type DueRun,
  type RunClaim,
  type SendingStep,
} from './automation-runs.repository';
import {
  AutomationSendRetryService,
  endExpiredRetry,
  hasRetryDetails,
} from './automation-send-retry.service';
import { AutomationSmsDeliveryService } from './automation-sms-delivery.service';
import {
  CLOSED_RUN,
  type Delivery,
  endWithUnknownOutcome,
  exited,
  failed,
  firstSendStop,
  type GateResult,
  hasLocalChanges,
  isChatChannel,
  holdOrEnd,
  holdsClaim,
  isLateSend,
  messageBody,
  runRandomSplit,
  requiresSendReview,
  sendLateness,
  shouldPrepareSender,
  type RunFacts,
  type SendStep,
  type StepResult,
  workflowDestinationHash,
  WORKFLOW_LEASE_MS,
} from './automation-step-rules';
import { type EventWaitScheduler, scheduleWait } from './automation-waits';
import { AutomationsService } from './automations.service';

// One sweep claims at most this many runs, and no more than the queue has room for.
const MAX_QUEUED_STEPS = 1000;
// And at most this many of one store's runs, so a backlog cannot hold back other stores.
const CLAIMS_PER_STORE = 100;
const system = { kind: 'system' } as const;

@Injectable()
export class AutomationRunsService {
  constructor(
    @Inject(AutomationRunsRepository) private readonly repository: AutomationRunsRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(SendPolicyService) private readonly sendPolicy: SendPolicyService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(AutomationOrderTextService) private readonly orderText: AutomationOrderTextService,
    @Inject(LinksService) private readonly links: LinksService,
    @Inject(WalletService) private readonly wallets: WalletService,
    @Inject(AutomationSmsDeliveryService)
    private readonly smsDelivery: AutomationSmsDeliveryService,
    @Inject(AutomationSendRetryService) private readonly smsRetry: AutomationSendRetryService,
    @Inject(AutomationMessengerSendService)
    private readonly messengerSend: AutomationMessengerSendService,
    @Inject(AutomationConditionsService) private readonly conditions: AutomationConditionsService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(AutomationActionsService) private readonly actions: AutomationActionsService,
    @Inject(AutomationEventWakeService) private readonly eventWaits: EventWaitScheduler,
    @Inject(AutomationPriorityService)
    private readonly priority: Pick<AutomationPriorityService, 'hasHigherPriority'>,
  ) {}

  attributionSources(storeId: string, contactId: string, ids: string[]) {
    return ids.length ? this.repository.attributionSources(storeId, contactId, ids) : [];
  }

  // Claims, then queues, with no transaction open. A sweep that stops in between leaves running
  // claims that a later sweep takes again once they are five minutes old. Claiming only what the
  // queue has room for keeps a lease from running out while its job waits.
  async wakeDueRuns(queuedSteps: number, queueSteps: (claims: DueRun[]) => Promise<void>) {
    const room = MAX_QUEUED_STEPS - queuedSteps;
    if (room <= 0) return;
    await queueSteps(await this.repository.claimDue(room, CLAIMS_PER_STORE));
  }

  // Returns the claim on the next step when the run goes straight on, for its job to queue.
  async continueRun(
    storeId: string,
    queued: RunClaim,
    actor: AuditEntry['actor'],
  ): Promise<RunClaim | undefined> {
    const found = await this.repository.findRun(storeId, queued.runId);
    if (!found || !holdsClaim(found, queued)) return undefined;
    // A job that starts late takes a fresh lease and works under it.
    const now = await this.repository.schedulerTime(storeId);
    const started = await this.repository.startWork(storeId, queued, now);
    if (!started) return undefined;
    const claim = { ...queued, claimedAt: started.claimedAt };
    const run = { ...found, ...started, runId: claim.runId };
    const result = await this.runStep(storeId, claim, run);
    if (!result) return undefined;
    return this.transaction.run(storeId, async () => {
      // Provider receipts still settle across recovery.
      const current: StepResult =
        hasLocalChanges(result) && (await this.stores.isWorkObsolete(storeId, run.enteredAt))
          ? failed(CLOSED_RUN, now)
          : result;
      // Every committed step starts the count of claims without progress again.
      const change = { attempts: 0, lastError: null, ...current.run };
      if (!(await this.repository.moveRun(storeId, current.claim ?? claim, change))) return;
      const step = await this.actions.applyChanges(storeId, run, current, actor);
      if (step) await this.repository.insertStep(storeId, claim.runId, run.contactId, step);
      if (current.stepChange)
        await this.repository.changeStep(storeId, claim.runId, claim.stepKey, current.stepChange);
      if (current.credits) await this.smsDelivery.settleCredits(storeId, claim, current.credits);
      return current.next && { runId: claim.runId, ...current.next };
    });
  }

  private async holdRun(storeId: string, run: ClaimedRun, step: AutomationStep, now: Date) {
    if (await this.stores.isWorkObsolete(storeId, run.enteredAt)) return failed(CLOSED_RUN, now);
    if (await this.stores.isSuspended(storeId)) return failed('This shop is suspended', now);
    const problem = restockCategoryProblem(step);
    return problem ? failed(problem, now) : holdOrEnd(run, now);
  }

  private async runStep(
    storeId: string,
    claim: RunClaim,
    run: ClaimedRun,
  ): Promise<StepResult | undefined> {
    const now = await this.repository.schedulerTime(storeId);
    const step = run.graph.steps[claim.stepKey]!;
    const started =
      step.kind === 'send'
        ? await this.repository.findSendingStep(storeId, claim.runId, claim.stepKey)
        : undefined;
    const held = await this.holdRun(storeId, run, step, now);
    if (held) return started ? endWithUnknownOutcome(held) : held;
    const runContext = { ...run, storeId, runId: claim.runId };
    const facts: RunFacts = {
      ...runContext,
      tags: await this.contacts.findTags(storeId, run.contactId),
      tappedStepKeys: await this.conditions.tappedLinkStepKeys(runContext, step),
      orderId: run.triggerOrderId,
      commentId: run.triggerCommentId,
    };
    if (step.kind === 'send' && started)
      return isChatChannel(started.channel)
        ? this.messengerSend.interrupted(now, started.channel)
        : this.resend(claim, step, facts, started);
    const exitReason = await this.conditions.exitReason(run.graph, facts, now);
    if (exitReason) return exited(exitReason, now);
    if (
      shouldPrepareSender(step) &&
      !sendLateness(facts.wakeAt, await this.repository.schedulerTime(storeId), run)
    )
      facts.preparedSender = await this.messaging.prepareSender(storeId);
    return this.runKind(claim, step, facts, now);
  }

  private async runKind(
    claim: RunClaim,
    step: AutomationStep,
    facts: RunFacts,
    now: Date,
  ): Promise<StepResult | undefined> {
    const { stepKey } = claim;
    switch (step.kind) {
      case 'wait':
        return scheduleWait(
          { stepKey, step, now, facts },
          { messaging: this.messaging, stores: this.stores, eventWaits: this.eventWaits },
        );
      case 'condition':
        return this.conditions.resolveSplit(stepKey, { step, facts, now });
      case 'random_split':
        return runRandomSplit(claim.runId, stepKey, step, now);
      case 'send':
        // The run waits with no wake time until a person approves or cancels it.
        if (requiresSendReview(step, facts.reviewApprovedStepKey === stepKey))
          return { run: { status: 'waiting', wakeAt: null, heldForReviewAt: now } };
        return this.startSend(claim, step, facts);
      case 'action':
        return this.actions.run(stepKey, step, facts, now);
      case 'exit':
        return {
          run: { status: 'done', finishedAt: now },
          step: { stepKey, kind: 'exit', outcome: 'done' },
        };
    }
  }

  // The gate decides, the opt-out link is made and the send row is written in one short
  // transaction that also renews the claim, so the frequency cap counts this send before another
  // check for the contact can run.
  private async startSend(claim: RunClaim, step: SendStep, facts: RunFacts) {
    const checkedAt = await this.repository.schedulerTime(facts.storeId);
    const shouldPrepare =
      releaseOneMessagingChannels.includes('sms') &&
      step.channels.includes('sms') &&
      !(await this.readLateGateResult(facts, checkedAt));
    const prepared = shouldPrepare ? await this.smsDelivery.prepare(facts) : undefined;
    const preparedPhone = shouldPrepare ? (prepared?.to ?? null) : undefined;
    const planned = await this.authorizeFirstSend(claim, step, facts, preparedPhone);
    if ('stop' in planned) return planned.stop;
    if (planned.chat)
      return this.messengerSend.deliver(
        { storeId: facts.storeId, contactId: facts.contactId, originatedAt: facts.enteredAt, step },
        { ...planned, chat: planned.chat },
      );
    if (prepared) return this.smsDelivery.deliver({ ...facts, step }, prepared, planned);
  }

  private async authorizeFirstSend(
    claim: RunClaim,
    step: SendStep,
    facts: RunFacts,
    preparedPhone: string | null | undefined,
  ) {
    const { storeId } = facts;
    let renewed = claim;
    const started = await this.transaction.run(storeId, async (): Promise<GateResult> => {
      if (await this.stores.isWorkObsolete(storeId, facts.enteredAt))
        return { outcome: 'message_unavailable', problem: CLOSED_RUN };
      const unchanged = { status: 'running', claimedAt: claim.claimedAt } as const;
      if (!(await this.repository.moveRunIfLive(storeId, claim, unchanged))) return 'not_live';
      const result = await this.gateSend(claim, step, facts, preparedPhone);
      if (result === 'balance_paused') return result;
      const claimedAt = await this.repository.schedulerTime(storeId);
      // Renew on the sweep's Postgres clock so it cannot retake a fresh lease early.
      await this.repository.moveRun(storeId, claim, { status: 'running', claimedAt });
      renewed = { ...claim, claimedAt };
      return result;
    });
    if (started === 'balance_paused') return { stop: undefined };
    if (started === 'not_live') {
      const run = await this.repository.findRun(storeId, claim.runId);
      if (!run || !holdsClaim(run, renewed)) return { stop: undefined };
      const held = holdOrEnd(run, await this.repository.schedulerTime(storeId));
      return { stop: held && { ...held, claim: renewed } };
    }
    if ('body' in started) return { ...started, claim: renewed };
    return { stop: firstSendStop(renewed, step, started, facts.wakeAt) };
  }

  private async gateSend(
    claim: RunClaim,
    step: SendStep,
    facts: RunFacts,
    preparedPhone: string | null | undefined,
  ): Promise<GateResult> {
    const { storeId, contactId } = facts;
    const lockedContactExists = await this.lockFirstSend(claim, facts, step);
    if (lockedContactExists === undefined) return 'not_live';
    const checked = await this.messengerSend.checkChannels(
      storeId,
      step,
      contactId,
      lockedContactExists,
    );
    const { decision, destination, at } = checked;
    const exitReason = await this.conditions.refreshExitReason(facts, step, at);
    if (exitReason) return { exitReason, at };
    const firstTriedAt = await this.repository.schedulerTime(storeId);
    const late = await this.readLateGateResult(facts, firstTriedAt);
    if (late) return late;
    if (firstTriedAt.getTime() - claim.claimedAt.getTime() >= WORKFLOW_LEASE_MS)
      return { decision: { action: 'defer', until: facts.wakeAt ?? firstTriedAt } };
    if (
      await this.priority.hasHigherPriority(facts, {
        category: step.category,
        dispatchAt: at,
        schedulerTime: firstTriedAt,
        decision,
      })
    )
      return { outcome: 'lower_priority' };
    if (decision.action !== 'send') {
      await this.orderText.notifyUnreachableConfirmation(facts, decision);
      return { decision };
    }
    if (checked.channel !== 'sms')
      return this.messengerSend.reserve(
        { storeId, claim, contactId, orderId: facts.orderId, step, channel: checked.channel },
        checked.route,
        { sentAt: at, firstTriedAt },
      );
    if (step.message.text.includes(backInStockProductField))
      return { outcome: 'message_unavailable', problem: 'This product field needs a chat' };
    return this.reserveFirstSend(
      { storeId, claim, contactId, orderId: facts.orderId, step, destination },
      facts,
      { sentAt: at, firstTriedAt },
      preparedPhone,
    );
  }

  private async lockFirstSend(
    claim: RunClaim,
    { storeId, contactId }: RunFacts,
    step: SendStep,
  ): Promise<boolean | undefined> {
    if (releaseOneMessagingChannels.includes('sms') && step.channels.includes('sms'))
      await this.wallets.lockForReservation(storeId, 'sms_credits');
    // Entry locks the contact before the workflow, so use the same order for dispatch.
    const contactExists = await this.sendPolicy.lockForDispatch(storeId, contactId);
    const held = await this.repository.moveRunIfLive(
      storeId,
      claim,
      { status: 'running', claimedAt: claim.claimedAt },
      'first_send',
    );
    return held ? contactExists : undefined;
  }

  private async reserveFirstSend(
    delivery: Omit<Delivery, 'body'>,
    { automationId, wakeAt }: RunFacts,
    times: { sentAt: Date; firstTriedAt: Date },
    preparedPhone: string | null | undefined,
  ): Promise<GateResult> {
    const { storeId, claim, destination } = delivery;
    // A concurrent top-up can make a send eligible after the preflight skipped preparation.
    if (preparedPhone === undefined)
      return { decision: { action: 'defer', until: wakeAt ?? times.firstTriedAt } };
    if (destination !== preparedPhone) return { outcome: 'destination_changed' };
    const body = await this.writeSend(delivery, times);
    if (body === undefined) {
      await this.automations.pauseForBalance(storeId, automationId);
      // The sweep ignores the waiting run while its workflow is paused.
      await this.repository.moveRun(storeId, claim, {
        status: 'waiting',
        wakeAt: wakeAt ?? times.firstTriedAt,
        attempts: 0,
        lastError: null,
      });
      return 'balance_paused';
    }
    return {
      decision: { action: 'send' },
      body,
      destination,
      at: times.sentAt,
      firstTriedAt: times.firstTriedAt,
    };
  }

  private async readLateGateResult({ storeId, runId, wakeAt }: RunFacts, now: Date) {
    if (!isLateSend(wakeAt, now)) return undefined;
    return sendLateness(wakeAt, now, await this.repository.findRun(storeId, runId));
  }

  // Inside the gate's transaction. The credits are reserved first, so a short balance leaves
  // nothing behind; the opt-out address has a fixed length, so a stand-in code counts the same parts.
  private async writeSend(
    { storeId, claim, contactId, orderId, step, destination }: Omit<Delivery, 'body'>,
    times: { sentAt: Date; firstTriedAt: Date },
  ): Promise<string | undefined> {
    const isMarketing = step.category === 'marketing';
    const standIn = isMarketing ? this.links.sampleOptOutUrl() : undefined;
    const prepared = await this.orderText.prepare(storeId, orderId, step.message.text);
    const quantity = countSmsParts(messageBody(prepared?.counted ?? step.message.text, standIn));
    if (!(await this.smsDelivery.reserveCredits(storeId, claim, quantity))) return undefined;
    const text = await prepared?.render();
    const id = newId();
    // CAMP-R4: every marketing SMS ends with its one-tap opt-out link.
    const [optOut] = isMarketing
      ? await this.links.create(
          storeId,
          [{ kind: 'sms_opt_out', sourceType: 'automation', sourceId: id, contactId }],
          system,
        )
      : [];
    await this.repository.insertStep(storeId, claim.runId, contactId, {
      stepKey: claim.stepKey,
      kind: 'send',
      category: step.category,
      id,
      outcome: 'sending',
      channel: 'sms',
      ...times,
      destinationHash: workflowDestinationHash(storeId, destination),
      optOutUrl: optOut?.url,
      renderedText: text,
    });
    return messageBody(text ?? step.message.text, optOut?.url);
  }

  private async resend(claim: RunClaim, step: SendStep, facts: RunFacts, started: SendingStep) {
    const { storeId, wakeAt } = facts;
    const preflight = await this.repository.schedulerTime(storeId);
    if (
      !hasRetryDetails(step, started, preflight) ||
      endExpiredRetry(step, started.firstTriedAt, wakeAt, preflight)
    ) {
      const gate = await this.smsRetry.authorize(claim, step, facts);
      return 'stop' in gate ? gate.stop : undefined;
    }
    facts.preparedSender = await this.messaging.prepareSender(storeId);
    const prepared = await this.smsDelivery.prepare(facts);
    const planned = await this.smsRetry.authorize(claim, step, facts, prepared?.to ?? null);
    if ('stop' in planned) return planned.stop;
    if (prepared)
      return this.smsDelivery.deliver({ ...facts, step }, prepared, {
        ...planned,
        body: messageBody(
          started.renderedText ?? step.message.text,
          started.optOutUrl ?? undefined,
        ),
      });
  }

  async purgeExpiredSteps(storeId: string): Promise<void> {
    while (await this.repository.purgeExpiredStepsBatch(storeId, 5000));
  }
}
