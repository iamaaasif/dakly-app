import { Inject, Injectable } from '@nestjs/common';

import { MetaRequestError } from '@dakly/providers/channel/channel-driver';

import { AuditService } from '../audit/audit.service';
import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { loadEnv } from '../platform/config/env';
import { WhatsAppTemplateLookupService } from '../whatsapp-templates/whatsapp-template-lookup.service';
import { whatsappDigestConfig } from './notification-digest-config';
import { digestPeriod } from './notification-digest-period';
import { NotificationDigestRecipientService } from './notification-digest-recipient.service';
import { type DigestTarget, NotificationDigestService } from './notification-digest.service';

@Injectable()
export class NotificationDigestDeliveryService {
  constructor(
    @Inject(AuditService) private readonly audit: Pick<AuditService, 'history' | 'record'>,
    @Inject(ChannelConnectionsService)
    private readonly channels: Pick<
      ChannelConnectionsService,
      'prepareMetaSend' | 'sendMetaMessage'
    >,
    @Inject(WhatsAppTemplateLookupService)
    private readonly templates: Pick<WhatsAppTemplateLookupService, 'check'>,
    @Inject(NotificationDigestRecipientService)
    private readonly recipients: Pick<NotificationDigestRecipientService, 'authorizeDispatch'>,
    @Inject(NotificationDigestService)
    private readonly digests: Pick<
      NotificationDigestService,
      'prepareWhatsApp' | 'isCurrentTarget'
    >,
  ) {}

  async dispatch(storeId: string, target: DigestTarget) {
    const config = whatsappDigestConfig(loadEnv());
    if (config?.storeId !== storeId) return;
    const digest = await this.digests.prepareWhatsApp(storeId, target);
    if (!digest) return;
    const { ownerUserId, cadence, day, content } = digest;
    const parameters = [
      day,
      content.orders,
      content.marketingRevenue,
      content.chatsNeedingAttention,
      content.totalOwed,
      content.suggestion,
    ];
    const attempt = {
      action: 'whatsapp_digest.submission',
      entityType: 'whatsapp_digest',
      entityId: ownerUserId,
    } as const;
    const period = `${cadence}.${digestPeriod(digest)}`;

    const claimed = await this.recipients.authorizeDispatch(storeId, ownerUserId, async (phone) => {
      if (!(await this.digests.isCurrentTarget(storeId, target))) return;
      const history = await this.audit.history(storeId, attempt);
      if (history.some((entry) => entry.reason === period)) return;
      const result = await this.templates.check(storeId, config.templateId, {
        category: 'transactional',
        connectionId: config.connectionId,
        variableCount: parameters.length,
      });
      if ('problem' in result) return;
      const connection = await this.channels.prepareMetaSend(
        storeId,
        config.connectionId,
        'whatsapp',
      );
      // Commit the attempt before the provider call. A crash after this point requires reconciliation.
      await this.audit.record(storeId, {
        ...attempt,
        actor: { kind: 'system' },
        reason: period,
        after: { state: 'submitting' },
      });
      return { phone, connection, template: result.template };
    });
    if (!claimed) return;

    const state = await this.submit(claimed.connection, {
      externalConversationId: `88${claimed.phone}`,
      text: claimed.template.renderBody(parameters),
      operationKey: `whatsapp-digest-${storeId}-${ownerUserId}-${period}`,
      template: { name: claimed.template.name, language: claimed.template.language, parameters },
    });
    await this.audit.record(storeId, {
      ...attempt,
      actor: { kind: 'system' },
      reason: period,
      after: { state },
    });
  }

  private async submit(...args: Parameters<ChannelConnectionsService['sendMetaMessage']>) {
    try {
      await this.channels.sendMetaMessage(...args);
      return 'accepted';
    } catch (error) {
      return error instanceof MetaRequestError && ['auth_error', 'rejected'].includes(error.code)
        ? 'refused'
        : 'unconfirmed';
    }
  }
}
