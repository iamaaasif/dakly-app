import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import {
  changeKnowledgeItemSchema,
  createKnowledgeItemSchema,
  importKnowledgeCsvSchema,
  knowledgeUploadSchema,
  polishKnowledgeAnswerSchema,
  suggestKnowledgeKeywordsSchema,
  listKnowledgeItemsQuerySchema,
  type ChangeKnowledgeItemInput,
  type CreateKnowledgeItemInput,
  type ImportKnowledgeCsvInput,
  type KnowledgeCsvImportResponse,
  type KnowledgeItemListResponse,
  type KnowledgeItemResponse,
  type KnowledgeUploadInput,
  type KnowledgeUploadResponse,
  type ListKnowledgeItemsQuery,
  type PolishedKnowledgeAnswerResponse,
  type PolishKnowledgeAnswerInput,
  type SuggestedKnowledgeKeywordsResponse,
  type SuggestKnowledgeKeywordsInput,
} from '@dakly/contracts/knowledge';

import { RequirePermission } from '../../platform/tenancy/access.decorators';
import { CurrentStore } from '../../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../../platform/validation/zod-validation.pipe';
import { KnowledgeAssistService } from './knowledge-assist.service';
import { KnowledgeService } from './knowledge.service';

@Controller('knowledge-items')
export class KnowledgeController {
  constructor(
    @Inject(KnowledgeService) private readonly knowledge: KnowledgeService,
    @Inject(KnowledgeAssistService) private readonly assist: KnowledgeAssistService,
  ) {}

  @Post('polish')
  @HttpCode(200)
  @RequirePermission('storeSettings.edit')
  polish(
    @CurrentStore() storeId: string,
    @Body(new ZodValidationPipe(polishKnowledgeAnswerSchema)) input: PolishKnowledgeAnswerInput,
  ): Promise<PolishedKnowledgeAnswerResponse> {
    return this.assist.polish(storeId, input);
  }

  @Post('keywords')
  @HttpCode(200)
  @RequirePermission('storeSettings.edit')
  suggestKeywords(
    @CurrentStore() storeId: string,
    @Body(new ZodValidationPipe(suggestKnowledgeKeywordsSchema))
    input: SuggestKnowledgeKeywordsInput,
  ): Promise<SuggestedKnowledgeKeywordsResponse> {
    return this.assist.suggestKeywords(storeId, input);
  }

  @Post('uploads')
  @RequirePermission('storeSettings.edit')
  requestUpload(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(knowledgeUploadSchema)) input: KnowledgeUploadInput,
  ): Promise<KnowledgeUploadResponse> {
    return this.knowledge.requestUpload(storeId, { kind: 'user', userId }, input);
  }

  @Post('csv')
  @RequirePermission('storeSettings.edit')
  importCsv(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(importKnowledgeCsvSchema)) input: ImportKnowledgeCsvInput,
  ): Promise<KnowledgeCsvImportResponse> {
    return this.knowledge.importCsv(storeId, { kind: 'user', userId }, input);
  }

  @Post()
  @RequirePermission('storeSettings.edit')
  create(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(createKnowledgeItemSchema)) input: CreateKnowledgeItemInput,
  ): Promise<KnowledgeItemResponse> {
    return this.knowledge.create(storeId, { kind: 'user', userId }, input);
  }

  @Get()
  @RequirePermission('storeSettings.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(listKnowledgeItemsQuerySchema)) query: ListKnowledgeItemsQuery,
  ): Promise<KnowledgeItemListResponse> {
    return this.knowledge.list(storeId, query);
  }

  @Get(':knowledgeItemId')
  @RequirePermission('storeSettings.view')
  view(
    @CurrentStore() storeId: string,
    @Param('knowledgeItemId', ParseUUIDPipe) itemId: string,
  ): Promise<KnowledgeItemResponse> {
    return this.knowledge.view(storeId, itemId);
  }

  @Patch(':knowledgeItemId')
  @RequirePermission('storeSettings.edit')
  change(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('knowledgeItemId', ParseUUIDPipe) itemId: string,
    @Body(new ZodValidationPipe(changeKnowledgeItemSchema)) input: ChangeKnowledgeItemInput,
  ): Promise<KnowledgeItemResponse> {
    return this.knowledge.change(storeId, itemId, input, { kind: 'user', userId });
  }

  @Delete(':knowledgeItemId')
  @HttpCode(204)
  @RequirePermission('storeSettings.edit')
  remove(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('knowledgeItemId', ParseUUIDPipe) itemId: string,
  ): Promise<void> {
    return this.knowledge.remove(storeId, itemId, { kind: 'user', userId });
  }
}
