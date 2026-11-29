import { describe, expect, it } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';

import type { StoresService } from '../stores/stores.service';
import type { TeamService } from '../team/team.service';
import type { AutomationReviewRepository } from './automation-review.repository';
import { AutomationReviewService } from './automation-review.service';
import type { AutomationsRepository } from './automations.repository';

const held = new Date('2026-11-29T05:00:00Z');

function build(options: { onlyOwnersAndAdminsApprove: boolean; canApprove: boolean }) {
  const calls: string[] = [];
  const repository = {
    list: async () => ({
      total: 2,
      items: [
        {
          runId: 'run-1',
          contactId: 'contact-1',
          contactName: 'রিনা',
          stepKey: 'offer',
          heldAt: held,
          graph: { steps: { offer: { kind: 'send', message: { text: 'নতুন শাড়ি এসেছে' } } } },
        },
      ],
    }),
    approve: async () => (calls.push('approve'), 1),
    cancel: async () => (calls.push('cancel'), 1),
  };
  const service = new AutomationReviewService(
    { find: async () => ({ status: 'active' }) } as unknown as AutomationsRepository,
    repository as unknown as AutomationReviewRepository,
    {
      sendingSettings: async () => ({
        onlyOwnersAndAdminsApprove: options.onlyOwnersAndAdminsApprove,
      }),
    } as unknown as StoresService,
    { canApproveSends: () => options.canApprove } as unknown as TeamService,
  );
  return { service, calls };
}

const access = {} as StoreAccess;

describe('AutomationReviewService', () => {
  it('lists held messages with the step text', async () => {
    const { service } = build({ onlyOwnersAndAdminsApprove: true, canApprove: true });

    expect(await service.list('store', 'automation')).toEqual({
      total: 2,
      items: [
        {
          runId: 'run-1',
          contactId: 'contact-1',
          contactName: 'রিনা',
          stepKey: 'offer',
          heldAt: '2026-11-29T05:00:00.000Z',
          text: 'নতুন শাড়ি এসেছে',
        },
      ],
    });
  });

  it('refuses to send held messages when only owners and admins approve and the member is neither', async () => {
    const { service, calls } = build({ onlyOwnersAndAdminsApprove: true, canApprove: false });

    await expect(service.approve('store', 'automation', {}, access)).rejects.toMatchObject({
      code: 'AUTOMATION_APPROVAL_DENIED',
    });
    expect(calls).toEqual([]);
  });

  it('lets any editor send when the shop has no approval rule', async () => {
    const { service } = build({ onlyOwnersAndAdminsApprove: false, canApprove: false });

    expect(await service.approve('store', 'automation', {}, access)).toEqual({ count: 1 });
  });

  it('lets an editor cancel held messages without approval rights', async () => {
    const { service, calls } = build({ onlyOwnersAndAdminsApprove: true, canApprove: false });

    expect(await service.cancel('store', 'automation', {})).toEqual({ count: 1 });
    expect(calls).toEqual(['cancel']);
  });
});
