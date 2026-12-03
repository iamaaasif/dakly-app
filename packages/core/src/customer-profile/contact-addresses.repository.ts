import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { bdAreas } from '@dakly/db/schema/areas';
import { contactAddresses } from '@dakly/db/schema/contact-addresses';
import { contacts } from '@dakly/db/schema/contacts';

import { TenantDatabase } from '../platform/database/tenant-database';

export type ContactAddressRow = typeof contactAddresses.$inferSelect;

type AddressWrite = Partial<
  Pick<
    typeof contactAddresses.$inferInsert,
    'label' | 'addressLine' | 'district' | 'bdAreaId' | 'isDefault'
  >
>;

@Injectable()
export class ContactAddressesRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  list(storeId: string, contactId: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(contactAddresses)
        .where(
          and(eq(contactAddresses.storeId, storeId), eq(contactAddresses.contactId, contactId)),
        )
        .orderBy(asc(contactAddresses.createdAt), asc(contactAddresses.id)),
    );
  }

  listWithAreas(storeId: string, contactId: string) {
    const district = alias(bdAreas, 'district');
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          address: contactAddresses,
          area: {
            id: bdAreas.id,
            name: bdAreas.name,
            nameBn: bdAreas.nameBn,
            parentId: bdAreas.parentId,
            kind: bdAreas.kind,
            districtId: sql<number>`coalesce(${district.id}, ${bdAreas.id})`,
            districtName: sql<string>`coalesce(${district.name}, ${bdAreas.name})`,
          },
        })
        .from(contactAddresses)
        .leftJoin(
          bdAreas,
          and(eq(bdAreas.id, contactAddresses.bdAreaId), ne(bdAreas.kind, 'division')),
        )
        .leftJoin(district, and(eq(district.id, bdAreas.parentId), eq(district.kind, 'district')))
        .where(
          and(eq(contactAddresses.storeId, storeId), eq(contactAddresses.contactId, contactId)),
        )
        .orderBy(asc(contactAddresses.createdAt), asc(contactAddresses.id)),
    );
  }

  // Two adds for one customer at once would both see "no address yet"; the row lock makes the second wait.
  async lockContact(storeId: string, contactId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            eq(contacts.storeId, storeId),
            eq(contacts.id, contactId),
            isNull(contacts.deletedAt),
          ),
        )
        .for('update'),
    );
    return Boolean(row);
  }

  move(storeId: string, { fromId, toId }: { fromId: string; toId: string }, ids: string[]) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .update(contactAddresses)
        .set({ contactId: toId, isDefault: false })
        .where(
          and(
            eq(contactAddresses.storeId, storeId),
            eq(contactAddresses.contactId, fromId),
            inArray(contactAddresses.id, ids),
          ),
        )
        .returning({ id: contactAddresses.id }),
    );
  }

  async count(storeId: string, contactId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ total: count() })
        .from(contactAddresses)
        .where(
          and(eq(contactAddresses.storeId, storeId), eq(contactAddresses.contactId, contactId)),
        ),
    );
    return row?.total ?? 0;
  }

  async areaExists(storeId: string, bdAreaId: number) {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx.select({ id: bdAreas.id }).from(bdAreas).where(eq(bdAreas.id, bdAreaId)),
    );
    return rows.length > 0;
  }

  async clearDefault(storeId: string, contactId: string, exceptId: string | null) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(contactAddresses)
        .set({ isDefault: false })
        .where(
          and(
            eq(contactAddresses.storeId, storeId),
            eq(contactAddresses.contactId, contactId),
            eq(contactAddresses.isDefault, true),
            exceptId ? ne(contactAddresses.id, exceptId) : undefined,
          ),
        ),
    );
  }

  async insert(storeId: string, contactId: string, values: Required<AddressWrite>) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(contactAddresses)
        .values({ storeId, contactId, ...values })
        .returning(),
    );
    return row;
  }

  async update(storeId: string, contactId: string, addressId: string, values: AddressWrite) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(contactAddresses)
        .set(values)
        .where(
          and(
            eq(contactAddresses.storeId, storeId),
            eq(contactAddresses.contactId, contactId),
            eq(contactAddresses.id, addressId),
          ),
        )
        .returning(),
    );
    return row;
  }

  async remove(storeId: string, contactId: string, addressId: string) {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .delete(contactAddresses)
        .where(
          and(
            eq(contactAddresses.storeId, storeId),
            eq(contactAddresses.contactId, contactId),
            eq(contactAddresses.id, addressId),
          ),
        )
        .returning({ id: contactAddresses.id }),
    );
    return rows.length > 0;
  }
}
