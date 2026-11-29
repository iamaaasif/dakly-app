import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  arrayOverlaps,
  asc,
  count,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  ne,
  not,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';

import type {
  ConsentChannel,
  ContactIdentityResponse,
  ContactKind,
  ContactSource,
  UpdateContactInput,
} from '@dakly/contracts/contacts';
import {
  type reachableChannels,
  type SegmentCondition,
  type SegmentInnerGroup,
  type SegmentRules,
} from '@dakly/contracts/segments';
import { contactConsentCurrent } from '@dakly/db/schema/consents';
import { contactIdentities, contacts } from '@dakly/db/schema/contacts';

import { isConstraintViolation } from '../platform/database/error-code';
import { TenantDatabase } from '../platform/database/tenant-database';
import { isTotalsCondition, listWhere, totalsWhere } from './contact-filters.repository';

export type Contact = {
  id: string;
  name: string | null;
  phone: string | null;
  kind: ContactKind;
  tags: string[];
  createdAt: Date;
};

// What the send gate needs; the phone itself stays here.
export type ContactRecipient = {
  kind: ContactKind;
  isBlocked: boolean;
  isOverPlanLimit: boolean;
  hasPhone: boolean;
};

// An audience check also freezes the phone as each recipient's SMS destination.
export type AudienceRecipient = Omit<ContactRecipient, 'hasPhone'> & {
  id: string;
  phone: string | null;
};

export type TagChange = { tag: string; change: 'add' | 'remove' };

export type NewContact = {
  name: string;
  phone: string | null;
  source: ContactSource;
  kind: ContactKind;
  whatsappPhone?: string;
  email?: string;
  gender?: 'female' | 'male' | 'other';
  birthYear?: number;
  address?: string;
  district?: string;
  tags?: string[];
  notes?: string;
};

export type ContactChange = UpdateContactInput & { phoneVerifiedAt?: null };

export const contactColumns = {
  id: contacts.id,
  name: contacts.name,
  phone: contacts.phone,
  kind: contacts.kind,
  tags: contacts.tags,
  createdAt: contacts.createdAt,
};

