import { describe, expect, it } from 'vitest';

import {
  MetaRequestError,
  type WhatsAppTemplateDriver,
} from '@dakly/providers/channel/channel-driver';
import {
  fakeWhatsAppAccountId,
  FakeMetaChannelDriver,
} from '@dakly/providers/channel/meta/fake-meta-channel-driver';

import type { AuditService } from '../audit/audit.service';
import type { WhatsAppAccountService } from '../channels/whatsapp-account.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import type { TemplateToSave, WhatsAppTemplatesRepository } from './whatsapp-templates.repository';
import { WhatsAppTemplatesService } from './whatsapp-templates.service';

const actor = { kind: 'user', userId: 'user-1' } as const;
const now = new Date('2026-11-30T00:00:00Z');
const business = 'fake-whatsapp-business-credential';

const eidOffer = {
  name: 'eid_offer',
  language: 'bn',
  category: 'marketing',
  body: 'ঈদ মোবারক {{1}}! Eid offer আজ শেষ।',
  bodyExamples: ['রিনা'],
  footer: null,
  buttons: [],
} as const;

type Row = TemplateToSave & { id: string };

function build({ connected = true } = {}) {
  const driver = new FakeMetaChannelDriver('https://shop.example.test/meta');
  const rows = new Map<string, Row>();
  const toRow = (row: Row) => ({
    id: row.id,
    name: row.name,
    language: row.language,
    category: row.category,
    status: row.status,
    rejectionReason: row.rejectionReason,
    qualityRating: row.qualityRating,
    components: row.components,
    metaTemplateId: row.metaTemplateId,
    createdAt: now,
    updatedAt: now,
  });
  const repository = {
    list: async () => [...rows.values()].map(toRow),
    save: async (_storeId: string, _connectionId: string, template: TemplateToSave) => {
      const row = { ...template, id: `template-${rows.size + 1}` };
      rows.set(row.id, row);
      return toRow(row);
    },
    replaceFromMeta: async (_storeId: string, _connectionId: string, list: TemplateToSave[]) => {
      rows.clear();
      for (const template of list) rows.set(template.name, { ...template, id: template.name });
    },
  } as unknown as WhatsAppTemplatesRepository;
  const connections = {
    call: async (
      _storeId: string,
      _metric: string,
      call: (driver: WhatsAppTemplateDriver, token: string, wabaId: string) => Promise<unknown>,
    ) => {
      if (!connected) throw new AppError('CHANNEL_NOT_CONNECTED', { status: 409, message: '' });
      return {
        connectionId: 'connection-1',
        result: await call(driver, business, fakeWhatsAppAccountId),
      };
    },
  } as unknown as WhatsAppAccountService;
  const service = new WhatsAppTemplatesService(
    repository,
    connections,
    { run: (_storeId: string, work: () => unknown) => work() } as unknown as StoreTransaction,
    { record: async () => undefined } as unknown as AuditService,
    { now: () => now } as Clock,
  );
  return { service, driver, rows };
}

describe('WhatsAppTemplatesService', () => {
  it('submits a template to Meta and shows it as in review', async () => {
    const { service } = build();
    const template = await service.submit('store-1', actor, eidOffer);
    expect(template).toMatchObject({
      name: 'eid_offer',
      status: 'pending',
      rejectionReason: null,
      body: eidOffer.body,
    });
    expect((await service.list('store-1')).items).toHaveLength(1);
  });

  it('shows Meta approval after a sync', async () => {
    const { service } = build();
    await service.submit('store-1', actor, eidOffer);
    const { items } = await service.sync('store-1');
    expect(items).toEqual([expect.objectContaining({ name: 'eid_offer', status: 'approved' })]);
  });

  it('explains a rejection in plain words', async () => {
    const { service } = build();
    await service.submit('store-1', actor, { ...eidOffer, name: 'reject_eid' });
    const [rejected] = (await service.sync('store-1')).items;
    expect(rejected).toMatchObject({ status: 'rejected' });
    expect(rejected?.rejectionReason).toContain('Meta could not read the message layout');
  });

  it('reports a name Meta already has', async () => {
    const { service, driver } = build();
    // Raised here so the test shares the service's own error class.
    driver.submitTemplate = async () => {
      throw new MetaRequestError('rejected', { code: 100, subcode: 2388024 });
    };
    await expect(service.submit('store-1', actor, eidOffer)).rejects.toMatchObject({
      code: 'WHATSAPP_TEMPLATE_NAME_TAKEN',
    });
  });

  it('maps a Meta outage and a Meta refusal to different errors', async () => {
    const { service, driver } = build();
    driver.listTemplates = async () => {
      throw new MetaRequestError('unavailable');
    };
    await expect(service.sync('store-1')).rejects.toMatchObject({
      code: 'WHATSAPP_TEMPLATES_UNAVAILABLE',
    });
    driver.submitTemplate = async () => {
      throw new MetaRequestError('rejected', { code: 100 });
    };
    await expect(service.submit('store-1', actor, eidOffer)).rejects.toMatchObject({
      code: 'WHATSAPP_TEMPLATE_REFUSED',
    });
  });

  it('does nothing without a connected WhatsApp number', async () => {
    const { service } = build({ connected: false });
    await expect(service.sync('store-1')).rejects.toMatchObject({ code: 'CHANNEL_NOT_CONNECTED' });
  });
});
