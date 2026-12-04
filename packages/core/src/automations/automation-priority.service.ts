import { Inject, Injectable } from '@nestjs/common';

import { automationTemplates, type TemplateKey } from '@dakly/contracts/automations/templates';

import { AppError } from '../platform/errors/app-error';
import { DAY_MS } from '../platform/time';
import type { SendDecision } from '../sending/send-policy.service';
import { StoresService } from '../stores/stores.service';
import { AutomationConditionsService } from './automation-conditions.service';
import { AutomationMessengerSendService } from './automation-messenger-send.service';
import { AutomationPriorityRepository } from './automation-priority.repository';
import {
  holdOrEnd,
  requiresSendReview,
  type RunFacts,
  sendLateness,
  type SendStep,
} from './automation-step-rules';

type Competition = {
  category: SendStep['category'];
  dispatchAt: Date;
  schedulerTime: Date;
  decision: SendDecision;
};

type DueCandidate = Awaited<ReturnType<AutomationPriorityRepository['dueMarketingSteps']>>[number];

function rank(templateKey: string | null) {
  const category = templateKey && automationTemplates[templateKey as TemplateKey]?.category;
  if (category === 'abandoned') return 0;
  if (category === 'welcome') return 1;
  return 2;
}

@Injectable()
export class AutomationPriorityService {
  constructor(
    @Inject(AutomationPriorityRepository) private readonly repository: AutomationPriorityRepository,
    @Inject(AutomationMessengerSendService)
    private readonly messenger: AutomationMessengerSendService,
    @Inject(AutomationConditionsService) private readonly conditions: AutomationConditionsService,
    @Inject(StoresService) private readonly stores: StoresService,
  ) {}

  // The dispatch contact lock covers both reads, then the caller records the reservation.
  async hasHigherPriority(
    { storeId, contactId, runId, templateKey }: RunFacts,
    { category, dispatchAt, schedulerTime, decision }: Competition,
  ): Promise<boolean> {
    if (category !== 'marketing' || !canCompare(decision)) return false;
    const currentRank = rank(templateKey);
    const precedes = (other: { templateKey: string | null; earlierEntry: boolean }) => {
      const otherRank = rank(other.templateKey);
      return otherRank < currentRank || (otherRank === currentRank && other.earlierEntry);
    };
    // A winner can reserve and advance before this job runs. Earlier, unrelated sends still
    // count under D41 but cannot change this step's skip outcome.
    const committed = await this.repository.committedMarketingSteps(
      storeId,
      contactId,
      runId,
      new Date(dispatchAt.getTime() - DAY_MS),
    );
    if (committed.some(precedes)) return true;
    if (decision.action !== 'send') return false;

    const candidates = await this.repository.dueMarketingSteps(
      storeId,
      contactId,
      runId,
      schedulerTime,
    );
    for (const candidate of candidates.filter(precedes)) {
      if (await this.canSend({ storeId, contactId }, candidate, dispatchAt, schedulerTime))
        return true;
    }
    return false;
  }

  private async canSend(
    { storeId, contactId }: Pick<RunFacts, 'storeId' | 'contactId'>,
    candidate: DueCandidate,
    dispatchAt: Date,
    schedulerTime: Date,
  ) {
    const step = eligibleStep(candidate, schedulerTime);
    if (!step || (await this.stores.isWorkObsolete(storeId, candidate.enteredAt))) return false;
    const facts = { ...candidate, storeId, contactId, tags: [], tappedStepKeys: [] };
    if (await this.conditions.refreshExitReason(facts, step, dispatchAt)) return false;

    const checked = await this.messenger.checkChannels(storeId, step, contactId, true);
    if (checked.decision.action !== 'send') return false;
    // SMS is disabled in release one. Keep the policy check for when that channel is enabled.
    if (checked.channel === 'sms') return true;
    try {
      return await this.messenger.canRender(storeId, {
        contactId,
        orderId: facts.orderId,
        step,
        channel: checked.channel,
        route: checked.route,
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'AUTOMATION_ORDER_MISSING') return false;
      throw error;
    }
  }
}

function canCompare(decision: SendDecision) {
  return (
    decision.action === 'send' ||
    (decision.action === 'skip' && decision.reason === 'frequency_cap')
  );
}

function eligibleStep(candidate: DueCandidate, now: Date): SendStep | undefined {
  const step = candidate.graph.steps[candidate.stepKey];
  if (step?.kind !== 'send' || step.category !== 'marketing') return undefined;
  if (
    requiresSendReview(step, candidate.reviewApprovedStepKey === candidate.stepKey) ||
    holdOrEnd(candidate, now) ||
    sendLateness(candidate.wakeAt, now, candidate)
  )
    return undefined;
  return step;
}
