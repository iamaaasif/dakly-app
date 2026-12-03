import { Controller, Get, Inject, Query } from '@nestjs/common';

import {
  followUpQueueQuerySchema,
  type FollowUpQueuePage,
  type FollowUpQueueQuery,
} from '@dakly/contracts/customer-follow-up-queue';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { ContactFollowUpQueueService } from './contact-follow-up-queue.service';

@Controller('contacts/follow-ups')
export class ContactFollowUpQueueController {
  constructor(
    @Inject(ContactFollowUpQueueService) private readonly queue: ContactFollowUpQueueService,
  ) {}

  @Get()
  @RequirePermission('customers.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(followUpQueueQuerySchema)) query: FollowUpQueueQuery,
  ): Promise<FollowUpQueuePage> {
    return this.queue.list(storeId, query);
  }
}
