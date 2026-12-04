import { Inject, Injectable } from '@nestjs/common';

import type { AutomationExitReason } from '@dakly/contracts/automations';
import type { AutomationGraph, AutomationStep } from '@dakly/contracts/automations/graph';
import { usesConfirmLink } from '@dakly/contracts/automations/text';

import { ContactsService } from '../contacts/contacts.service';
import { LinksService } from '../links/links.service';
import { MessagingService } from '../messaging/messaging.service';
import { BuyerOrdersService } from '../orders/buyer-orders.service';
import { OrderReportingService } from '../orders/order-reporting.service';
import { SegmentsService } from '../segments/segments.service';
import { SendPolicyService } from '../sending/send-policy.service';
import { AutomationRunsRepository } from './automation-runs.repository';
import {
  atLeastOrAtMost,
  goOn,
  type StepResult,
  type Condition,
  isTotalCondition,
  hasHappened,
  isChatChannel,
  MESSENGER_WINDOW_MS,
  operationKey,
  type PathChoice,
  type RunFacts,
  type SendStep,
  type TotalCondition,
} from './automation-step-rules';

// The goal, exit conditions, workflow filters and condition paths, read for one run.
@Injectable()
export class AutomationConditionsService {
  constructor(
    @Inject(SegmentsService) private readonly segments: SegmentsService,
    @Inject(SendPolicyService) private readonly sendPolicy: SendPolicyService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(OrderReportingService) private readonly orders: OrderReportingService,
    @Inject(AutomationRunsRepository) private readonly repository: AutomationRunsRepository,
    @Inject(BuyerOrdersService) private readonly buyerOrders: BuyerOrdersService,
    @Inject(LinksService) private readonly links: LinksService,
  ) {}

  // Checked before every step (feature 09): the goal, the exit conditions, then the workflow
  // filters.
  async exitReason(
    graph: AutomationGraph,
    facts: RunFacts,
    at: Date,
  ): Promise<AutomationExitReason | undefined> {
    const { goal, exitConditions, workflowFilters } = graph;
    const order = await this.orderProgress(graph, facts);
    const needsOrder =
      goal?.kind === 'placed_order' || exitConditions.some((exit) => exit.kind === 'placed_order');
    const placedOrder = needsOrder && (await this.placedOrder(facts, at));
    const progress = { order, placedOrder, replied: await this.replyProgress(graph, facts) };
    if (goal && hasHappened(goal, facts, progress)) return 'goal';
    if (exitConditions.some((exit) => hasHappened(exit, facts, progress))) return 'exit_condition';
    for (const filter of workflowFilters)
      if (!(await this.holds(filter, facts, at))) return 'workflow_filter';
    return undefined;
  }

  private async replyProgress({ goal, exitConditions }: AutomationGraph, facts: RunFacts) {
    if (goal?.kind !== 'replied' && !exitConditions.some(({ kind }) => kind === 'replied'))
      return false;
    const { storeId, contactId, runId, graph, triggerKey } = facts;
    if (graph.trigger.key === 'message_received')
      return (
        !!triggerKey && this.messaging.hasInboundReplyAfterTrigger(storeId, contactId, triggerKey)
      );
    const sends = await this.repository.listSentSteps(storeId, runId);
    for (const { stepKey } of sends) {
      if (
        await this.messaging.hasInboundReplyAfterOperation(
          storeId,
          contactId,
          operationKey({ runId, stepKey }),
        )
      )
        return true;
    }
    return false;
  }

  private async orderProgress(graph: AutomationGraph, { storeId, orderId }: RunFacts) {
    const readsOrder = graph.exitConditions.some(
      ({ kind }) => kind === 'order_confirmed' || kind === 'order_cancelled',
    );
    return readsOrder && orderId ? this.orders.progress(storeId, orderId) : undefined;
  }

  private placedOrder({ storeId, contactId, enteredAt, orderId }: RunFacts, through: Date) {
    return this.buyerOrders.hasPlacedOrder(storeId, {
      contactId,
      after: enteredAt,
      through,
      triggerOrderId: orderId,
    });
  }

  async tappedLinkStepKeys(
    {
      storeId,
      contactId,
      runId,
      graph,
    }: Pick<RunFacts, 'storeId' | 'contactId' | 'runId' | 'graph'>,
    step: AutomationStep,
  ): Promise<string[]> {
    if (
      graph.goal?.kind !== 'tapped_link' &&
      !graph.exitConditions.some(({ kind }) => kind === 'tapped_link') &&
      !(
        step.kind === 'condition' && step.paths.some(({ condition }) => condition.kind === 'tapped')
      )
    )
      return [];
    const sends = await this.repository.listSentSteps(storeId, runId);
    // The redirect commits the tap before the subscriber runs, so decisions read Links directly.
    const tapped = new Set(
      await this.links.tappedWorkflowSends(
        storeId,
        contactId,
        sends.map(({ id }) => id),
      ),
    );
    return sends.filter(({ id }) => tapped.has(id)).map(({ stepKey }) => stepKey);
  }

