import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, ne } from 'drizzle-orm';

import { bdAreas } from '@dakly/db/schema/areas';
import { contactAddresses } from '@dakly/db/schema/contact-addresses';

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
