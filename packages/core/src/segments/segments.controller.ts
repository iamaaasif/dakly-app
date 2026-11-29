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
  type ChangeSegmentInput,
  changeSegmentSchema,
  type CreateHandPickedSegmentInput,
  createHandPickedSegmentSchema,
  type HandPickedChangeInput,
  type HandPickedChangeResponse,
  handPickedChangeSchema,
  type CreateSegmentInput,
  createSegmentSchema,
  type SegmentCountResponse,
  type SegmentListQuery,
  segmentListQuerySchema,
  type SegmentListResponse,
  type SegmentPreviewInput,
  segmentPreviewSchema,
  type SegmentResponse,
  type SegmentTabCountsResponse,
  type SuggestSegmentRulesInput,
  suggestSegmentRulesSchema,
  type SuggestSegmentRulesResponse,
} from '@dakly/contracts/segments';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { HandPickedSegmentsService } from './hand-picked-segments.service';
import { SegmentRuleSuggestionService } from './segment-rule-suggestion.service';
import { SegmentsService } from './segments.service';

@Controller('segments')
export class SegmentsController {
  constructor(
    @Inject(SegmentsService) private readonly segments: SegmentsService,
    @Inject(HandPickedSegmentsService) private readonly handPicked: HandPickedSegmentsService,
    @Inject(SegmentRuleSuggestionService)
    private readonly suggestions: SegmentRuleSuggestionService,
  ) {}

  @Get()
  @RequirePermission('segments.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(segmentListQuerySchema)) query: SegmentListQuery,
  ): Promise<SegmentListResponse> {
    return this.segments.list(storeId, query);
  }

  @Get('counts')
  @RequirePermission('segments.view')
  counts(@CurrentStore() storeId: string): Promise<SegmentTabCountsResponse> {
    return this.segments.tabCounts(storeId);
  }

  @Post()
  @RequirePermission('segments.edit')
  create(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(createSegmentSchema)) input: CreateSegmentInput,
  ): Promise<SegmentResponse> {
    return this.segments.create(storeId, input, { kind: 'user', userId });
  }

  // A segment of the customers ticked on the list.
  @Post('hand-picked')
  @RequirePermission('segments.edit')
  createHandPicked(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(createHandPickedSegmentSchema)) input: CreateHandPickedSegmentInput,
  ): Promise<SegmentResponse> {
    return this.handPicked.createFrom(storeId, input, { kind: 'user', userId });
  }

  @Post('preview')
  @HttpCode(200)
  @RequirePermission('segments.view')
  preview(
    @CurrentStore() storeId: string,
    @Body(new ZodValidationPipe(segmentPreviewSchema)) input: SegmentPreviewInput,
  ): Promise<SegmentCountResponse> {
    return this.segments.count(storeId, input.rules);
  }

  @Post('suggest-rules')
  @HttpCode(200)
  @RequirePermission('segments.edit')
  suggestRules(
    @CurrentStore() storeId: string,
    @Body(new ZodValidationPipe(suggestSegmentRulesSchema)) input: SuggestSegmentRulesInput,
  ): Promise<SuggestSegmentRulesResponse> {
    return this.suggestions.suggest(storeId, input.sentence);
  }

  @Patch(':segmentId')
  @RequirePermission('segments.edit')
  change(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('segmentId', ParseUUIDPipe) segmentId: string,
    @Body(new ZodValidationPipe(changeSegmentSchema)) input: ChangeSegmentInput,
  ): Promise<SegmentResponse> {
    return this.segments.change(storeId, segmentId, input, { kind: 'user', userId });
  }

  @Post(':segmentId/customers')
  @HttpCode(200)
  @RequirePermission('segments.edit')
  addCustomers(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('segmentId', ParseUUIDPipe) segmentId: string,
    @Body(new ZodValidationPipe(handPickedChangeSchema)) input: HandPickedChangeInput,
  ): Promise<HandPickedChangeResponse> {
    return this.handPicked.add(storeId, segmentId, input.contactIds, { kind: 'user', userId });
  }

  // Undo of Add to segment, sent with only the customers that were added.
  @Post(':segmentId/customers/remove')
  @HttpCode(200)
  @RequirePermission('segments.edit')
  removeCustomers(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('segmentId', ParseUUIDPipe) segmentId: string,
    @Body(new ZodValidationPipe(handPickedChangeSchema)) input: HandPickedChangeInput,
  ): Promise<HandPickedChangeResponse> {
    return this.handPicked.remove(storeId, segmentId, input.contactIds, { kind: 'user', userId });
  }

  @Post(':segmentId/archive')
  @HttpCode(200)
  @RequirePermission('segments.edit')
  archive(
    @CurrentStore() storeId: string,
    @Param('segmentId', ParseUUIDPipe) segmentId: string,
  ): Promise<SegmentResponse> {
    return this.segments.archive(storeId, segmentId);
  }

  @Post(':segmentId/unarchive')
  @HttpCode(200)
  @RequirePermission('segments.edit')
  unarchive(
    @CurrentStore() storeId: string,
    @Param('segmentId', ParseUUIDPipe) segmentId: string,
  ): Promise<SegmentResponse> {
    return this.segments.unarchive(storeId, segmentId);
  }

  @Delete(':segmentId')
  @HttpCode(204)
  @RequirePermission('segments.edit')
  remove(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('segmentId', ParseUUIDPipe) segmentId: string,
  ): Promise<void> {
    return this.segments.remove(storeId, segmentId, { kind: 'user', userId });
  }
}
