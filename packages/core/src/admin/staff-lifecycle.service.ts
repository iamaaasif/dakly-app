import { Inject, Injectable } from '@nestjs/common';

import type { ChangeStaffRole } from '@dakly/contracts/staff-lifecycle';

import { Clock } from '../platform/clock';
import { StaffTransaction } from '../platform/database/staff-transaction';
import { staffLifecycleError } from './staff-lifecycle.errors';
import { StaffLifecycleRepository, type StaffAccount } from './staff-lifecycle.repository';
import { isStaffSessionCurrent } from './staff-session-policy';

@Injectable()
export class StaffLifecycleService {
  constructor(
    @Inject(StaffLifecycleRepository) private readonly repository: StaffLifecycleRepository,
    @Inject(StaffTransaction) private readonly transaction: StaffTransaction,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  disable(
    { id, sessionId }: { id: string; sessionId: string },
    staffId: string,
    reason: string,
    ip: string,
  ) {
    return this.transaction.run(id, async () => {
      const { target, now } = await this.authorize({ id, sessionId }, staffId);
      if (target.status === 'disabled') return;
      if (
        target.role === 'super_admin' &&
        !(await this.repository.hasOtherEnrolledSuperAdmin(id, staffId))
      )
        throw staffLifecycleError('STAFF_LAST_SUPER_ADMIN');

      await this.repository.disable(id, target, { reason, ip, now });
    });
  }

  changeRole(
    actor: { id: string; sessionId: string },
    staffId: string,
    input: ChangeStaffRole,
    ip: string,
  ) {
    return this.transaction.run(actor.id, async () => {
      const { target, now } = await this.authorize(actor, staffId);
      if (target.status !== 'active' || target.role !== input.expectedRole)
        throw staffLifecycleError('STAFF_ACCOUNT_CHANGED');
      if (target.role === input.role) return;
      if (
        target.role === 'super_admin' &&
        !(await this.repository.hasOtherEnrolledSuperAdmin(actor.id, staffId))
      )
        throw staffLifecycleError('STAFF_LAST_SUPER_ADMIN');
      await this.repository.changeRole(actor.id, target, {
        role: input.role,
        reason: input.reason,
        ip,
        now,
      });
    });
  }

  private async authorize({ id, sessionId }: { id: string; sessionId: string }, staffId: string) {
    const accounts = await this.repository.lockAccounts(id, staffId);
    const actor = accounts.find((account) => account.id === id);
    const session = await this.repository.session(id, sessionId);
    const now = this.clock.now();
    if (!isActiveSuperAdmin(actor) || !session || !isStaffSessionCurrent(session, now))
      throw staffLifecycleError('STAFF_ACCOUNT_ACCESS_CHANGED');
    const target = accounts.find((account) => account.id === staffId);
    if (!target) throw staffLifecycleError('STAFF_ACCOUNT_NOT_FOUND');
    return { target, now };
  }
}

function isActiveSuperAdmin(account: StaffAccount | undefined): boolean {
  return (
    account?.role === 'super_admin' &&
    account.status === 'active' &&
    Boolean(account.enrolledAt && account.accessSubject)
  );
}
