import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';

import {
  type RealtimePollRequest,
  type RealtimePollResponse,
  realtimePollRequestSchema,
} from '@dakly/contracts/realtime';

import { AnyMember } from '../platform/tenancy/access.decorators';
import { CurrentSession } from '../platform/tenancy/current-session.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { RealtimePollService } from './realtime-poll.service';

@Controller('realtime')
@AnyMember()
export class RealtimePollController {
  constructor(@Inject(RealtimePollService) private readonly polls: RealtimePollService) {}

  @Post('poll')
  @HttpCode(200)
  poll(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentSession() sessionId: string,
    @Body(new ZodValidationPipe(realtimePollRequestSchema)) body: RealtimePollRequest,
  ): Promise<RealtimePollResponse> {
    return this.polls.poll({ storeId, userId, sessionId }, body);
  }
}
