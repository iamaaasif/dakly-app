import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';

import {
  askDaklyRequestSchema,
  assistantHistoryQuerySchema,
  assistantThreadIdSchema,
  type AskDaklyRequest,
  type AssistantHistoryQuery,
} from '@dakly/contracts/assistant';
import type { StoreAccess } from '@dakly/contracts/team';

import { AnyMember } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AssistantHistoryService } from './assistant-history.service';

const pagePipe = new ZodValidationPipe(assistantHistoryQuerySchema);

@Controller('assistant')
export class AssistantController {
  constructor(@Inject(AssistantHistoryService) private readonly history: AssistantHistoryService) {}

  // Every role may ask; the tools offered depend on the areas the role can view.
  @Post('messages')
  @HttpCode(200)
  @AnyMember()
  ask(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(askDaklyRequestSchema)) body: AskDaklyRequest,
  ) {
    return this.history.ask(storeId, { userId, access }, body);
  }

  @Get('threads')
  @AnyMember()
  threads(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Query(pagePipe) query: AssistantHistoryQuery,
  ) {
    return this.history.threads(storeId, userId, query);
  }

  @Get('threads/:threadId')
  @AnyMember()
  messages(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('threadId', new ZodValidationPipe(assistantThreadIdSchema)) threadId: string,
    @Query(pagePipe) query: AssistantHistoryQuery,
  ) {
    return this.history.messages(storeId, { userId, access }, threadId, query);
  }

  @Get('unanswered')
  @AnyMember()
  unanswered(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Query(pagePipe) query: AssistantHistoryQuery,
  ) {
    return this.history.unanswered(storeId, userId, query);
  }
}
