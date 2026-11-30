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
  answerUnansweredQuestionSchema,
  type AnswerUnansweredQuestionInput,
  type UnansweredQuestionListResponse,
} from '@dakly/contracts/ai-unanswered-questions';
import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';

import { RequirePermission } from '../../platform/tenancy/access.decorators';
import { CurrentStore } from '../../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../../platform/validation/zod-validation.pipe';
import { UnansweredQuestionsService } from './unanswered-questions.service';

@Controller('ai-unanswered-questions')
export class UnansweredQuestionsController {
  constructor(
    @Inject(UnansweredQuestionsService) private readonly questions: UnansweredQuestionsService,
  ) {}

  @Get()
  @RequirePermission('storeSettings.view')
  list(@CurrentStore() storeId: string): Promise<UnansweredQuestionListResponse> {
    return this.questions.list(storeId);
  }

  @Post(':id/answer')
  @HttpCode(200)
  @RequirePermission('storeSettings.edit')
  answer(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(answerUnansweredQuestionSchema))
    input: AnswerUnansweredQuestionInput,
  ): Promise<KnowledgeItemResponse> {
    return this.questions.answer(storeId, { kind: 'user', userId }, id, input);
  }

  @Post(':id/dismiss')
  @HttpCode(204)
  @RequirePermission('storeSettings.edit')
  dismiss(@CurrentStore() storeId: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.questions.dismiss(storeId, id);
  }
}
