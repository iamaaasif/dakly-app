import { Inject, Injectable } from '@nestjs/common';

import type {
  AnnouncementPlanChoices,
  AnnouncementsPage,
  AnnouncementsQuery,
  ScheduleAnnouncementInput,
} from '@dakly/contracts/admin-announcements';

import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { announcementError } from './admin-announcements.errors';
import { AdminAnnouncementsRepository } from './admin-announcements.repository';

@Injectable()
export class AdminAnnouncementsService {
  constructor(
    @Inject(AdminAnnouncementsRepository) private readonly repository: AdminAnnouncementsRepository,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(staffId: string, query: AnnouncementsQuery): Promise<AnnouncementsPage> {
    const rows = await this.repository.list(staffId, query);
    const items = rows.slice(0, query.limit);
    return { items, nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null };
  }

  async plans(staffId: string): Promise<AnnouncementPlanChoices> {
    return { plans: await this.repository.plans(staffId) };
  }

  schedule(staffId: string, ip: string, { reason, ...content }: ScheduleAnnouncementInput) {
    const now = this.clock.now();
    if (Date.parse(content.endsAt) <= now.getTime()) throw announcementError('ANNOUNCEMENT_ENDED');
    return this.repository.create(
      { ...content, id: newId(), createdAt: now.toISOString(), cancelledAt: null },
      {
        staffId,
        ip,
        reason,
      },
    );
  }

  async cancel(staffId: string, ip: string, id: string, reason: string) {
    const result = await this.repository.cancel(id, this.clock.now(), { staffId, ip, reason });
    if (!result) throw announcementError('ANNOUNCEMENT_NOT_FOUND');
    return result;
  }
}
