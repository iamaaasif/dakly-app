import { Inject, Injectable, Logger } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import type { templateStatuses } from '@dakly/contracts/campaigns';
import {
  bodyOnlyTemplate,
  campaignSendableTemplate,
  bodyVariableCount,
  renderTemplateBody,
  type FixWhatsAppTemplateInput,
  type SubmitWhatsAppTemplateInput,
  type TemplateHeaderImageUploadInput,
  type TemplateHeaderImageUploadResponse,
  type WhatsAppTemplate,
} from '@dakly/contracts/whatsapp-templates';
import {
  MetaRequestError,
  type WhatsAppTemplateDriver,
  type WhatsAppTemplateEvent,
} from '@dakly/providers/channel/channel-driver';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { AuditService } from '../audit/audit.service';
import { WhatsAppAccountService } from '../channels/whatsapp-account.service';
import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { StoreTransaction } from '../platform/database/store-transaction';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { UploadSafetyService } from '../platform/file-storage/upload-safety.service';
import { plainRejectionReason } from './rejection-reasons';
import { whatsappTemplateError } from './whatsapp-templates.errors';
import {
  templateComponentsSchema,
  WhatsAppTemplatesRepository,
  type TemplateComponents,
} from './whatsapp-templates.repository';

type Actor = Extract<AuditEntry['actor'], { kind: 'user' }>;
type TemplateStatus = (typeof templateStatuses)[number];

// Meta lets an approved, paused or rejected template be edited and reviewed again.
const editableStatuses: TemplateStatus[] = ['approved', 'paused', 'rejected'];
// Graph error 100 with this subcode means the name and language are already used.
const duplicateNameSubcode = 2388024;
const maxHeaderImageBytes = 5 * 1024 * 1024;
const headerImageKey = (storeId: string, fileId: string) =>
  `stores/${storeId}/whatsapp_template_headers/${fileId}`;

@Injectable()
export class WhatsAppTemplatesService {
  private readonly logger = new Logger(WhatsAppTemplatesService.name);

  constructor(
    @Inject(WhatsAppTemplatesRepository) private readonly repository: WhatsAppTemplatesRepository,
    @Inject(WhatsAppAccountService) private readonly account: WhatsAppAccountService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
    @Inject(UploadSafetyService) private readonly uploads: UploadSafetyService,
  ) {}

  async list(storeId: string, status?: TemplateStatus) {
    const rows = await this.repository.list(storeId, status);
    return { items: rows.map(toTemplate) };
  }

  // What a campaign needs to judge and send one template.
  async forCampaign(storeId: string, id: string) {
    const row = await this.repository.find(storeId, id);
    if (!row) throw whatsappTemplateError('WHATSAPP_TEMPLATE_NOT_FOUND');
    const template = toTemplate(row);
    // 'invalid' is kept: a body with gaps in its numbers cannot be filled, so a campaign refuses it.
    return {
      ...template,
      connectionId: row.channelConnectionId,
      variableCount: bodyVariableCount(template.body),
    };
  }

  storesWithWhatsApp(after: string | null) {
    return this.repository.storesWithWhatsApp(after);
  }

  storeForAccount(accountId: string) {
    return this.repository.storeForAccount(accountId);
  }

  // A review result or a new rating from Meta's webhook. A template Dakly does not know yet
  // arrives with the next sync.
  async applyMetaEvent(storeId: string, event: WhatsAppTemplateEvent) {
    const values =
      'status' in event
        ? { status: event.status, rejectionReason: event.rejectionReason }
        : { qualityRating: event.qualityRating };
    return this.repository.updateFromMeta(
      storeId,
      event.externalTemplateId,
      values,
      this.clock.now(),
    );
  }

  // Meta decides approval, so the screen reads Meta again instead of waiting for a webhook.
  async sync(storeId: string) {
    const { connectionId, result } = await this.callMeta(
      storeId,
      'whatsapp_templates_list',
      (driver, token, wabaId) => driver.listTemplates(token, wabaId),
    );
    await this.repository.replaceFromMeta(
      storeId,
      connectionId,
      result.map(({ externalId, ...template }) => ({
        metaTemplateId: externalId,
        name: template.name,
        language: template.language,
        category: template.category,
        status: template.status,
        rejectionReason: template.rejectionReason,
        qualityRating: template.qualityRating,
        components: componentsOf(template),
      })),
      this.clock.now(),
    );
    return this.list(storeId);
  }

