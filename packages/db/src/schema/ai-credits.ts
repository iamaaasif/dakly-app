import { sql } from 'drizzle-orm';
import {
  foreignKey,
  type AnyPgColumn,
  type PgTableExtraConfigValue,
  check,
  bigint,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { aiCreditLedgerKinds } from '@dakly/contracts/ai-credits';
import { paymentGateways } from '@dakly/contracts/payments';

import { invoices } from './billing';
import { createdAt, id, isOneOf, poisha, timestamptz, updatedAt } from './columns';
import { paymentIntents } from './payments';
import { stores } from './stores';

// The server's price for one purchase. The payment copies these numbers, never the request.
export const aiCreditQuotes = pgTable(
  'ai_credit_quotes',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    // A code from the pricing config; null for a custom amount.
    packCode: text('pack_code'),
    credits: integer('credits').notNull(),
    subtotalPoisha: poisha('subtotal_poisha').notNull(),
    vatRateBasisPoints: integer('vat_rate_basis_points').notNull(),
    vatPoisha: poisha('vat_poisha').notNull(),
    totalPoisha: poisha('total_poisha').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (table): PgTableExtraConfigValue[] => [
    uniqueIndex('ai_credit_quotes_store_id_id_key').on(table.storeId, table.id),
    check(
      'ai_credit_quotes_amounts',
      sql`${table.credits} > 0 and ${table.subtotalPoisha} > 0 and ${table.vatPoisha} >= 0 and ${table.totalPoisha} = ${table.subtotalPoisha} + ${table.vatPoisha}`,
    ),
  ],
);

// One purchase per quote. The unique payment intent is what lets settlement apply only once.
export const aiCreditPurchases = pgTable(
  'ai_credit_purchases',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    quoteId: uuid('quote_id').notNull(),
    paymentIntentId: uuid('payment_intent_id')
      .notNull()
      .references(() => paymentIntents.id),
    gateway: text('gateway', { enum: paymentGateways }).notNull(),
    credits: integer('credits').notNull(),
    totalPoisha: poisha('total_poisha').notNull(),
    redirectUrl: text('redirect_url'),
    invoiceId: uuid('invoice_id'),
    grantedAt: timestamptz('granted_at'),
    // Set when staff take the credits back; the credit note is added once the refund goes through.
    refundedAt: timestamptz('refunded_at'),
    creditNoteId: uuid('credit_note_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table): PgTableExtraConfigValue[] => [
    uniqueIndex('ai_credit_purchases_store_id_id_key').on(table.storeId, table.id),
    uniqueIndex('ai_credit_purchases_payment_intent_id_key').on(table.paymentIntentId),
    uniqueIndex('ai_credit_purchases_quote_id_key').on(table.quoteId),
    index('ai_credit_purchases_store_id_created_at_idx').on(table.storeId, table.createdAt),
    index('ai_credit_purchases_invoice_id_idx').on(table.invoiceId),
    index('ai_credit_purchases_credit_note_id_idx').on(table.creditNoteId),
    foreignKey({
      name: 'ai_credit_purchases_credit_note_id_store_fk',
      columns: [table.storeId, table.creditNoteId],
      foreignColumns: [invoices.storeId, invoices.id] as [AnyPgColumn, AnyPgColumn],
    }),
    foreignKey({
      name: 'ai_credit_purchases_quote_id_store_fk',
      columns: [table.storeId, table.quoteId],
      foreignColumns: [aiCreditQuotes.storeId, aiCreditQuotes.id] as [AnyPgColumn, AnyPgColumn],
    }),
    foreignKey({
      name: 'ai_credit_purchases_invoice_id_store_fk',
      columns: [table.storeId, table.invoiceId],
      foreignColumns: [invoices.storeId, invoices.id] as [AnyPgColumn, AnyPgColumn],
    }),
    check('ai_credit_purchases_gateway', isOneOf(table.gateway, paymentGateways)),
    check('ai_credit_purchases_amounts', sql`${table.credits} > 0 and ${table.totalPoisha} > 0`),
  ],
);

// Append-only, like wallet_ledger: under an advisory lock on the store, a writer reads the latest
// revision and adds the next. The balance check makes overspending impossible in the database.
export const aiCreditLedger = pgTable(
  'ai_credit_ledger',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    revision: integer('revision').notNull(),
    kind: text('kind', { enum: aiCreditLedgerKinds }).notNull(),
    quantityDelta: bigint('quantity_delta', { mode: 'number' }).notNull(),
    balanceAfter: bigint('balance_after', { mode: 'number' }).notNull(),
    purchaseId: uuid('purchase_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: createdAt(),
  },
  (table): PgTableExtraConfigValue[] => [
    uniqueIndex('ai_credit_ledger_store_id_idempotency_key_key').on(
      table.storeId,
      table.idempotencyKey,
    ),
    uniqueIndex('ai_credit_ledger_store_id_revision_key').on(table.storeId, table.revision),
    index('ai_credit_ledger_purchase_id_idx').on(table.purchaseId),
    foreignKey({
      name: 'ai_credit_ledger_purchase_id_store_fk',
      columns: [table.storeId, table.purchaseId],
      foreignColumns: [aiCreditPurchases.storeId, aiCreditPurchases.id] as [
        AnyPgColumn,
        AnyPgColumn,
      ],
    }),
    check('ai_credit_ledger_kind', isOneOf(table.kind, aiCreditLedgerKinds)),
    check('ai_credit_ledger_quantity', sql`${table.quantityDelta} <> 0`),
    check('ai_credit_ledger_balance', sql`${table.balanceAfter} >= 0`),
    check('ai_credit_ledger_revision', sql`${table.revision} > 0`),
  ],
);
