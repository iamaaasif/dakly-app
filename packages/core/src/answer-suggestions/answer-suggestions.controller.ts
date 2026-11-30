import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';

import {
  approveAnswerSuggestionSchema,
  type AnswerSuggestionsResponse,
  type ApproveAnswerSuggestionInput,
} from '@dakly/contracts/ai-answer-suggestions';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AnswerSuggestionsService } from './answer-suggestions.service';

@Controller('ai-agent/suggested-answers')
export class AnswerSuggestionsController {
  constructor(
    @Inject(AnswerSuggestionsService) private readonly suggestions: AnswerSuggestionsService,
  ) {}

  @Get()
  @RequirePermission('storeSettings.view')
  list(@CurrentStore() storeId: string): Promise<AnswerSuggestionsResponse> {
    return this.suggestions.list(storeId);
  }

  @Post(':id/approve')
  @HttpCode(204)
  @RequirePermission('storeSettings.edit')
  approve(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(approveAnswerSuggestionSchema)) input: ApproveAnswerSuggestionInput,
  ): Promise<void> {
    return this.suggestions.approve(storeId, { kind: 'user', userId }, id, input);
  }

  @Post(':id/dismiss')
  @HttpCode(204)
  @RequirePermission('storeSettings.edit')
  dismiss(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.suggestions.dismiss(storeId, { kind: 'user', userId }, id);
  }
}
