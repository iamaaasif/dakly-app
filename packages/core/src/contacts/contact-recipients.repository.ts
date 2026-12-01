import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import type { ContactKind } from '@dakly/contracts/contacts';
import { contacts } from '@dakly/db/schema/contacts';

import { TenantDatabase } from '../platform/database/tenant-database';

// What the send gate needs; the phone itself stays here.
export type ContactRecipient = {
  kind: ContactKind;
  isBlocked: boolean;
  isOverPlanLimit: boolean;
  hasPhone: boolean;
  hasWhatsappPhone: boolean;
  name: string | null;
};

// An audience check freezes the phone, or the WhatsApp number, as the destination.
export type AudienceRecipient = Omit<ContactRecipient, 'hasPhone' | 'hasWhatsappPhone'> & {
  id: string;
  phone: string | null;
  whatsappPhone: string | null;
};

@Injectable()
export class ContactRecipientsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async findRecipient(storeId: string, id: string): Promise<ContactRecipient | undefined> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          kind: contacts.kind,
          isBlocked: contacts.isBlocked,
          isOverPlanLimit: contacts.isOverPlanLimit,
          hasPhone: sql<boolean>`${contacts.phone} is not null`,
          hasWhatsappPhone: sql<boolean>`${contacts.whatsappPhone} is not null`,
          name: contacts.name,
        })
        .from(contacts)
        .where(and(eq(contacts.storeId, storeId), eq(contacts.id, id), isNull(contacts.deletedAt)))
        .limit(1),
    );
    return rows[0];
  }

  findRecipients(storeId: string, ids: string[]): Promise<AudienceRecipient[]> {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: contacts.id,
          kind: contacts.kind,
          isBlocked: contacts.isBlocked,
          isOverPlanLimit: contacts.isOverPlanLimit,
          name: contacts.name,
          phone: contacts.phone,
          whatsappPhone: contacts.whatsappPhone,
        })
        .from(contacts)
        .where(
          and(eq(contacts.storeId, storeId), inArray(contacts.id, ids), isNull(contacts.deletedAt)),
        ),
    );
  }
}
