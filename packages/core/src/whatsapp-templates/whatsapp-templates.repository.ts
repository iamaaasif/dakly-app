import { Inject, Injectable } from '@nestjs/common';
import { and, eq, exists, isNotNull, ne, not, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { templateStatuses } from '@dakly/contracts/campaigns';
import { whatsappTemplateButtonSchema } from '@dakly/contracts/whatsapp-templates';
import type { Database } from '@dakly/db/client';
import { campaigns, whatsappTemplates } from '@dakly/db/schema/campaigns';

import { DATABASE } from '../platform/database/database.tokens';
import type { Transaction } from '../platform/database/scoped-transactions';
import { TenantDatabase } from '../platform/database/tenant-database';

// What Dakly keeps of Meta's components. The column is jsonb, so reads parse it again.
export const templateComponentsSchema = z.object({
  headerText: z.string().nullable(),
  hasMediaHeader: z.boolean(),
  headerFormat: z.enum(['image', 'video', 'document']).nullable().catch(null),
  body: z.string(),
  bodyExamples: z.array(z.string()),
  footer: z.string().nullable(),
  buttons: z.array(whatsappTemplateButtonSchema),
});
export type TemplateComponents = z.infer<typeof templateComponentsSchema>;

type TemplateStatus = (typeof templateStatuses)[number];
type Rating = TemplateToSave['qualityRating'];

export type TemplateToSave = {
  metaTemplateId: string;
  name: string;
  language: string;
  category: 'marketing' | 'utility' | 'authentication';
  status: (typeof templateStatuses)[number];
  rejectionReason: string | null;
  qualityRating: 'green' | 'yellow' | 'red' | 'unknown';
  components: TemplateComponents;
};

const fields = {
  id: whatsappTemplates.id,
  channelConnectionId: whatsappTemplates.channelConnectionId,
  name: whatsappTemplates.name,
  language: whatsappTemplates.language,
  category: whatsappTemplates.category,
  status: whatsappTemplates.status,
  rejectionReason: whatsappTemplates.rejectionReason,
  qualityRating: whatsappTemplates.qualityRating,
  components: whatsappTemplates.components,
  metaTemplateId: whatsappTemplates.metaTemplateId,
  createdAt: whatsappTemplates.createdAt,
  updatedAt: whatsappTemplates.updatedAt,
};

@Injectable()
export class WhatsAppTemplatesRepository {
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(DATABASE) private readonly globalDatabase: Database,
  ) {}

  async storeForAccount(accountId: string) {
    const result = await this.globalDatabase.execute<{ storeId: string | null }>(
      sql`select store_id_for_whatsapp_account(${accountId}) as "storeId"`,
    );
    return result.rows[0]?.storeId ?? undefined;
  }

  // One page of stores that have a connected number, for the scheduled sync.
  async storesWithWhatsApp(after: string | null) {
    const result = await this.globalDatabase.execute<{ storeId: string }>(sql`
      select store_id as "storeId" from whatsapp_template_stores(${after}::uuid) order by store_id
    `);
    return result.rows.map(({ storeId }) => storeId);
  }

  async updateFromMeta(
    storeId: string,
    metaTemplateId: string,
    values: { status?: TemplateStatus; rejectionReason?: string | null; qualityRating?: Rating },
    now: Date,
  ) {
    const updated = await this.database.forStore(storeId, (tx) =>
      tx
        .update(whatsappTemplates)
        .set({ ...values, updatedAt: now })
        .where(
          and(
            eq(whatsappTemplates.storeId, storeId),
            eq(whatsappTemplates.metaTemplateId, metaTemplateId),
          ),
        )
        .returning({ id: whatsappTemplates.id }),
    );
    return updated.length > 0;
  }

  list(storeId: string, status?: (typeof templateStatuses)[number]) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(fields)
        .from(whatsappTemplates)
        .where(
          and(
            eq(whatsappTemplates.storeId, storeId),
            status ? eq(whatsappTemplates.status, status) : undefined,
          ),
        )
        .orderBy(whatsappTemplates.name, whatsappTemplates.language),
    );
  }

  async find(storeId: string, id: string) {
    const [template] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(fields)
        .from(whatsappTemplates)
        .where(and(eq(whatsappTemplates.storeId, storeId), eq(whatsappTemplates.id, id))),
    );
    return template;
  }

  // Meta holds the truth, so a sync overwrites what the shop sees. A template Meta no longer
  // lists is removed, or disabled when a campaign still points at it.
  async replaceFromMeta(
    storeId: string,
    channelConnectionId: string,
    templates: TemplateToSave[],
    now: Date,
  ) {
    await this.database.forStore(storeId, async (tx) => {
      for (const template of templates)
        await this.upsert(tx, { storeId, channelConnectionId, template, now });
      await this.retireMissing(tx, {
        storeId,
        channelConnectionId,
        kept: templates.map(({ metaTemplateId }) => metaTemplateId),
        now,
      });
    });
  }

  save(storeId: string, channelConnectionId: string, template: TemplateToSave, now: Date) {
    return this.database.forStore(storeId, async (tx) => {
      const id = await this.upsert(tx, { storeId, channelConnectionId, template, now });
      const [saved] = await tx
        .select(fields)
        .from(whatsappTemplates)
        .where(and(eq(whatsappTemplates.storeId, storeId), eq(whatsappTemplates.id, id)));
      if (!saved) throw new Error('Saved template not found');
      return saved;
    });
  }

  async updateAfterEdit(
    storeId: string,
    id: string,
    values: Pick<TemplateToSave, 'category' | 'components'>,
    now: Date,
  ) {
    const [template] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(whatsappTemplates)
        .set({ ...values, status: 'pending', rejectionReason: null, updatedAt: now })
        .where(and(eq(whatsappTemplates.storeId, storeId), eq(whatsappTemplates.id, id)))
        .returning(fields),
    );
    return template;
  }

  private async retireMissing(
    tx: Transaction,
    {
      storeId,
      channelConnectionId,
      kept,
      now,
    }: { storeId: string; channelConnectionId: string; kept: string[]; now: Date },
  ) {
    const missing = and(
      eq(whatsappTemplates.storeId, storeId),
      eq(whatsappTemplates.channelConnectionId, channelConnectionId),
      eq(whatsappTemplates.isReadyMade, false),
      isNotNull(whatsappTemplates.metaTemplateId),
      kept.length > 0 ? notInArray(whatsappTemplates.metaTemplateId, kept) : undefined,
    );
    const used = exists(
      tx
        .select({ one: sql`1` })
        .from(campaigns)
        .where(eq(campaigns.whatsappTemplateId, whatsappTemplates.id)),
    );
    await tx.delete(whatsappTemplates).where(and(missing, not(used)));
    await tx
      .update(whatsappTemplates)
      .set({ status: 'disabled', updatedAt: now })
      .where(and(missing, ne(whatsappTemplates.status, 'disabled')));
  }

  private async upsert(
    tx: Transaction,
    {
      storeId,
      channelConnectionId,
      template,
      now,
    }: {
      storeId: string;
      channelConnectionId: string;
      template: TemplateToSave;
      now: Date;
    },
  ) {
    const values = {
      metaTemplateId: template.metaTemplateId,
      category: template.category,
      status: template.status,
      rejectionReason: template.rejectionReason,
      qualityRating: template.qualityRating,
      components: template.components,
      updatedAt: now,
    };
    const [saved] = await tx
      .insert(whatsappTemplates)
      .values({
        ...values,
        storeId,
        channelConnectionId,
        name: template.name,
        language: template.language,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: [
          whatsappTemplates.channelConnectionId,
          whatsappTemplates.name,
          whatsappTemplates.language,
        ],
        set: values,
      })
      .returning({ id: whatsappTemplates.id });
    if (!saved) throw new Error('Template upsert returned no row');
    return saved.id;
  }
}
