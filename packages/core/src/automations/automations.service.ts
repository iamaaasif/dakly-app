import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import {
  type AutomationDetailResponse,
  type AutomationListQuery,
  type AutomationListResponse,
  type AutomationPauseReason,
  type AutomationResponse,
  type AutomationStepStats,
  type AutomationStatus,
  type ChangeAutomationInput,
  type CreateAutomationInput,
  MAX_AUTOMATIONS_PER_STORE,
} from '@dakly/contracts/automations';
import { isChannelSendable, isTriggerAvailable } from '@dakly/contracts/automations/catalogue';
import {
  type AutomationGraph,
  type AutomationStep,
  nextStepKeys,
} from '@dakly/contracts/automations/graph';
import { automationTemplates } from '@dakly/contracts/automations/templates';
import type { StoreAccess } from '@dakly/contracts/team';

import { AnalyticsService } from '../analytics/analytics.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { DAY_MS } from '../platform/time';
import { requireSmsAvailable } from '../sms/sms.service';
import { StoresService } from '../stores/stores.service';
import { TeamService } from '../team/team.service';
import { WalletService } from '../wallets/wallet.service';
import { WhatsAppTemplateLookupService } from '../whatsapp-templates/whatsapp-template-lookup.service';
import { AutomationAnalyticsRepository } from './automation-analytics.repository';
import { AutomationStepStatsRepository } from './automation-step-stats.repository';
import { automationError } from './automations.errors';
import { type Automation, AutomationsRepository } from './automations.repository';

// Writes take the actor (services.md); nothing records it for automations yet.
type Actor = AuditEntry['actor'];
type Approver = { access: StoreAccess; actor: Actor };

// Feature 09 and state-machines.md. Disable on the list is pause; Delete is archive.
const STATUS_MOVES = {
  publish: { from: ['draft', 'active', 'paused'], to: 'active' },
  enable: { from: ['paused'], to: 'active' },
  pause: { from: ['active'], to: 'paused' },
  archive: { from: ['draft', 'active', 'paused'], to: 'archived' },
} as const satisfies Record<string, { from: readonly AutomationStatus[]; to: AutomationStatus }>;
type StatusMove = keyof typeof STATUS_MOVES;
// The Pause button records a manual pause; moving to active or archiving clears either reason.
const PAUSE_REASONS = {
  publish: { pauseReason: null },
  enable: { pauseReason: null },
  pause: { pauseReason: 'manual', hasBalanceResumeSendAllowance: false },
  archive: { pauseReason: null },
} as const satisfies Record<
  StatusMove,
  { pauseReason: AutomationPauseReason | null; hasBalanceResumeSendAllowance?: boolean }
>;

// An archived workflow is deleted for the shop; its versions stay for the runs on them.
const VISIBLE_STATUSES = ['draft', 'active', 'paused'] as const;

const MIN_WAIT_BEFORE_SPLIT_MINUTES = 2 * 60;

@Injectable()
export class AutomationsService {
  constructor(
    @Inject(AutomationsRepository) private readonly repository: AutomationsRepository,
    @Inject(AutomationAnalyticsRepository)
    private readonly analyticsRepository: AutomationAnalyticsRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(WalletService) private readonly wallets: WalletService,
    @Inject(AnalyticsService) private readonly reports: AnalyticsService,
    @Inject(AutomationStepStatsRepository)
    private readonly stepResults: AutomationStepStatsRepository,
    @Inject(WhatsAppTemplateLookupService)
    private readonly templates: WhatsAppTemplateLookupService,
  ) {}

  messageTotals(storeId: string, range: { from: string; through: string; timeZone: string }) {
    return this.repository.messageTotals(storeId, range);
  }

  liveInRange(storeId: string, range: { from: string; through: string; timeZone: string }) {
    return this.analyticsRepository.inRange(storeId, range);
  }

  async list(storeId: string, query: AutomationListQuery): Promise<AutomationListResponse> {
    const since = new Date(this.clock.now().getTime() - 30 * DAY_MS);
    const rows = await this.repository.list(storeId, VISIBLE_STATUSES, query, since);
    const { current } = await this.reports.periods(storeId, 30);
    const page = rows.slice(0, query.limit);
    const attribution = await this.reports.attributionBySource(
      storeId,
      current,
      'automation',
      page.map(({ id }) => id),
    );
    const items = page.map(({ publishedGraph, enteredLast30Days, ...row }) => {
      const graph = publishedGraph ?? row.graph;
      const steps = Object.values(graph.steps);
      const channels = [
        ...new Set(steps.flatMap((step) => (step.kind === 'send' ? step.channels : []))),
      ];
      return {
        ...toAutomationResponse(row),
        trigger: graph.trigger.key,
        stepCount: steps.length,
        channels,
        enteredLast30Days,
        attributedRevenuePoisha: attribution[row.id]!.revenuePoisha,
      };
    });
    return { items, nextCursor: rows.length > query.limit ? items.at(-1)!.id : null };
  }

