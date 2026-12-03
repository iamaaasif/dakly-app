import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';

import {
  customerVoiceInputSchema,
  type CustomerVoiceDraft,
  type CustomerVoiceInput,
} from '@dakly/contracts/customer-voice';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { VoiceContactService } from './voice-contact.service';

@Controller('contacts/voice-drafts')
export class VoiceContactController {
  constructor(@Inject(VoiceContactService) private readonly voice: VoiceContactService) {}

  @Post()
  @HttpCode(200)
  @RequirePermission('customers.edit')
  draft(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(customerVoiceInputSchema)) input: CustomerVoiceInput,
  ): Promise<CustomerVoiceDraft> {
    return this.voice.draft(storeId, userId, input);
  }
}