  // The browser sends the picture to storage; Dakly reads it back when the template is submitted.
  requestHeaderImageUpload(
    storeId: string,
    input: TemplateHeaderImageUploadInput,
  ): TemplateHeaderImageUploadResponse {
    const fileId = newId();
    return {
      fileId,
      uploadUrl: this.storage.createUploadUrl(headerImageKey(storeId, fileId), 300, input),
    };
  }

  async submit(storeId: string, actor: Actor, input: SubmitWhatsAppTemplateInput) {
    try {
      return await this.submitToMeta(storeId, actor, input);
    } finally {
      // The stored copy is only a hand-off; a failed submit needs a fresh upload anyway.
      if (input.headerImage)
        await this.storage
          .deleteObject(headerImageKey(storeId, input.headerImage.fileId))
          .catch(() => this.logger.warn('Template header image could not be removed from storage'));
    }
  }

  private async submitToMeta(storeId: string, actor: Actor, input: SubmitWhatsAppTemplateInput) {
    const { headerImage, ...content } = input;
    const image = headerImage ? await this.readHeaderImage(storeId, headerImage) : null;
    const { connectionId, result } = await this.callMeta(
      storeId,
      'whatsapp_template_submit',
      async (driver, token, wabaId) => {
        const headerHandle = image ? await driver.uploadTemplateExample(token, image) : undefined;
        return driver.submitTemplate(token, wabaId, {
          ...content,
          ...(headerHandle && { headerHandle }),
        });
      },
    );
    const template = await this.transaction.run(storeId, async () => {
      const saved = await this.repository.save(
        storeId,
        connectionId,
        {
          metaTemplateId: result.externalId,
          name: input.name,
          language: input.language,
          category: input.category,
          status: result.status,
          rejectionReason: null,
          qualityRating: 'unknown',
          components: componentsOf({
            headerText: null,
            hasMediaHeader: image !== null,
            headerFormat: image ? 'image' : null,
            ...content,
          }),
        },
        this.clock.now(),
      );
      await this.audit.record(storeId, {
        actor,
        action: 'whatsapp_template.submitted',
        entityType: 'whatsapp_template',
        entityId: saved.id,
        after: { state: 'pending' },
      });
      return saved;
    });
    return toTemplate(template);
  }

  // What a chat agent may pick to restart a chat; they need no access to the template screen.
  async listSendable(storeId: string) {
    const { items } = await this.list(storeId, 'approved');
    return {
      items: items.filter(
        (template) => template.category === 'utility' && bodyOnlyTemplate(template),
      ),
    };
  }

  // The AI fills no variables, so it restarts a chat only with an approved utility template that
  // has none: fixed words the shop wrote and Meta approved. The newest one wins.
  async restartTemplate(storeId: string, connectionId: string) {
    const rows = await this.repository.list(storeId, 'approved');
    const fixed = rows
      .filter(
        (row) =>
          row.channelConnectionId === connectionId &&
          row.category === 'utility' &&
          bodyVariableCount(templateComponentsSchema.parse(row.components).body) === 0 &&
          bodyOnlyTemplate(templateComponentsSchema.parse(row.components)),
      )
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
    return fixed && this.forReopen(storeId, { templateId: fixed.id, connectionId, parameters: [] });
  }

  // What a campaign editor may pick; they need no access to the template screen.
  async listForCampaigns(storeId: string) {
    const { items } = await this.list(storeId, 'approved');
    return {
      items: items.filter(
        (template) =>
          template.category === 'marketing' &&
          template.qualityRating !== 'red' &&
          campaignSendableTemplate(template),
      ),
    };
  }

  // A template that restarts a chat must be approved and utility: marketing templates need consent
  // and a campaign. The words Meta will show are returned so the chat keeps the same text.
  async forReopen(
    storeId: string,
    input: { templateId: string; connectionId: string; parameters: string[] },
  ) {
    const template = await this.repository.find(storeId, input.templateId);
    if (!template || template.channelConnectionId !== input.connectionId)
      throw whatsappTemplateError('WHATSAPP_TEMPLATE_NOT_FOUND');
    if (template.status !== 'approved' || template.category !== 'utility')
      throw whatsappTemplateError('WHATSAPP_TEMPLATE_NOT_SENDABLE');
    const components = templateComponentsSchema.parse(template.components);
    if (!bodyOnlyTemplate(components))
      throw whatsappTemplateError('WHATSAPP_TEMPLATE_NOT_SENDABLE');
    const { body } = components;
    const count = bodyVariableCount(body);
    if (count === 'invalid' || count !== input.parameters.length)
      throw whatsappTemplateError('WHATSAPP_TEMPLATE_VARIABLES_INVALID');
    return {
      templateId: template.id,
      name: template.name,
      language: template.language,
      parameters: input.parameters,
      text: renderTemplateBody(body, input.parameters),
    };
  }