  // The plan page shows how many automations are running, not drafts or paused ones.
  countActive(storeId: string): Promise<number> {
    return this.repository.countWithStatus(storeId, ['active']);
  }

  async stepStats(storeId: string, automationId: string): Promise<AutomationStepStats> {
    await this.findVisible(storeId, automationId);
    const { steps, money, splits } = await this.stepResults.stepStats(storeId, automationId);
    const moneyByStep = new Map(money.map((row) => [row.stepKey, row]));
    const results: AutomationStepStats = { steps: {}, splits: {} };
    for (const { stepKey, ...counts } of steps) {
      const earned = moneyByStep.get(stepKey);
      results.steps[stepKey] = {
        ...counts,
        orders: earned?.orders ?? 0,
        revenuePoisha: Number(earned?.revenuePoisha ?? 0),
      };
    }
    for (const { stepKey, revenuePoisha, ...path } of splits)
      (results.splits[stepKey] ??= []).push({ ...path, revenuePoisha: Number(revenuePoisha) });
    for (const paths of Object.values(results.splits)) paths.sort((a, b) => a.path - b.path);
    return results;
  }

  async get(storeId: string, automationId: string): Promise<AutomationDetailResponse> {
    const automation = await this.findVisible(storeId, automationId);
    const [versions, activeRuns] = await Promise.all([
      this.repository.listVersions(storeId, automationId),
      this.repository.countActiveRuns(storeId, automationId),
    ]);
    return {
      ...toAutomationResponse(automation),
      activeRuns,
      versions: versions.map((version) => ({
        ...version,
        publishedAt: version.publishedAt.toISOString(),
      })),
    };
  }

  // The store lock makes the 100-workflow limit hold under concurrent creates.
  async create(
    storeId: string,
    input: CreateAutomationInput,
    actor: Actor,
  ): Promise<AutomationResponse> {
    return this.transaction.runLocked(storeId, async () => {
      if (
        (await this.repository.countWithStatus(storeId, VISIBLE_STATUSES)) >=
        MAX_AUTOMATIONS_PER_STORE
      )
        throw automationError('AUTOMATION_LIMIT_REACHED');
      const draft =
        'templateKey' in input
          ? { ...input, graph: automationTemplates[input.templateKey].graph }
          : input;
      // The live trigger starts as the first draft's; only Publish changes it after that.
      const automation = await this.repository.insert(storeId, {
        ...draft,
        triggerType: draft.graph.trigger.key,
        createdByUserId: actor.kind === 'user' ? actor.userId : null,
      });
      return toAutomationResponse(automation);
    });
  }

  // The draft changes freely, also while a version is live; Publish copies it.
  async change(
    storeId: string,
    automationId: string,
    input: ChangeAutomationInput,
    _actor: Actor,
  ): Promise<AutomationResponse> {
    const automation = await this.repository.change(
      storeId,
      { id: automationId, from: VISIBLE_STATUSES },
      { ...input, updatedAt: this.clock.now() },
    );
    if (!automation) throw automationError('AUTOMATION_NOT_FOUND');
    return toAutomationResponse(automation);
  }

  // Runs already in the workflow keep the version they entered (feature 09).
  async publish(
    storeId: string,
    automationId: string,
    { access, actor }: Approver,
  ): Promise<AutomationResponse> {
    await this.checkCanApprove(storeId, access);
    return this.transaction.run(storeId, async () => {
      // The status update locks the row first, so a second publish or a draft edit waits, and
      // the checks run on the graph that is published. A refusal rolls the status back.
      const locked = await this.move(storeId, automationId, 'publish');
      checkPublishable(locked.graph);
      await this.checkHandover(storeId, locked.graph);
      await this.checkTemplates(storeId, locked.graph);
      const now = this.clock.now();
      const version = await this.repository.insertVersion(storeId, automationId, {
        graph: locked.graph,
        publishedByUserId: actor.kind === 'user' ? actor.userId : null,
        publishedAt: now,
      });
      const published = await this.repository.change(
        storeId,
        { id: automationId, from: ['active'] },
        { publishedVersionId: version.id, triggerType: locked.graph.trigger.key, updatedAt: now },
      );
      return toAutomationResponse(published!);
    });
  }

  private async checkHandover(storeId: string, graph: AutomationGraph) {
    const handover = Object.entries(graph.steps).find(
      ([, step]) => step.kind === 'action' && step.action.action === 'hand_to_person',
    );
    if (!handover || (await this.stores.settings(storeId)).extensions.includes('chats')) return;
    throw automationError('AUTOMATION_ACTION_UNAVAILABLE', [
      { path: `steps.${handover[0]}`, message: 'Turn on Chats to hand a conversation to staff' },
    ]);
  }