  // Read again inside the send gate. A confirmation message goes out only while the order
  // still waits in To confirm, so on hold, confirmed or cancelled ends the run before the send.
  async refreshExitReason(facts: RunFacts, step: SendStep, at: Date) {
    const { storeId, contactId, orderId } = facts;
    const tags = await this.contacts.findTags(storeId, contactId);
    const tappedStepKeys = await this.tappedLinkStepKeys(facts, step);
    const exit = await this.exitReason(facts.graph, { ...facts, tags, tappedStepKeys }, at);
    if (exit) return exit;
    if (await this.staffReplied(facts)) return 'staff_replied';
    if (!orderId) return undefined;
    if (
      !hasConfirmationButtons(facts.templateKey, step) &&
      !usesConfirmLink(step.message.text) &&
      !usesConfirmLink(step.message.messengerText ?? '')
    )
      return undefined;
    const order = await this.orders.progress(storeId, orderId);
    return order?.isAwaitingConfirmation ? undefined : 'order_not_awaiting_confirmation';
  }

  // A person answering the chat wins over a message the automation has not sent yet.
  private async staffReplied({ graph, storeId, contactId, enteredAt }: RunFacts) {
    return (
      graph.trigger.key === 'message_received' &&
      (await this.messaging.hasStaffReplySince(storeId, contactId, enteredAt))
    );
  }

  async resolveSplit(
    stepKey: string,
    {
      step,
      facts,
      now,
    }: { step: Extract<AutomationStep, { kind: 'condition' }>; facts: RunFacts; now: Date },
  ): Promise<StepResult> {
    const choice = (await this.firstHoldingPath(step.paths, facts, now)) ?? {
      outcome: 'else',
      next: step.elseNext,
    };
    return {
      ...goOn(choice.next, now),
      step: { stepKey, kind: 'condition', outcome: choice.outcome },
    };
  }

  async firstHoldingPath(
    paths: { condition: Condition; next: string }[],
    facts: RunFacts,
    at: Date,
  ): Promise<PathChoice | undefined> {
    for (const [index, path] of paths.entries())
      if (await this.holds(path.condition, facts, at))
        return { outcome: `path_${index + 1}`, next: path.next };
    return undefined;
  }

  private async holdsTotal(storeId: string, contactId: string, condition: TotalCondition) {
    const totals = await this.orders.buyerTotals(storeId, contactId);
    return condition.kind === 'total_spent'
      ? atLeastOrAtMost(condition, totals.netSpendPoisha, condition.amountPoisha)
      : atLeastOrAtMost(condition, totals.ordersCount, condition.count);
  }

  private async holds(condition: Condition, facts: RunFacts, at: Date): Promise<boolean> {
    const { storeId, contactId } = facts;
    if (isTotalCondition(condition)) return this.holdsTotal(storeId, contactId, condition);
    switch (condition.kind) {
      case 'tapped':
        return facts.tappedStepKeys.includes(condition.stepKey);
      case 'has_tag':
        return facts.tags.includes(condition.tag);
      case 'in_segment':
        return this.segments.hasContact(storeId, condition.segmentId, contactId);
      // Reachable means the contact has an address and an open window on the channel; consent is
      // the send step's own check.
      case 'reachable': {
        const { channel } = condition;
        const route = isChatChannel(channel)
          ? await this.messaging.latestChatRoute(storeId, contactId, channel)
          : undefined;
        const request = {
          contactId,
          channel,
          category: 'transactional',
          at,
          windowClosesAt: route && new Date(route.lastInboundAt.getTime() + MESSENGER_WINDOW_MS),
        } as const;
        return (await this.sendPolicy.check(storeId, request)).action === 'send';
      }
      case 'placed_order':
        return this.placedOrder(facts, at);
      case 'replied':
        return this.hasReply(facts, condition);
    }
  }

  private hasReply(
    { storeId, contactId, runId }: RunFacts,
    { stepKey, buttonKeys }: Extract<Condition, { kind: 'replied' }>,
  ) {
    if (buttonKeys.length > 0)
      return this.repository.hasReplyButton(storeId, { runId, contactId, stepKey, buttonKeys });
    return this.messaging.hasInboundReplyAfterOperation(
      storeId,
      contactId,
      operationKey({ runId, stepKey }),
    );
  }
}

function hasConfirmationButtons(templateKey: string | null, step: SendStep): boolean {
  return (
    templateKey === 'cod_order_confirmation' &&
    step.channels.includes('messenger') &&
    step.message.buttons.some(({ key }) => key === 'confirm' || key === 'cancel')
  );
}
