import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';

import {
  aiRegressionCaseFilterSchema,
  decideAiRegressionCaseSchema,
  type AiRegressionCaseFilter,
  type AiRegressionExportCase,
  type AiRegressionCaseList,
  type DecideAiRegressionCaseInput,
} from '@dakly/contracts/ai-regression-cases';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AiRegressionCasesService } from './ai-regression-cases.service';

@Controller('ai-regression-cases')
export class AiRegressionCasesController {
  constructor(@Inject(AiRegressionCasesService) private readonly cases: AiRegressionCasesService) {}

  @Get()
  @RequirePermission('chats.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(aiRegressionCaseFilterSchema)) query: AiRegressionCaseFilter,
  ): Promise<AiRegressionCaseList> {
    return this.cases.list(storeId, query);
  }

  @Get('export')
  @RequirePermission('chats.view')
  export(@CurrentStore() storeId: string): Promise<AiRegressionExportCase[]> {
    return this.cases.exportApproved(storeId);
  }

  @Put(':caseId')
  @HttpCode(204)
  @RequirePermission('chats.edit')
  decide(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body(new ZodValidationPipe(decideAiRegressionCaseSchema)) input: DecideAiRegressionCaseInput,
  ): Promise<void> {
    return this.cases.decide(storeId, { kind: 'user', userId }, caseId, input);
  }
}
