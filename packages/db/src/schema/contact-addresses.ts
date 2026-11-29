import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { bdAreas } from './areas';
import { createdAt, id, updatedAt } from './columns';
import { contacts } from './contacts';
import { stores } from './stores';

// A customer's saved delivery addresses, each with a name the shop picks ("Home", "Office"). An
// order copies the address it uses (D26), so editing or deleting one here never changes an order.
export const contactAddresses = pgTable(
  'contact_addresses',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    contactId: uuid('contact_id').notNull(),
    label: text('label').notNull(),
    addressLine: text('address_line').notNull(),
    district: text('district'),
    // The thana or area from the courier area list, so the address matches a courier zone.
    bdAreaId: integer('bd_area_id').references(() => bdAreas.id),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: 'contact_addresses_contact_id_store_fk',
      columns: [table.storeId, table.contactId],
      foreignColumns: [contacts.storeId, contacts.id] as [AnyPgColumn, AnyPgColumn],
    }).onDelete('cascade'),
    index('contact_addresses_contact_idx').on(table.storeId, table.contactId, table.createdAt),
    index('contact_addresses_bd_area_id_idx').on(table.bdAreaId),
    // At most one default address per customer.
    uniqueIndex('contact_addresses_one_default_key')
      .on(table.storeId, table.contactId)
      .where(sql`${table.isDefault}`),
    check('contact_addresses_label_length', sql`char_length(${table.label}) between 1 and 40`),
    check(
      'contact_addresses_line_length',
      sql`char_length(${table.addressLine}) between 1 and 500`,
    ),
  ],
);
