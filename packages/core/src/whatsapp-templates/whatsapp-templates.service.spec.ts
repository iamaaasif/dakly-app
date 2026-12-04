import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  MetaRequestError,
  type WhatsAppTemplateDriver,
} from '@dakly/providers/channel/channel-driver';
import {
  fakeWhatsAppAccountId,
  FakeMetaChannelDriver,
} from '@dakly/providers/channel/meta/fake-meta-channel-driver';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import type { MalwareScanVerdict } from '@dakly/providers/malware-scan/malware-scan-driver';

import type { AuditService } from '../audit/audit.service';
import type { WhatsAppAccountService } from '../channels/whatsapp-account.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { UploadSafetyService } from '../platform/file-storage/upload-safety.service';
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

function build({ connected = true, verdict = 'clean' as MalwareScanVerdict } = {}) {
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
    channelConnectionId: 'connection-1',
    metaTemplateId: row.metaTemplateId,
    createdAt: now,
    updatedAt: now,
  });
  const repository = {
    list: async () => [...rows.values()].map(toRow),
    find: async (_storeId: string, id: string) => {
      const row = rows.get(id);
      return row && toRow(row);
    },
    save: async (_storeId: string, _connectionId: string, template: TemplateToSave) => {
      const row = { ...template, id: `template-${rows.size + 1}` };
      rows.set(row.id, row);
      return toRow(row);
    },
    replaceFromMeta: async (_storeId: string, _connectionId: string, list: TemplateToSave[]) => {
      rows.clear();
      for (const template of list) rows.set(template.name, { ...template, id: template.name });
    },
    updateAfterEdit: async (
      _storeId: string,
      id: string,
      values: Pick<TemplateToSave, 'category' | 'components'>,
    ) => {
      const row = rows.get(id);
      if (!row) return undefined;
      const updated = { ...row, ...values, status: 'pending' as const, rejectionReason: null };
      rows.set(id, updated);
      return toRow(updated);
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
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const storage = {
    createUploadUrl: (key: string) => `https://files.example.test/${key}`,
    getObjectMetadata: async (key: string) => {
      const object = objects.get(key);
      return object && { contentType: object.contentType, sizeBytes: object.bytes.byteLength };
    },
    readBytes: async (key: string) => {
      const object = objects.get(key);
      return object
        ? { kind: 'found' as const, bytes: object.bytes }
        : { kind: 'missing' as const };
    },
    deleteObject: async (key: string) => void objects.delete(key),
  } as unknown as FileStorageDriver;
  const service = new WhatsAppTemplatesService(
    repository,
    connections,
    { run: (_storeId: string, work: () => unknown) => work() } as unknown as StoreTransaction,
    { record: async () => undefined } as unknown as AuditService,
    { now: () => now } as Clock,
    storage,
    new UploadSafetyService({ scan: async () => verdict }),
  );
  return { service, driver, rows, objects };
}

describe('WhatsAppTemplatesService', () => {
  describe('header image', () => {
    const fileId = '5f0b7a52-3a3b-4a6e-9d8b-2f2f2f2f2f2f';
    let photo: Buffer;
    const tail = Buffer.from('trailing non-image content');
    const headerImage = (bytes: Uint8Array = photo) =>
      ({ fileId, contentType: 'image/jpeg', sizeBytes: bytes.byteLength }) as const;

    beforeAll(async () => {
      photo = await sharp({ create: { width: 3, height: 2, channels: 3, background: 'red' } })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer();
    });
    const key = `stores/store-1/whatsapp_template_headers/${fileId}`;

    it("asks the browser to upload into the shop's own folder", () => {
      const { service } = build();
      const issued = service.requestHeaderImageUpload('store-1', {
        contentType: 'image/png',
        sizeBytes: 10,
      });
      expect(issued.uploadUrl).toContain(
        `stores/store-1/whatsapp_template_headers/${issued.fileId}`,
      );
    });

    it('submits the uploaded picture as an image header and removes the stored copy', async () => {
      const { service, objects, driver } = build();
      const bytes = Buffer.concat([photo, tail]);
      objects.set(key, { bytes, contentType: 'image/jpeg' });
      const uploadExample = driver.uploadTemplateExample.bind(driver);
      const metaDriver: WhatsAppTemplateDriver = driver;
      const examples: Uint8Array[] = [];
      metaDriver.uploadTemplateExample = (token, image) => {
        examples.push(image.bytes);
        return uploadExample(token);
      };
      const template = await service.submit('store-1', actor, {
        ...eidOffer,
        headerImage: headerImage(bytes),
      });
      expect(examples).toHaveLength(1);
      const [sent] = examples;
      if (!sent) throw new Error('No template photo reached Meta');
      expect(Buffer.from(sent).includes(tail)).toBe(false);
      const metadata = await sharp(sent).metadata();
      expect(metadata).toMatchObject({ width: 2, height: 3 });
      expect(metadata.exif).toBeUndefined();
      expect(template).toMatchObject({
        hasMediaHeader: true,
        headerFormat: 'image',
        status: 'pending',
      });
      expect(await driver.listTemplates(business, fakeWhatsAppAccountId)).toMatchObject([
        { name: 'eid_offer', hasMediaHeader: true, headerFormat: 'image' },
      ]);
      expect(objects.has(key)).toBe(false);
    });

    it('refuses a picture that is missing or differs from what the browser described', async () => {
      const { service, objects } = build();
      await expect(
        service.submit('store-1', actor, { ...eidOffer, headerImage: headerImage() }),
      ).rejects.toMatchObject({ code: 'WHATSAPP_TEMPLATE_HEADER_IMAGE_INVALID' });
      objects.set(key, { bytes: new Uint8Array([1, 2]), contentType: 'image/jpeg' });
      await expect(
        service.submit('store-1', actor, { ...eidOffer, headerImage: headerImage() }),
      ).rejects.toMatchObject({ code: 'WHATSAPP_TEMPLATE_HEADER_IMAGE_INVALID' });
    });

    it.each(['clean', 'infected', 'unavailable'] as const)(
      'with %s verdict, does not submit an unsafe or unchecked header',
      async (verdict) => {
        const { service, objects, driver } = build({ verdict });
        const bytes = verdict === 'clean' ? Buffer.from('not a JPEG') : photo;
        objects.set(key, { bytes, contentType: 'image/jpeg' });
        await expect(
          service.submit('store-1', actor, { ...eidOffer, headerImage: headerImage(bytes) }),
        ).rejects.toMatchObject({
          code:
            verdict === 'unavailable'
              ? 'WHATSAPP_TEMPLATES_UNAVAILABLE'
              : 'WHATSAPP_TEMPLATE_HEADER_IMAGE_INVALID',
        });
        expect(await driver.listTemplates(business, fakeWhatsAppAccountId)).toEqual([]);
        expect(objects.has(key)).toBe(false);
      },
    );

    it('removes the stored picture when Meta refuses the template', async () => {
      const { service, objects, driver } = build();
      objects.set(key, { bytes: photo, contentType: 'image/jpeg' });
      driver.submitTemplate = async () => {
        throw new MetaRequestError('rejected', { code: 100, subcode: 2388024 });
      };
      await expect(
        service.submit('store-1', actor, { ...eidOffer, headerImage: headerImage() }),
      ).rejects.toMatchObject({ code: 'WHATSAPP_TEMPLATE_NAME_TAKEN' });
      expect(objects.has(key)).toBe(false);
    });

    it("does not read another shop's upload", async () => {
      const { service, objects } = build();
      objects.set(`stores/store-2/whatsapp_template_headers/${fileId}`, {
        bytes: new Uint8Array([1, 2, 3]),
        contentType: 'image/jpeg',
      });
      await expect(
        service.submit('store-1', actor, { ...eidOffer, headerImage: headerImage() }),
      ).rejects.toMatchObject({ code: 'WHATSAPP_TEMPLATE_HEADER_IMAGE_INVALID' });
    });
  });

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

  it('explains a rejection in plain words and lets the shop fix it', async () => {
    const { service } = build();
    const submitted = await service.submit('store-1', actor, { ...eidOffer, name: 'reject_eid' });
    const [rejected] = (await service.sync('store-1')).items;
    expect(rejected).toMatchObject({ status: 'rejected' });
    expect(rejected?.rejectionReason).toContain('Meta could not read the message layout');
    const fixed = await service.fix('store-1', actor, rejected?.id ?? submitted.id, {
      category: 'marketing',
      body: 'ঈদ মোবারক {{1}}! আজকের অফার দেখুন।',
      bodyExamples: ['রিনা'],
      footer: null,
      buttons: [],
    });
    expect(fixed).toMatchObject({ status: 'pending', rejectionReason: null });
  });

  it('refuses to fix a template that is still in review', async () => {
    const { service } = build();
    const { id } = await service.submit('store-1', actor, eidOffer);
    await expect(service.fix('store-1', actor, id, eidOffer)).rejects.toMatchObject({
      code: 'WHATSAPP_TEMPLATE_NOT_EDITABLE',
    });
  });

  it('refuses to fix a template that does not exist', async () => {
    const { service } = build();
    await expect(service.fix('store-1', actor, 'missing', eidOffer)).rejects.toMatchObject({
      code: 'WHATSAPP_TEMPLATE_NOT_FOUND',
    });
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

  describe('restartTemplate', () => {
    async function approve(
      service: WhatsAppTemplatesService,
      rows: Map<string, Row>,
      name: string,
      input: object,
    ) {
      const saved = await service.submit('store-1', actor, {
        ...eidOffer,
        category: 'utility',
        name,
        ...input,
      } as typeof eidOffer);
      rows.set(saved.id, { ...rows.get(saved.id)!, status: 'approved' });
      return saved.id;
    }

    it('picks an approved utility template with no variables, never one the AI would have to fill', async () => {
      const { service, rows } = build();
      await approve(service, rows, 'with_name', {});
      const fixed = await approve(service, rows, 'reply_ready', {
        body: 'আপনার মেসেজের উত্তর দিতে আমরা প্রস্তুত।',
        bodyExamples: [],
      });
      await expect(service.restartTemplate('store-1', 'connection-1')).resolves.toMatchObject({
        templateId: fixed,
        parameters: [],
        text: 'আপনার মেসেজের উত্তর দিতে আমরা প্রস্তুত।',
      });
    });

    it('skips a fixed template whose media header the send cannot fill', async () => {
      const { service, rows } = build();
      const id = await approve(service, rows, 'with_photo', {
        body: 'উত্তর দিতে প্রস্তুত।',
        bodyExamples: [],
      });
      rows.set(id, {
        ...rows.get(id)!,
        components: { ...rows.get(id)!.components, hasMediaHeader: true },
      });
      await expect(service.restartTemplate('store-1', 'connection-1')).resolves.toBeUndefined();
    });

    it('finds nothing when the shop has none, or only one for another number', async () => {
      const { service, rows } = build();
      await approve(service, rows, 'with_name', {});
      await expect(service.restartTemplate('store-1', 'connection-1')).resolves.toBeUndefined();
      await approve(service, rows, 'reply_ready', { body: 'উত্তর দিতে প্রস্তুত।', bodyExamples: [] });
      await expect(service.restartTemplate('store-1', 'connection-2')).resolves.toBeUndefined();
    });
  });

  describe('forReopen', () => {
    const utility = {
      ...eidOffer,
      name: 'order_update',
      category: 'utility',
      body: 'আসসালামু আলাইকুম {{1}}, আপনার অর্ডার নিয়ে আমরা উত্তর দিয়েছি।',
    } as const;
    const reopen = (templateId: string, parameters: string[], connectionId = 'connection-1') => ({
      templateId,
      connectionId,
      parameters,
    });

    async function approved(category: 'utility' | 'marketing' = 'utility') {
      const { service, rows } = build();
      const saved = await service.submit('store-1', actor, { ...utility, category });
      rows.set(saved.id, { ...rows.get(saved.id)!, status: 'approved' });
      return { service, rows, id: saved.id };
    }

    it('returns the words Meta will show, with the variables filled in', async () => {
      const { service, id } = await approved();
      await expect(service.forReopen('store-1', reopen(id, ['রিনা']))).resolves.toMatchObject({
        name: 'order_update',
        language: 'bn',
        parameters: ['রিনা'],
        text: 'আসসালামু আলাইকুম রিনা, আপনার অর্ডার নিয়ে আমরা উত্তর দিয়েছি।',
      });
    });

    it('refuses a template that is in review, a marketing template, or one with a variable missing', async () => {
      const pending = build();
      const waiting = await pending.service.submit('store-1', actor, utility);
      await expect(
        pending.service.forReopen('store-1', reopen(waiting.id, ['রিনা'])),
      ).rejects.toMatchObject({ code: 'WHATSAPP_TEMPLATE_NOT_SENDABLE' });
      const marketing = await approved('marketing');
      await expect(
        marketing.service.forReopen('store-1', reopen(marketing.id, ['রিনা'])),
      ).rejects.toMatchObject({ code: 'WHATSAPP_TEMPLATE_NOT_SENDABLE' });
      const { service, id } = await approved();
      await expect(service.forReopen('store-1', reopen(id, []))).rejects.toMatchObject({
        code: 'WHATSAPP_TEMPLATE_VARIABLES_INVALID',
      });
    });

    it.each([
      ['a media header', { hasMediaHeader: true }],
      ['a variable in the header', { headerText: 'Hi {{1}}' }],
    ])('refuses a template with %s, which the send cannot fill', async (_name, components) => {
      const { service, rows, id } = await approved();
      rows.set(id, {
        ...rows.get(id)!,
        components: { ...rows.get(id)!.components, ...components },
      });
      await expect(service.forReopen('store-1', reopen(id, ['রিনা']))).rejects.toMatchObject({
        code: 'WHATSAPP_TEMPLATE_NOT_SENDABLE',
      });
      await expect(service.listSendable('store-1')).resolves.toEqual({ items: [] });
    });

    it('lists only approved marketing templates the send can fill for a campaign', async () => {
      const { service, rows, id } = await approved('marketing');
      const second = await service.submit('store-1', actor, { ...utility, name: 'order_two' });
      rows.set(second.id, { ...rows.get(second.id)!, status: 'approved' });
      await expect(service.listForCampaigns('store-1')).resolves.toMatchObject({
        items: [{ id }],
      });
      rows.set(id, { ...rows.get(id)!, qualityRating: 'red' });
      await expect(service.listForCampaigns('store-1')).resolves.toEqual({ items: [] });
    });

    it('refuses a template of another WhatsApp number', async () => {
      const { service, id } = await approved();
      await expect(
        service.forReopen('store-1', reopen(id, ['রিনা'], 'connection-2')),
      ).rejects.toMatchObject({ code: 'WHATSAPP_TEMPLATE_NOT_FOUND' });
    });
  });
});