  async fix(storeId: string, actor: Actor, id: string, input: FixWhatsAppTemplateInput) {
    const current = await this.repository.find(storeId, id);
    if (!current) throw whatsappTemplateError('WHATSAPP_TEMPLATE_NOT_FOUND');
    const components = templateComponentsSchema.parse(current.components);
    // Sending the edit without the header would remove it.
    if (
      !current.metaTemplateId ||
      !editableStatuses.includes(current.status) ||
      components.headerText ||
      components.hasMediaHeader
    )
      throw whatsappTemplateError('WHATSAPP_TEMPLATE_NOT_EDITABLE');
    const { metaTemplateId } = current;
    await this.callMeta(storeId, 'whatsapp_template_edit', (driver, token) =>
      driver.editTemplate(token, metaTemplateId, input),
    );
    const template = await this.transaction.run(storeId, async () => {
      const updated = await this.repository.updateAfterEdit(
        storeId,
        id,
        { category: input.category, components: componentsOf({ ...components, ...input }) },
        this.clock.now(),
      );
      if (!updated) throw whatsappTemplateError('WHATSAPP_TEMPLATE_NOT_FOUND');
      await this.audit.record(storeId, {
        actor,
        action: 'whatsapp_template.edited',
        entityType: 'whatsapp_template',
        entityId: id,
        after: { state: 'pending', changedFields: Object.keys(input) },
      });
      return updated;
    });
    return toTemplate(template);
  }

  // The stored object must be the one the browser described, so a wrong size or type is refused
  // before anything goes to Meta.
  private async readHeaderImage(
    storeId: string,
    { fileId, contentType, sizeBytes }: NonNullable<SubmitWhatsAppTemplateInput['headerImage']>,
  ) {
    const key = headerImageKey(storeId, fileId);
    const metadata = await this.storage.getObjectMetadata(key);
    if (
      sizeBytes <= 0 ||
      sizeBytes > maxHeaderImageBytes ||
      metadata?.contentType !== contentType ||
      metadata.sizeBytes !== sizeBytes
    )
      throw whatsappTemplateError('WHATSAPP_TEMPLATE_HEADER_IMAGE_INVALID');
    const file = await this.storage.readBytes(key, sizeBytes);
    if (file.kind !== 'found' || file.bytes.byteLength !== sizeBytes)
      throw whatsappTemplateError('WHATSAPP_TEMPLATE_HEADER_IMAGE_INVALID');
    const screened = await this.uploads.screenImage(file.bytes, contentType, maxHeaderImageBytes);
    if (screened.kind === 'unavailable')
      throw whatsappTemplateError('WHATSAPP_TEMPLATES_UNAVAILABLE');
    if (screened.kind !== 'image')
      throw whatsappTemplateError('WHATSAPP_TEMPLATE_HEADER_IMAGE_INVALID');
    return { bytes: screened.bytes, contentType };
  }

  private async callMeta<Result>(
    storeId: string,
    metric: string,
    call: (driver: WhatsAppTemplateDriver, token: string, wabaId: string) => Promise<Result>,
  ) {
    try {
      return await this.account.call<Result>(storeId, metric, call);
    } catch (error) {
      if (!(error instanceof MetaRequestError)) throw error;
      if (error.graphError?.subcode === duplicateNameSubcode)
        throw whatsappTemplateError('WHATSAPP_TEMPLATE_NAME_TAKEN');
      throw whatsappTemplateError(
        error.code === 'rejected' ? 'WHATSAPP_TEMPLATE_REFUSED' : 'WHATSAPP_TEMPLATES_UNAVAILABLE',
      );
    }
  }
}

function componentsOf(source: TemplateComponents): TemplateComponents {
  const { headerText, hasMediaHeader, headerFormat, body, bodyExamples, footer, buttons } = source;
  return { headerText, hasMediaHeader, headerFormat, body, bodyExamples, footer, buttons };
}

type TemplateRow = Awaited<ReturnType<WhatsAppTemplatesRepository['list']>>[number];

function toTemplate(row: TemplateRow): WhatsAppTemplate {
  return {
    id: row.id,
    name: row.name,
    language: row.language,
    category: row.category,
    status: row.status,
    rejectionReason: row.status === 'rejected' ? plainRejectionReason(row.rejectionReason) : null,
    qualityRating: row.qualityRating,
    ...templateComponentsSchema.parse(row.components),
    updatedAt: row.updatedAt.toISOString(),
  };
}
