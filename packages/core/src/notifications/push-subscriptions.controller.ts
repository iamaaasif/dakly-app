import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';

import {
  type PushPublicKeyResponse,
  type PushSubscriptionResponse,
  type RegisterPushSubscriptionInput,
  registerPushSubscriptionSchema,
} from '@dakly/contracts/notifications';

import { AnyMember } from '../platform/tenancy/access.decorators';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { PushSubscriptionsService } from './push-subscriptions.service';

// A device belongs to the person, not the shop, so these routes take only the session's user.
@Controller('push-subscriptions')
@AnyMember()
export class PushSubscriptionsController {
  constructor(
    @Inject(PushSubscriptionsService) private readonly subscriptions: PushSubscriptionsService,
  ) {}

  @Get('public-key')
  publicKey(): PushPublicKeyResponse {
    return { publicKey: this.subscriptions.publicKey() };
  }

  @Post()
  async register(
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(registerPushSubscriptionSchema))
    input: RegisterPushSubscriptionInput,
  ): Promise<PushSubscriptionResponse> {
    return { id: await this.subscriptions.register(userId, input) };
  }

  @Delete(':pushSubscriptionId')
  @HttpCode(204)
  remove(
    @CurrentUser() userId: string,
    @Param('pushSubscriptionId', ParseUUIDPipe) pushSubscriptionId: string,
  ): Promise<void> {
    return this.subscriptions.remove(userId, pushSubscriptionId);
  }
}
