import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import {
  changeFollowUpSchema,
  createFollowUpSchema,
  followUpPageSchema,
  type ChangeFollowUp,
  type CreateFollowUp,
  type FollowUp,
  type FollowUpAssignee,
  type FollowUpPage,
  type FollowUpPageQuery,
} from '@dakly/contracts/customer-follow-ups';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { ContactFollowUpsService } from './contact-follow-ups.service';

@Controller('contacts')
export class ContactFollowUpsController {
  constructor(
    @Inject(ContactFollowUpsService) private readonly followUps: ContactFollowUpsService,
  ) {}

  @Get('follow-up-assignees')
  @RequirePermission('customers.edit')
  assignees(@CurrentStore() storeId: string): Promise<FollowUpAssignee[]> {
    return this.followUps.assignees(storeId);
  }

  @Get(':contactId/follow-ups')
  @RequirePermission('customers.view')
  list(
    @CurrentStore() storeId: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Query(new ZodValidationPipe(followUpPageSchema)) query: FollowUpPageQuery,
  ): Promise<FollowUpPage> {
    return this.followUps.list(storeId, contactId, query);
  }

  @Post(':contactId/follow-ups')
  @RequirePermission('customers.edit')
  create(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body(new ZodValidationPipe(createFollowUpSchema)) input: CreateFollowUp,
  ): Promise<FollowUp> {
    return this.followUps.create(storeId, contactId, userId, input);
  }

  @Patch(':contactId/follow-ups/:followUpId')
  @RequirePermission('customers.view')
  change(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Param('followUpId', ParseUUIDPipe) followUpId: string,
    @Body(new ZodValidationPipe(changeFollowUpSchema)) input: ChangeFollowUp,
  ): Promise<FollowUp> {
    return this.followUps.change(storeId, { contactId, followUpId }, { userId, access }, input);
  }
}