@Injectable()
export class ContactsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async findById(storeId: string, id: string): Promise<Contact | undefined> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select(contactColumns)
        .from(contacts)
        .where(and(eq(contacts.storeId, storeId), eq(contacts.id, id), isNull(contacts.deletedAt)))
        .limit(1),
    );
    return rows[0];
  }

  async findRecipient(storeId: string, id: string): Promise<ContactRecipient | undefined> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          kind: contacts.kind,
          isBlocked: contacts.isBlocked,
          isOverPlanLimit: contacts.isOverPlanLimit,
          hasPhone: sql<boolean>`${contacts.phone} is not null`,
        })
        .from(contacts)
        .where(and(eq(contacts.storeId, storeId), eq(contacts.id, id), isNull(contacts.deletedAt)))
        .limit(1),
    );
    return rows[0];
  }

  // A deleted contact has none.
  async findTags(storeId: string, id: string): Promise<string[]> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ tags: contacts.tags })
        .from(contacts)
        .where(and(eq(contacts.storeId, storeId), eq(contacts.id, id), isNull(contacts.deletedAt)))
        .limit(1),
    );
    return row?.tags ?? [];
  }

  findRecipients(storeId: string, ids: string[]): Promise<AudienceRecipient[]> {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: contacts.id,
          kind: contacts.kind,
          isBlocked: contacts.isBlocked,
          isOverPlanLimit: contacts.isOverPlanLimit,
          phone: contacts.phone,
        })
        .from(contacts)
        .where(
          and(eq(contacts.storeId, storeId), inArray(contacts.id, ids), isNull(contacts.deletedAt)),
        ),
    );
  }

  async findIdentities(storeId: string, contactId: string): Promise<ContactIdentityResponse[]> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: contactIdentities.id,
          channel: contactIdentities.channel,
          channelConnectionId: contactIdentities.channelConnectionId,
          profileName: contactIdentities.profileName,
          firstSeenAt: contactIdentities.createdAt,
          lastPageUrl: contactIdentities.lastPageUrl,
        })
        .from(contactIdentities)
        .where(
          and(eq(contactIdentities.storeId, storeId), eq(contactIdentities.contactId, contactId)),
        )
        .orderBy(contactIdentities.createdAt, contactIdentities.id),
    );
    return rows.map((row) => ({ ...row, firstSeenAt: row.firstSeenAt.toISOString() }));
  }

  // Returns undefined when the phone already exists in this store.
  async insert(storeId: string, contact: NewContact): Promise<Contact | undefined> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(contacts)
        .values({ storeId, ...contact })
        .onConflictDoNothing({
          target: [contacts.storeId, contacts.phone],
          where: sql`${contacts.phone} is not null and ${contacts.deletedAt} is null`,
        })
        .returning(contactColumns),
    );
    return rows[0];
  }

  // Returns undefined for a missing or deleted contact.
  async update(
    storeId: string,
    id: string,
    change: ContactChange,
  ): Promise<Contact | 'phone_taken' | undefined> {
    try {
      const rows = await this.database.forStore(storeId, (tx) =>
        tx
          .update(contacts)
          .set(change)
          .where(
            and(eq(contacts.storeId, storeId), eq(contacts.id, id), isNull(contacts.deletedAt)),
          )
          .returning(contactColumns),
      );
      return rows[0];
    } catch (error) {
      if (isConstraintViolation(error, '23505', 'contacts_store_id_phone_key'))
        return 'phone_taken';
      throw error;
    }
  }

  // Adding a tag the contact has, or one past the limit, and removing one it lacks change nothing.
  async changeTag(storeId: string, id: string, change: TagChange, maxTags: number) {
    return (await this.changeTagForMany(storeId, [id], change, maxTags)).length > 0;
  }

  // One statement appends to each contact's current list, so a tag added since the list loaded is
  // kept. Returns the ids that changed.
  changeTagForMany(
    storeId: string,
    ids: string[],
    change: TagChange,
    maxTags: number,
  ): Promise<string[]> {
    const { tag } = change;
    const adding = change.change === 'add';
    const changesTags = adding
      ? sql`not (${tag} = any(${contacts.tags})) and cardinality(${contacts.tags}) < ${maxTags}`
      : sql`${tag} = any(${contacts.tags})`;
    const tags = adding
      ? sql`array_append(${contacts.tags}, ${tag})`
      : sql`array_remove(${contacts.tags}, ${tag})`;
    return this.database.forStore(storeId, async (tx) => {
      const changed = await tx
        .update(contacts)
        .set({ tags })
        .where(
          and(
            eq(contacts.storeId, storeId),
            inArray(contacts.id, ids),
            isNull(contacts.deletedAt),
            changesTags,
          ),
        )
        .returning({ id: contacts.id });
      return changed.map((row) => row.id);
    });
  }

  birthdayContactIds(
    storeId: string,
    birthday: { month: number; days: number[] },
    after: string | null,
    limit: number,
  ) {
    return this.database.forStore(storeId, async (tx) => {
      const rows = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            eq(contacts.storeId, storeId),
            eq(contacts.birthdayMonth, birthday.month),
            inArray(contacts.birthdayDay, birthday.days),
            isNull(contacts.deletedAt),
            after ? gt(contacts.id, after) : undefined,
          ),
        )
        .orderBy(asc(contacts.id))
        .limit(limit);
      return rows.map(({ id }) => id);
    });
  }

  async lockForConsent(storeId: string, ids: string[]): Promise<string[]> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(eq(contacts.storeId, storeId), inArray(contacts.id, ids), isNull(contacts.deletedAt)),
        )
        .orderBy(contacts.id)
        .for('no key update'),
    );
    return rows.map((row) => row.id);
  }

  // Both timestamps start from the database clock; a later edit makes them differ.
  // Locks hold later edits and consent changes until the caller has checked eligibility.
  async lockUneditedByImport(
    storeId: string,
    importId: string,
    page: { after?: string; limit: number },
  ): Promise<string[]> {
    const result = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            eq(contacts.storeId, storeId),
            eq(contacts.importId, importId),
            isNull(contacts.deletedAt),
            eq(contacts.updatedAt, contacts.createdAt),
            page.after ? gt(contacts.id, page.after) : undefined,
          ),
        )
        .orderBy(contacts.id)
        .limit(page.limit)
        .for('no key update'),
    );
    return result.map((row) => row.id);
  }

  async softDeleteAll(storeId: string, ids: string[], deletedAt: Date): Promise<string[]> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .update(contacts)
        .set({ deletedAt })
        .where(
          and(eq(contacts.storeId, storeId), inArray(contacts.id, ids), isNull(contacts.deletedAt)),
        )
        .returning({ id: contacts.id }),
    );
    return rows.map(({ id }) => id);
  }

  async countMatching(storeId: string, rules: SegmentRules): Promise<number> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx.select({ count: count() }).from(contacts).where(matching(storeId, rules)),
    );
    return row!.count;
  }

  async countReachable(
    storeId: string,
    rules: SegmentRules,
  ): Promise<Record<(typeof reachableChannels)[number], number>> {
    const reachableCount = (channel: ConsentChannel) =>
      sql<number>`count(*) filter (where ${exists(granted(storeId, channel))})`.mapWith(Number);
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          whatsapp: reachableCount('whatsapp'),
          sms: reachableCount('sms'),
          messenger: reachableCount('messenger'),
        })
        .from(contacts)
        .where(matching(storeId, rules)),
    );
    return row!;
  }

  async isMatching(storeId: string, id: string, rules: SegmentRules): Promise<boolean> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(and(matching(storeId, rules), eq(contacts.id, id)))
        .limit(1),
    );
    return rows.length > 0;
  }

  async listIdsMatching(
    storeId: string,
    rules: SegmentRules,
    page: { cursor?: string; limit: number; contactIds?: string[] },
  ): Promise<string[]> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            matching(storeId, rules),
            page.cursor ? gt(contacts.id, page.cursor) : undefined,
            page.contactIds ? inArray(contacts.id, page.contactIds) : undefined,
          ),
        )
        .orderBy(asc(contacts.id))
        .limit(page.limit),
    );
    return rows.map((row) => row.id);
  }
}

