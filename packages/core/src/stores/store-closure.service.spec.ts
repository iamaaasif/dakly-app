import { describe, expect, it } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';

import type { AuditService } from '../audit/audit.service';
import type { BillingService } from '../billing/billing.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { TeamService } from '../team/team.service';
import type { StoreClosureRepository } from './store-closure.repository';
import { StoreClosureService } from './store-closure.service';

const STORE_ID = '0193a3c4-5d1e-7b8f-9a0b-1c2d3e4f5a6b';
const USER_ID = '0193a3c4-5d1e-7b8f-9a0b-1c2d3e4f5a6c';
const NOW = new Date('2026-11-29T00:00:00Z');
const owner = { role: 'owner' } as StoreAccess;
const admin = { role: 'admin' } as StoreAccess;

function setup(store: { status: string; deleteAfter: Date | null }) {
  const state = { ...store, name: 'Rina Fashion' };
  const events: string[] = [];
  const repository = {
    find: async () => state,
    markClosing: async (_id: string, deleteAfter: Date) => {
      state.status = 'closing';
      state.deleteAfter = deleteAfter;
      return true;
    },
    markActive: async () => state.status === 'closing' && state.deleteAfter! > NOW,
  };
  const service = new StoreClosureService(
    repository as unknown as StoreClosureRepository,
    { runLocked: (_id: string, work: () => unknown) => work() } as unknown as StoreTransaction,
    {
      stopForClosure: async () => void events.push('billing stopped'),
    } as unknown as BillingService,
    {
      record: async (_id: string, entry: { action: string }) => void events.push(entry.action),
    } as unknown as AuditService,
    { canCloseStore: (access: StoreAccess) => access.role === 'owner' } as TeamService,
    { now: () => NOW } as Clock,
  );
  return { service, events };
}

describe('StoreClosureService', () => {
  it('closes the store, stops billing and sets deletion 30 days out', async () => {
    const { service, events } = setup({ status: 'active', deleteAfter: null });

    const result = await service.close(
      STORE_ID,
      { storeName: 'Rina Fashion' },
      { userId: USER_ID, access: owner },
    );

    expect(result).toEqual({ status: 'closing', deleteAfter: '2026-12-29T00:00:00.000Z' });
    expect(events).toEqual(['billing stopped', 'store.closure_requested']);
  });

  it('refuses a member who is not the Owner', async () => {
    const { service } = setup({ status: 'active', deleteAfter: null });

    await expect(
      service.close(STORE_ID, { storeName: 'Rina Fashion' }, { userId: USER_ID, access: admin }),
    ).rejects.toMatchObject({ code: 'STORE_CLOSE_DENIED' });
  });

  it('refuses when the typed name differs', async () => {
    const { service } = setup({ status: 'active', deleteAfter: null });

    await expect(
      service.close(STORE_ID, { storeName: 'rina fashion' }, { userId: USER_ID, access: owner }),
    ).rejects.toMatchObject({ code: 'STORE_CLOSE_NAME_MISMATCH' });
  });

  it('keeps the first deadline when closing twice', async () => {
    const deleteAfter = new Date('2026-12-20T00:00:00Z');
    const { service, events } = setup({ status: 'closing', deleteAfter });

    const result = await service.close(
      STORE_ID,
      { storeName: 'Rina Fashion' },
      { userId: USER_ID, access: owner },
    );

    expect(result).toEqual({ status: 'closing', deleteAfter: deleteAfter.toISOString() });
    expect(events).toEqual([]);
  });

  it('refuses to close a suspended store', async () => {
    const { service } = setup({ status: 'suspended', deleteAfter: null });

    await expect(
      service.close(STORE_ID, { storeName: 'Rina Fashion' }, { userId: USER_ID, access: owner }),
    ).rejects.toMatchObject({ code: 'STORE_CLOSE_NOT_ALLOWED' });
  });

  it('reopens inside 30 days and refuses after the deadline', async () => {
    const inside = setup({ status: 'closing', deleteAfter: new Date('2026-12-20T00:00:00Z') });
    expect(await inside.service.reopen(STORE_ID, USER_ID, 'Owner asked by phone')).toEqual({
      status: 'active',
      deleteAfter: null,
    });
    expect(inside.events).toEqual(['store.closure_undone']);

    const late = setup({ status: 'closing', deleteAfter: new Date('2026-11-01T00:00:00Z') });
    await expect(late.service.reopen(STORE_ID, USER_ID, 'Too late')).rejects.toMatchObject({
      code: 'STORE_REOPEN_NOT_ALLOWED',
    });
  });
});