  // A template is checked again at every send, because Meta can pause one after this check.
  private async checkTemplates(storeId: string, graph: AutomationGraph) {
    for (const [key, step] of Object.entries(graph.steps)) {
      const wanted = step.kind === 'send' ? step.message.whatsappTemplate : undefined;
      if (step.kind !== 'send' || !wanted) continue;
      const checked = await this.templates.check(storeId, wanted.templateId, {
        category: step.category,
        variableCount: wanted.variables.length,
      });
      if ('problem' in checked)
        throw automationError('AUTOMATION_TEMPLATE_UNUSABLE', [
          { path: `steps.${key}`, message: checked.problem },
        ]);
    }
  }

  async enable(
    storeId: string,
    automationId: string,
    { access }: Approver,
  ): Promise<AutomationResponse> {
    await this.checkCanApprove(storeId, access);
    return this.move(storeId, automationId, 'enable');
  }

  pause(storeId: string, automationId: string, _actor: Actor): Promise<AutomationResponse> {
    return this.move(storeId, automationId, 'pause');
  }

  async archive(storeId: string, automationId: string, _actor: Actor): Promise<void> {
    await this.move(storeId, automationId, 'archive');
  }

  // "Stop the old version": runs still on it exit at their next step. The live version is
  // stopped by pausing the workflow instead.
  async stopVersion(
    storeId: string,
    automationId: string,
    versionId: string,
    _actor: Actor,
  ): Promise<void> {
    const automation = await this.findVisible(storeId, automationId);
    if (automation.publishedVersionId === versionId)
      throw automationError('AUTOMATION_VERSION_IS_CURRENT');
    if (!(await this.repository.stopVersion(storeId, automationId, versionId)))
      throw automationError('AUTOMATION_VERSION_NOT_FOUND');
  }

  // Inside the send step's transaction. Only the first run short of SMS credits pauses the
  // workflow and posts a card for the owner.
  async pauseForBalance(storeId: string, automationId: string): Promise<void> {
    const revision = await this.wallets.currentRevision(storeId, 'sms_credits');
    const now = await this.repository.schedulerTime(storeId);
    const paused = await this.repository.pauseForBalance(storeId, automationId, revision, now);
    if (!paused) return;
    await this.notifications.notify(storeId, {
      type: 'automation.paused_for_balance',
      category: 'fix_now',
      dedupeKey: `automation-balance:${automationId}:${revision}`,
      recipientPermission: 'billing.edit',
      title: `"${paused.name}" paused: SMS balance too low`,
      body: 'Add SMS credits to resume the workflow.',
      actionUrl: TOP_UP_PATH,
    });
  }

  // A delayed credit event cannot resume a pause whose gate already saw that ledger revision.
  async resumeAfterTopUp(storeId: string, entryId: string): Promise<void> {
    await this.transaction.run(storeId, async () => {
      const revision = await this.wallets.topUpRevision(storeId, 'sms_credits', entryId);
      if (revision === undefined) return;
      const ids = await this.repository.lockBalancePaused(storeId, revision);
      if (ids.length === 0) return;
      const resumedAt = await this.repository.schedulerTime(storeId);
      await this.repository.resumeBalancePaused(storeId, ids, resumedAt);
    });
  }

  private async move(
    storeId: string,
    automationId: string,
    move: StatusMove,
  ): Promise<AutomationResponse> {
    const { from, to } = STATUS_MOVES[move];
    // Only a top-up ends a pause for a short balance (resumeAfterTopUp).
    const automation = await this.repository.change(
      storeId,
      { id: automationId, from },
      { status: to, ...PAUSE_REASONS[move], updatedAt: this.clock.now() },
      to === 'active' ? 'balance' : undefined,
    );
    if (automation) return toAutomationResponse(automation);
    const current = await this.findVisible(storeId, automationId);
    if (current.status === 'paused' && current.pauseReason === 'balance')
      throw automationError('AUTOMATION_PAUSED_BY_SYSTEM', [
        { path: 'pauseReason', message: 'balance' },
      ]);
    throw automationError('AUTOMATION_STATUS_NOT_ALLOWED');
  }

  // Publish and Enable let a workflow send (CAMP-R1), so the store's approval setting covers
  // them as it covers campaign approval.
  private async checkCanApprove(storeId: string, access: StoreAccess) {
    const { onlyOwnersAndAdminsApprove } = await this.stores.sendingSettings(storeId);
    if (onlyOwnersAndAdminsApprove && !this.team.canApproveSends(access))
      throw automationError('AUTOMATION_APPROVAL_DENIED');
  }

  private async findVisible(storeId: string, automationId: string): Promise<Automation> {
    const automation = await this.repository.find(storeId, automationId);
    if (!automation || automation.status === 'archived')
      throw automationError('AUTOMATION_NOT_FOUND');
    return automation;
  }
}

