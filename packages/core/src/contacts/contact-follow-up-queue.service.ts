import { Inject, Injectable } from '@nestjs/common';

import type {
  FollowUpQueuePage,
  FollowUpQueueQuery,
} from '@dakly/contracts/customer-follow-up-queue';

import { UsersService } from '../auth/users.service';
import { Clock } from '../platform/clock';
import { StoresService } from '../stores/stores.service';
import { ContactFollowUpQueueRepository } from './contact-follow-up-queue.repository';

@Injectable()
export class ContactFollowUpQueueService {
  constructor(
    @Inject(ContactFollowUpQueueRepository)
    private readonly repository: ContactFollowUpQueueRepository,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(storeId: string, query: FollowUpQueueQuery): Promise<FollowUpQueuePage> {
    const timeZone = await this.stores.timeZone(storeId);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(this.clock.now());
    const rows = await this.repository.list(storeId, query, { day, timeZone });
    const page = rows.slice(0, query.limit);
    const assignees = [
      ...new Set(page.flatMap((item) => (item.assigneeUserId ? [item.assigneeUserId] : []))),
    ];
    const names = new Map((await this.users.profiles(assignees)).map(({ id, name }) => [id, name]));
    const items = page.map(({ assigneeUserId, dueAt, cursorDueAt: _cursor, ...item }) => ({
      ...item,
      dueAt: dueAt?.toISOString() ?? null,
      assigneeName: names.get(assigneeUserId ?? '') ?? null,
    }));
    const last = page.at(-1);
    return {
      items,
      timeZone,
      nextCursor:
        last && rows.length > query.limit ? `${last.cursorDueAt ?? 'none'}|${last.id}` : null,
    };
  }
}
