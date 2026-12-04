import { Body, Controller, Get, Inject, Put } from '@nestjs/common';

import {
  whatsappDigestConsentSchema,
  type WhatsAppDigestConsent,
} from '@dakly/contracts/notifications';

import { AnyMember } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { NotificationDigestRecipientService } from './notification-digest-recipient.service';

@Controller('notifications/whatsapp-digest')
@AnyMember()
export class NotificationDigestRecipientController {
  constructor(
    @Inject(NotificationDigestRecipientService)
    private readonly recipients: NotificationDigestRecipientService,
  ) {}

  @Get()
  read(@CurrentStore() storeId: string, @CurrentUser() userId: string) {
    return this.recipients.read(storeId, userId);
  }

  @Put()
  save(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(whatsappDigestConsentSchema)) consent: WhatsAppDigestConsent,
  ) {
    return this.recipients.save(storeId, userId, consent);
  }
}
