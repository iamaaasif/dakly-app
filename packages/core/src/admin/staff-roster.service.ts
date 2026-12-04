import { Inject, Injectable } from '@nestjs/common';

import type {
  StaffRosterEntry,
  StaffRosterPage,
  StaffRosterQuery,
} from '@dakly/contracts/staff-roster';

import { Clock } from '../platform/clock';
import { StaffRosterRepository } from './staff-roster.repository';

@Injectable()
export class StaffRosterService {
  constructor(
    @Inject(StaffRosterRepository) private readonly repository: StaffRosterRepository,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(actorId: string, query: StaffRosterQuery): Promise<StaffRosterPage> {
    const rows = await this.repository.list(actorId, query, this.clock.now());
    const items = rows.slice(0, query.limit).map(({ passkey, totp, lastSignInAt, ...row }) => {
      const methods: StaffRosterEntry['methods'] = [];
      if (passkey) methods.push('passkey');
      if (totp) methods.push('totp');
      return { ...row, methods, lastSignInAt: lastSignInAt?.toISOString() ?? null };
    });
    return { items, nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null };
  }
}
