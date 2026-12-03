import { Inject, Injectable } from '@nestjs/common';

import type {
  ChangeFollowUp,
  CreateFollowUp,
  FollowUp,
  FollowUpAssignee,
  FollowUpPage,
  FollowUpPageQuery,
} from '@dakly/contracts/customer-follow-ups';
import type { StoreAccess } from '@dakly/contracts/team';

import { UsersService } from '../auth/users.service';
import { Clock } from '../platform/clock';
import { TeamService } from '../team/team.service';
import { ContactFollowUpsRepository, type FollowUpChanges } from './contact-follow-ups.repository';
import { contactError } from './contacts.errors';
import { ContactsRepository } from './contacts.repository';

type FollowUpRow = Awaited<ReturnType<ContactFollowUpsRepository['list']>>[number];
type Member = { userId: string; access: StoreAccess };

@Injectable()
export class ContactFollowUpsService {
  constructor(
    @Inject(ContactFollowUpsRepository) private readonly repository: ContactFollowUpsRepository,
    @Inject(ContactsRepository) private readonly contacts: ContactsRepository,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(storeId: string, contactId: string, query: FollowUpPageQuery): Promise<FollowUpPage> {
    if (!(await this.contacts.findById(storeId, contactId)))
      throw contactError('CONTACT_NOT_FOUND');
    const rows = await this.repository.list(storeId, contactId, query);
    const items = await this.responses(rows.slice(0, query.limit));
    return { items, nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null };
  }

  async assignees(storeId: string): Promise<FollowUpAssignee[]> {
    const ids = await this.team.userIdsWithPermission(storeId, 'customers.view');
    const people: FollowUpAssignee[] = [];
    for (let start = 0; start < ids.length; start += 100) {
      const batch = await this.users.profiles(ids.slice(start, start + 100));
      people.push(...batch.map(({ id, name }) => ({ userId: id, name })));
    }
    return people.sort((a, b) => a.name.localeCompare(b.name));
  }

  async create(storeId: string, contactId: string, userId: string, input: CreateFollowUp) {
    const dueAt = this.futureDate(input.dueAt);
    await this.requireAssignee(storeId, input.assigneeUserId);
    const row = await this.repository.create(storeId, contactId, {
      title: input.title,
      dueAt,
      assigneeUserId: input.assigneeUserId,
      createdByUserId: userId,
    });
    if (!row) throw contactError('CONTACT_NOT_FOUND');
    return (await this.responses([row]))[0]!;
  }

  async createFromAutomation(storeId: string, contactId: string, title: string): Promise<boolean> {
    const row = await this.repository.create(storeId, contactId, { title, source: 'automation' });
    return row !== undefined;
  }

  async change(
    storeId: string,
    key: { contactId: string; followUpId: string },
    member: Member,
    input: ChangeFollowUp,
  ): Promise<FollowUp> {
    const editor = this.team.canAccess(member.access, 'customers', 'edit');
    const row = await this.repository.find(storeId, key.contactId, key.followUpId);
    if (!row) throw contactError('FOLLOW_UP_NOT_FOUND');
    if (!editor && (row.assigneeUserId !== member.userId || input.action === 'assign'))
      throw contactError('FOLLOW_UP_EDIT_NOT_ALLOWED');
    if (row.status !== 'open') throw contactError('FOLLOW_UP_CLOSED');
    const changes = await this.changes(storeId, input);
    const updated = await this.repository.change(
      storeId,
      { ...key, assignedUserId: editor ? undefined : member.userId },
      changes,
    );
    if (!updated) throw contactError('FOLLOW_UP_CHANGED');
    return (await this.responses([updated]))[0]!;
  }

  private async changes(storeId: string, input: ChangeFollowUp): Promise<FollowUpChanges> {
    const now = this.clock.now();
    if (input.action === 'complete') return { status: 'done', doneAt: now, updatedAt: now };
    if (input.action === 'snooze') return { dueAt: this.futureDate(input.dueAt), updatedAt: now };
    await this.requireAssignee(storeId, input.assigneeUserId);
    return { assigneeUserId: input.assigneeUserId, updatedAt: now };
  }

  private async responses(rows: FollowUpRow[]): Promise<FollowUp[]> {
    const ids = [
      ...new Set(rows.flatMap(({ assigneeUserId }) => (assigneeUserId ? [assigneeUserId] : []))),
    ];
    const profiles = new Map((await this.users.profiles(ids)).map(({ id, name }) => [id, name]));
    return rows.map(({ dueAt, doneAt, ...row }) => ({
      ...row,
      dueAt: dueAt?.toISOString() ?? null,
      doneAt: doneAt?.toISOString() ?? null,
      assigneeName: profiles.get(row.assigneeUserId ?? '') ?? null,
    }));
  }

  private futureDate(value: string) {
    const date = new Date(value);
    if (date <= this.clock.now()) throw contactError('FOLLOW_UP_DUE_IN_PAST');
    return date;
  }

  private async requireAssignee(storeId: string, userId: string | null) {
    if (!userId) return;
    const access = await this.team.accessFor(storeId, userId);
    if (!access || !this.team.canAccess(access, 'customers', 'view'))
      throw contactError('FOLLOW_UP_ASSIGNEE_UNAVAILABLE');
  }
}