// Segments compile here because contacts owns the table (module-boundaries.md). Every value is a
// bound parameter. Not a customer and deleted contacts never match.
function matching(storeId: string, rules: SegmentRules): SQL | undefined {
  return and(
    eq(contacts.storeId, storeId),
    isNull(contacts.deletedAt),
    ne(contacts.kind, 'not_customer'),
    groupWhere(storeId, rules),
  );
}

function groupWhere(storeId: string, group: SegmentRules | SegmentInnerGroup): SQL | undefined {
  const parts = group.conditions.map((item: SegmentCondition | SegmentInnerGroup) =>
    'match' in item ? groupWhere(storeId, item) : conditionWhere(storeId, item),
  );
  return group.match === 'all' ? and(...parts) : or(...parts);
}

function conditionWhere(storeId: string, condition: SegmentCondition): SQL | undefined {
  if (isTotalsCondition(condition)) return totalsWhere(condition);
  switch (condition.field) {
    case 'tag':
      return condition.operator === 'is_any_of'
        ? arrayOverlaps(contacts.tags, condition.values)
        : not(arrayOverlaps(contacts.tags, condition.values));
    case 'district':
      return listWhere(contacts.district, condition);
    case 'contact':
      return listWhere(contacts.id, condition);
    case 'source':
      return listWhere(contacts.source, condition);
    case 'kind':
      return listWhere(contacts.kind, condition);
    case 'consent':
      return condition.granted
        ? exists(granted(storeId, condition.channel))
        : not(exists(granted(storeId, condition.channel)));
  }
}

const query = new QueryBuilder();

function granted(storeId: string, channel: ConsentChannel) {
  return query
    .select({ contactId: contactConsentCurrent.contactId })
    .from(contactConsentCurrent)
    .where(
      and(
        eq(contactConsentCurrent.storeId, storeId),
        eq(contactConsentCurrent.contactId, contacts.id),
        eq(contactConsentCurrent.channel, channel),
        eq(contactConsentCurrent.status, 'granted'),
      ),
    );
}
