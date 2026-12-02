import { Body, Controller, Get, Inject, Post } from '@nestjs/common';

import {
  metaAuthorizationInputSchema,
  metaSelectionInputSchema,
  type MetaAuthorizationInput,
  type MetaSelectionInput,
  whatsappSignupInputSchema,
  type WhatsAppSignupInput,
} from '@dakly/contracts/channels';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentSession } from '../platform/tenancy/current-session.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { MetaAuthorizationService } from './meta-authorization.service';
import { WhatsAppSignupService } from './whatsapp-signup.service';

@Controller('channel-connections/meta')
@RequirePermission('storeSettings.edit')
export class MetaAuthorizationController {
  constructor(
    @Inject(MetaAuthorizationService) private readonly authorization: MetaAuthorizationService,
    @Inject(WhatsAppSignupService) private readonly whatsapp: WhatsAppSignupService,
  ) {}

  @Post('start')
  start(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentSession() sessionId: string,
    @CurrentAccess() access: StoreAccess,
  ) {
    return this.authorization.start(storeId, { userId, sessionId, access });
  }

  @Post('accounts')
  listAccounts(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentSession() sessionId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(metaAuthorizationInputSchema)) input: MetaAuthorizationInput,
  ) {
    return this.authorization.listAccounts(storeId, { userId, sessionId, access }, input);
  }

  @Post()
  connect(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentSession() sessionId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(metaSelectionInputSchema)) input: MetaSelectionInput,
  ) {
    return this.authorization.connect(storeId, { userId, sessionId, access }, input);
  }

  @Get('whatsapp/configuration')
  whatsappConfiguration(@CurrentAccess() access: StoreAccess) {
    return this.whatsapp.configuration(access);
  }

  @Post('whatsapp')
  connectWhatsApp(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(whatsappSignupInputSchema)) input: WhatsAppSignupInput,
  ) {
    return this.whatsapp.connect(storeId, userId, access, input);
  }
}
