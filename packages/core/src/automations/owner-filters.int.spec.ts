import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { automationTemplates } from '@dakly/contracts/automations/templates';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { AutomationEventWaitsRepository } from './automation-event-waits.repository';
import { AutomationRunsRepository } from './automation-runs.repository';
import { AutomationsRepository } from './automations.repository';

const graph = automationTemplates.welcome_new_subscriber.graph;
const visible = ['draft', 'active', 'paused'] as const;
const now = new Date('2026-11-16T05:00:00Z');

describe('automation filters without RLS assistance', () => {
  const f = new OwnerIsolationFixture();
  const repository = new AutomationsRepository(f.tenant);
  const runs = new AutomationRunsRepository(f.tenant, f.connection.db);
  const replies = new AutomationEventWaitsRepository(f.tenant);
  beforeAll(() => f.setup());
  afterAll(() => f.close());

  async function published(storeId: string, userId: string, versionGraph = graph) {
    const automation = await repository.insert(storeId, {
      name: 'নতুন গ্রাহককে স্বাগতম',
      graph: versionGraph,
      triggerType: 'consent_given',
      createdByUserId: userId,
    });
    const version = await repository.insertVersion(storeId, automation.id, {
      graph: versionGraph,
      publishedByUserId: userId,
      publishedAt: now,
    });
    return { automation, version };
  }

  it('wakes an active reply wait once, for the referenced send and store', async () => {
    const versionGraph = {
      ...graph,
      steps: {
        ...graph.steps,
        wait: {
          kind: 'wait',
          wait: { until: 'event', event: 'replied', stepKey: 'welcome', timeoutMinutes: 120 },
          next: 'end',
        },
      },
    } as const;
    const { automation, version } = await published(f.a, f.userA, versionGraph);
    const contactId = randomUUID();
    const runId = randomUUID();
    await f.connection.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'মিতা','manual','customer')",
      [contactId, f.a],
    );
    await f.connection.pool.query("update automations set status='active' where id=$1", [
      automation.id,
    ]);
    await f.connection.pool.query(
      `insert into automation_runs(id,store_id,automation_id,version_id,contact_id,trigger_key,current_step_key,status,wake_at)
       values($1,$2,$3,$4,$5,'reply-test','wait','waiting',now() + interval '1 hour')`,
      [runId, f.a, automation.id, version.id, contactId],
    );
    await f.connection.pool.query(
      `insert into automation_run_steps(id,store_id,run_id,contact_id,step_key,kind,outcome,provider_message_id,created_at)
       values (gen_random_uuid(),$1,$2,$3,'welcome','send','sent','expected-provider-message',now() - interval '2 minutes'),
              (gen_random_uuid(),$1,$2,$3,'other','send','sent','other-provider-message',now() - interval '1 minute'),
              (gen_random_uuid(),$1,$2,$3,'wait','wait','scheduled',null,now() - interval '30 seconds')`,
      [f.a, runId, contactId],
    );

    expect(await replies.hasScheduledWait(f.b, runId, 'wait')).toBe(false);
    expect(await replies.hasScheduledWait(f.a, runId, 'wait')).toBe(true);
    const signal = { kind: 'replied' } as const;
    expect(await replies.listWaiting(f.a, contactId, new Date(0), signal)).toEqual([]);
    expect(await replies.listWaiting(f.b, contactId, new Date(), signal)).toEqual([]);
    const [waiting] = await replies.listWaiting(f.a, contactId, new Date(), signal);
    expect(waiting).toMatchObject({
      runId,
      stepKey: 'wait',
      providerMessageId: 'expected-provider-message',
    });
    if (!waiting) throw new Error('expected a pending reply wait');
    expect(await replies.wake(f.b, waiting)).toBe(false);
    expect(await replies.wake(f.a, waiting)).toBe(true);
    expect(await replies.wake(f.a, waiting)).toBe(false);
    const run = await f.row('automation_runs', runId);
    expect(run.current_step_key).toBe('wait');
    expect(Date.parse(run.wake_at)).toBeLessThan(Date.parse(waiting.wakeAt));
  });

  it('saves into the selected store and reads and changes only its workflows', async () => {
    const a = await published(f.a, f.userA);
    const b = await published(f.b, f.userB);

    expect((await f.row('automations', b.automation.id)).store_id).toBe(f.b);
    expect((await f.row('automation_versions', b.version.id)).store_id).toBe(f.b);
    expect(b.version.version).toBe(1);
    expect(await repository.find(f.b, a.automation.id)).toBeUndefined();
    expect(
      (await repository.list(f.b, visible, { limit: 100 }, new Date(0))).map((row) => row.id),
    ).toEqual([b.automation.id]);
    expect(await repository.countWithStatus(f.b, visible)).toBe(1);
    expect(await repository.listVersions(f.b, a.automation.id)).toEqual([]);

    expect(
      await repository.change(
        f.b,
        { id: a.automation.id, from: visible },
        { name: 'চুরি', updatedAt: now },
      ),
    ).toBeUndefined();
    expect(await repository.stopVersion(f.b, a.automation.id, a.version.id)).toBe(false);
    const fromStoreB = { graph, publishedByUserId: f.userB, publishedAt: now };
    await expect(repository.insertVersion(f.b, a.automation.id, fromStoreB)).rejects.toThrow();
    // A workflow with no version yet: the composite foreign key refuses it, not the unique index.
    const unpublished = await repository.insert(f.a, {
      name: 'জন্মদিনের শুভেচ্ছা',
      graph,
      triggerType: 'consent_given',
      createdByUserId: f.userA,
    });
    await expect(repository.insertVersion(f.b, unpublished.id, fromStoreB)).rejects.toThrow();
    const written = await f.connection.pool.query(
      'select id from automation_versions where automation_id=any($1::uuid[]) and store_id=$2',
      [[a.automation.id, unpublished.id], f.b],
    );
    expect(written.rows).toEqual([]);
    expect(await repository.listVersions(f.a, unpublished.id)).toEqual([]);
    expect(await repository.listVersions(f.a, a.automation.id)).toEqual([
      expect.objectContaining({ id: a.version.id, isStopped: false }),
    ]);
    expect(await repository.find(f.a, a.automation.id)).toMatchObject({ name: a.automation.name });
  });

  it('pauses and resumes for balance only in the selected store', async () => {
    const a = await published(f.a, f.userA);
    const b = await published(f.b, f.userB);
    await f.connection.pool.query("update automations set status='active' where id=$1", [
      a.automation.id,
    ]);
    expect(await repository.pauseForBalance(f.b, a.automation.id, 1, now)).toBeUndefined();
    expect(await f.row('automations', a.automation.id)).toMatchObject({
      status: 'active',
      balance_pause_revision: null,
    });
    for (const { automation } of [a, b])
      await f.connection.pool.query(
        "update automations set status='paused', pause_reason='balance', balance_pause_revision=1 where id=$1",
        [automation.id],
      );
    const toActive = { status: 'active', pauseReason: null, updatedAt: now } as const;
    const pausedWorkflow = { id: a.automation.id, from: ['paused'] } as const;

    expect(await repository.change(f.b, pausedWorkflow, toActive)).toBeUndefined();
    expect(await repository.change(f.a, pausedWorkflow, toActive, 'balance')).toBeUndefined();
    await f.tenant.forStore(f.b, async () => {
      const ids = await repository.lockBalancePaused(f.b, 2);
      expect(ids).toEqual([b.automation.id]);
      await repository.resumeBalancePaused(f.b, [...ids, a.automation.id], now);
    });

    expect(await f.row('automations', a.automation.id)).toMatchObject({
      status: 'paused',
      pause_reason: 'balance',
      balance_resumed_at: null,
    });
    expect(await f.row('automations', b.automation.id)).toMatchObject({
      status: 'active',
      pause_reason: null,
    });
  });

  it('reads, moves and records runs only in the selected store', async () => {
    const a = await published(f.a, f.userA);
    const contactId = randomUUID();
    await f.connection.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'সুমি','manual','customer')",
      [contactId, f.a],
    );
    const runId = randomUUID();
    const claimedAt = new Date('2026-11-16T05:00:00.000Z');
    await f.connection.pool.query(
      "insert into automation_runs(id,store_id,automation_id,version_id,contact_id,trigger_key,current_step_key,status,claimed_at) values($1,$2,$3,$4,$5,'k','welcome','running',$6)",
      [runId, f.a, a.automation.id, a.version.id, contactId, claimedAt],
    );
    const claim = { runId, stepKey: 'welcome', claimedAt };
    const step = { stepKey: 'welcome', kind: 'wait', outcome: 'scheduled' } as const;

    expect(await runs.findRun(f.b, runId)).toBeUndefined();
    const renewedAt = new Date('2026-11-16T05:01:00.000Z');
    expect(await runs.startWork(f.b, claim, renewedAt)).toBeUndefined();
    expect((await f.row('automation_runs', runId)).attempts).toBe(0);
    // Renewing to the same time keeps the claim the rest of this test uses.
    expect(await runs.startWork(f.a, claim, claimedAt)).toEqual({ attempts: 1, claimedAt });
    expect(await runs.moveRun(f.b, claim, { status: 'done' })).toBe(false);
    expect(await runs.moveRunIfLive(f.b, claim, { status: 'done' })).toBe(false);
    await expect(runs.insertStep(f.b, runId, contactId, step)).rejects.toThrow();
    expect((await f.row('automation_runs', runId)).status).toBe('running');

    await runs.insertStep(f.a, runId, contactId, step);
    expect(await runs.findRun(f.a, runId)).toMatchObject({
      contactId,
      claimedAt,
      attempts: 1,
      graph,
    });
    const stepId = randomUUID();
    const sending = {
      id: stepId,
      stepKey: 'offer',
      kind: 'send',
      outcome: 'sending',
      sentAt: claimedAt,
    } as const;
    await runs.insertStep(f.a, runId, contactId, sending);
    const tap = { contactId, sendStepId: stepId, tappedAt: renewedAt };
    await replies.recordLinkTap(f.b, tap);
    await replies.recordLinkTap(f.a, { ...tap, contactId: randomUUID() });
    expect(await runs.listTappedStepKeys(f.a, runId)).toEqual([]);
    await replies.recordLinkTap(f.a, tap);
    await replies.recordLinkTap(f.a, { ...tap, tappedAt: new Date(renewedAt.getTime() + 1_000) });
    expect(await runs.listTappedStepKeys(f.b, runId)).toEqual([]);
    expect(await runs.listTappedStepKeys(f.a, runId)).toEqual(['offer']);
    const recorded = await f.row('automation_run_steps', stepId);
    expect(Date.parse(String(recorded.link_tapped_at))).toBe(renewedAt.getTime());
    expect(await runs.findSendingStep(f.b, runId, 'offer')).toBeUndefined();
    await expect(runs.findSendingStep(f.a, runId, 'offer', true)).rejects.toThrow(
      'requires an active store transaction',
    );
    expect(
      await f.tenant.forStore(f.a, () => runs.findSendingStep(f.a, runId, 'offer', true)),
    ).toMatchObject({ id: stepId });
    await runs.changeStep(f.b, runId, 'offer', { outcome: 'sent' });
    expect(await runs.findSendingStep(f.a, runId, 'offer')).toEqual({
      id: stepId,
      channel: null,
      firstTriedAt: null,
      latestDispatchAt: claimedAt,
      optOutUrl: null,
      renderedText: null,
      destinationHash: null,
      providerMessageId: null,
    });
    const incompleteId = randomUUID();
    await runs.insertStep(f.a, runId, contactId, {
      id: incompleteId,
      stepKey: 'older-send',
      kind: 'send',
      outcome: 'sending',
    });
    expect(await runs.findSendingStep(f.a, runId, 'older-send')).toEqual({
      id: incompleteId,
      channel: null,
      firstTriedAt: null,
      latestDispatchAt: null,
      optOutUrl: null,
      renderedText: null,
      destinationHash: null,
      providerMessageId: null,
    });
    await runs.changeStep(f.a, runId, 'offer', { outcome: 'sent' });
    expect(await runs.findSendingStep(f.a, runId, 'offer')).toBeUndefined();
    expect(await runs.moveRun(f.a, claim, { status: 'done' })).toBe(true);
  });
});