// The shop app has no top-up screen until PAY-8; Settings is where billing will live.
const TOP_UP_PATH = '/settings';
// The graph schema already refused a path with no end or a loop. These checks need to know what
// the store can use today.
function checkPublishable(graph: AutomationGraph) {
  checkRunnable(graph);
  if (!isTriggerAvailable(graph.trigger.key))
    throw automationError('AUTOMATION_TRIGGER_UNAVAILABLE', [
      { path: 'trigger.key', message: `${graph.trigger.key} is not available yet` },
    ]);
  for (const [key, step] of Object.entries(graph.steps)) {
    if (step.kind === 'send' && step.channels.includes('sms')) requireSmsAvailable();
    if (step.kind === 'send' && !step.channels.some(isChannelSendable))
      throw automationError('AUTOMATION_CHANNEL_UNREACHABLE', [
        { path: `steps.${key}`, message: 'No channel on this step can send yet' },
      ]);
    if (step.kind === 'condition') checkReplyButtons(graph, key, step);
    for (const sendKey of splitSendKeys(step))
      if (shortestWait(graph.steps, sendKey, key, new Map()) < MIN_WAIT_BEFORE_SPLIT_MINUTES)
        throw automationError('AUTOMATION_SPLIT_TOO_SOON', [
          { path: `steps.${key}`, message: `Less than 2 hours after ${sendKey}` },
        ]);
  }
}

function checkReplyButtons(
  graph: AutomationGraph,
  key: string,
  step: Extract<AutomationStep, { kind: 'condition' }>,
) {
  for (const { condition } of step.paths) {
    if (condition.kind !== 'replied' || !condition.buttonKeys.length) continue;
    const send = graph.steps[condition.stepKey];
    if (
      send?.kind !== 'send' ||
      !send.channels.includes('messenger') ||
      !condition.buttonKeys.every((key) =>
        send.message.buttons.some((button) => button.key === key),
      )
    )
      throw automationError('AUTOMATION_REPLY_BUTTON_UNAVAILABLE', [
        { path: `steps.${key}`, message: 'Choose buttons on the referenced Messenger send' },
      ]);
  }
}

type ActionKind = Extract<AutomationStep, { kind: 'action' }>['action']['action'];
// The runner's actions; the others wait for the feature that owns them.
const RUNNABLE_ACTIONS: readonly ActionKind[] = [
  'add_tag',
  'remove_tag',
  'create_task',
  'notify_team',
  'hand_to_person',
  'reply_to_comment',
  'send_private_reply',
];

function checkRunnable({ workflowFilters, steps }: AutomationGraph) {
  // A workflow-wide filter runs before the first message, when no send in this run can be tapped.
  if (workflowFilters.some((filter) => filter.kind === 'tapped'))
    throw automationError('AUTOMATION_TAPS_UNAVAILABLE', [
      { path: 'workflowFilters', message: 'Use a split after the message to check for a tap' },
    ]);
  for (const [key, step] of Object.entries(steps)) {
    if (step.kind === 'action' && !RUNNABLE_ACTIONS.includes(step.action.action))
      throw automationError('AUTOMATION_ACTION_UNAVAILABLE', [
        { path: `steps.${key}`, message: `${step.action.action} is not available yet` },
      ]);
  }
}

function splitSendKeys(step: AutomationStep): string[] {
  if (step.kind !== 'condition') return [];
  return step.paths.flatMap(({ condition }) =>
    condition.kind === 'tapped' || condition.kind === 'replied' ? [condition.stepKey] : [],
  );
}

// A wait for a time of day, a weekday or the window closing may end a minute later, so only a
// duration or an event timeout counts.
function guaranteedWait(step: AutomationStep): number {
  if (step.kind !== 'wait') return 0;
  if (step.wait.until === 'duration') return step.wait.minutes;
  if (step.wait.until === 'event') return step.wait.timeoutMinutes;
  return 0;
}

// The least wait on any path from one step to another, or Infinity when no path reaches it.
// The graph schema refuses loops, so the walk ends.
function shortestWait(
  steps: AutomationGraph['steps'],
  from: string,
  to: string,
  known: Map<string, number>,
): number {
  if (from === to) return 0;
  const cached = known.get(from);
  if (cached !== undefined) return cached;
  const step = steps[from]!;
  // An exit step has no next step, and Math.min() of nothing is Infinity.
  const after = Math.min(...nextStepKeys(step).map((next) => shortestWait(steps, next, to, known)));
  const total = guaranteedWait(step) + after;
  known.set(from, total);
  return total;
}

function toAutomationResponse(automation: Automation): AutomationResponse {
  return {
    ...automation,
    createdAt: automation.createdAt.toISOString(),
    updatedAt: automation.updatedAt.toISOString(),
  };
}
