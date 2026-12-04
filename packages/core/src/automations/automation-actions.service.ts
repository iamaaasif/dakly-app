import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import { publicReplyProblem } from '@dakly/contracts/automations/comment-reply';
import type { AutomationStep } from '@dakly/contracts/automations/graph';

import { AuditService } from '../audit/audit.service';
import { CommentAutomationRepliesService } from '../comments/comment-automation-replies.service';
import { ContactFollowUpsService } from '../contacts/contact-follow-ups.service';
import { ContactsService } from '../contacts/contacts.service';
import { InboxService } from '../messaging/inbox.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AppError } from '../platform/errors/app-error';
import type { ClaimedRun, RunClaim } from './automation-runs.repository';
import { failed, goOn, runAction, type RunFacts, type StepResult } from './automation-step-rules';

type ActionStep = Extract<AutomationStep, { kind: 'action' }>;
type HandoverRun = Pick<ClaimedRun, 'contactId' | 'graph' | 'triggerKey'>;

// A person gets one wording and keeps it on a retry; the next person's run id picks another, so the
// lines rotate across the shop's commenters.
export function pickLine(lines: string[], runId: string) {
  const hash = [...runId].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return lines[hash % lines.length]!;
}

// A reply Meta refused, or whose outcome is unknown, ends the run: an unknown reply may be on the
// post already, so it is never sent again.
const SENT = { reply_to_comment: 'replied_publicly', send_private_reply: 'sent_dm' } as const;

const endingErrors = ['COMMENT_REJECTED', 'COMMENT_UNCONFIRMED'];

@Injectable()
export class AutomationActionsService {
  constructor(
    @Inject(CommentAutomationRepliesService)
    private readonly replies: CommentAutomationRepliesService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ContactFollowUpsService)
    private readonly followUps: Pick<ContactFollowUpsService, 'createFromAutomation'>,
    @Inject(NotificationsService)
    private readonly notifications: Pick<NotificationsService, 'notify'>,
    @Inject(InboxService) private readonly inbox: Pick<InboxService, 'handOverFromWorkflow'>,
  ) {}

  // Comment replies call Meta outside the transaction that writes the step.
  async run(stepKey: string, step: ActionStep, facts: RunFacts, now: Date) {
    const { action } = step.action;
    return action === 'reply_to_comment' || action === 'send_private_reply'
      ? this.answerComment(stepKey, step, facts, now)
      : runAction(stepKey, step, now);
  }

  async applyChanges(
    storeId: string,
    run: HandoverRun & Pick<ClaimedRun, 'automationId'> & Pick<RunClaim, 'runId'>,
    { followUpTitle, handToPerson, tagChange, teamNotice, step }: StepResult,
    actor: AuditEntry['actor'],
  ): Promise<StepResult['step']> {
    if (tagChange) await this.applyTagChange(storeId, run, tagChange, actor);
    if (step && followUpTitle) {
      const created = await this.followUps.createFromAutomation(
        storeId,
        run.contactId,
        followUpTitle,
      );
      if (!created) return { ...step, outcome: 'skipped' };
    }
    if (step && teamNotice)
      await this.notifications.notify(storeId, {
        recipientPermission: 'automations.view',
        type: 'automation.team_notice',
        category: 'activity',
        dedupeKey: `workflow:${run.runId}:${step.stepKey}:team`,
        title: 'Workflow notice',
        body: teamNotice,
        actionUrl: `/automations/${run.automationId}/canvas`,
      });
    if (step && handToPerson && (await this.handOver(storeId, run)) === 'no_active_chat')
      return { ...step, outcome: 'skipped' };
    return step;
  }

  private async handOver(storeId: string, { contactId, graph, triggerKey }: HandoverRun) {
    if (graph.trigger.key !== 'message_received')
      return this.inbox.handOverFromWorkflow(storeId, { contactId });
    if (!triggerKey) return 'no_active_chat';
    return this.inbox.handOverFromWorkflow(storeId, { contactId, inboundMessageId: triggerKey });
  }

  private async applyTagChange(
    storeId: string,
    run: Pick<ClaimedRun, 'automationId' | 'contactId'>,
    change: NonNullable<StepResult['tagChange']>,
    actor: AuditEntry['actor'],
  ): Promise<void> {
    if (!(await this.contacts.changeTag(storeId, run.contactId, change, actor))) return;
    await this.audit.record(storeId, {
      actor,
      action:
        change.change === 'add' ? 'automation.contact_tag_added' : 'automation.contact_tag_removed',
      entityType: 'contact',
      entityId: run.contactId,
      after: { ids: [run.automationId] },
    });
  }

  private async answerComment(
    stepKey: string,
    { action, next }: ActionStep,
    facts: RunFacts,
    now: Date,
  ) {
    const { storeId, commentId } = facts;
    if (!commentId) return failed('This step needs a comment', now);
    try {
      const outcome = await this.send(storeId, commentId, action, facts);
      if (typeof outcome === 'object') return failed(outcome.problem, now);
      const done =
        outcome === 'sent' && action.action in SENT
          ? SENT[action.action as keyof typeof SENT]
          : 'skipped';
      return {
        ...goOn(next, now),
        step: { stepKey, kind: 'action', outcome: done },
      } satisfies StepResult;
    } catch (error) {
      if (error instanceof AppError && endingErrors.includes(error.code))
        return failed(error.message, now);
      throw error;
    }
  }

  private async send(
    storeId: string,
    commentId: string,
    action: ActionStep['action'],
    { runId, enteredAt }: Pick<RunFacts, 'runId' | 'enteredAt'>,
  ) {
    if (action.action === 'reply_to_comment') {
      const line = pickLine(action.lines, runId);
      // The graph schema already refuses these; a version saved before the rule must not post one.
      const problem = publicReplyProblem(line);
      return problem
        ? { problem }
        : this.replies.replyPublicly(storeId, commentId, line, enteredAt);
    }
    if (action.action === 'send_private_reply')
      return this.replies.replyPrivately(storeId, commentId, {
        ...action,
        originatedAt: enteredAt,
      });
    return { problem: 'This action does not answer a comment' };
  }
}
