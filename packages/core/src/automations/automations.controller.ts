import {
  Body,
  Controller,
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
  type AutomationDetailResponse,
  type AutomationListQuery,
  automationListQuerySchema,
  type AutomationListResponse,
  type AutomationReviewActionInput,
  automationReviewActionSchema,
  type AutomationReviewList,
  type AutomationReviewResult,
  type AutomationResponse,
  type AutomationStepStats,
  type AutomationTriggerPreview,
  type ChangeAutomationInput,
  changeAutomationSchema,
  type CreateAutomationInput,
  createAutomationSchema,
} from '@dakly/contracts/automations';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { RequireWritableStore } from '../platform/tenancy/writable-store.guard';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AutomationPreviewService } from './automation-preview.service';
import { AutomationReviewService } from './automation-review.service';
import { AutomationsService } from './automations.service';

@Controller('automations')
export class AutomationsController {
  constructor(
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(AutomationPreviewService) private readonly previews: AutomationPreviewService,
    @Inject(AutomationReviewService) private readonly review: AutomationReviewService,
  ) {}

  @Get()
  @RequirePermission('automations.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(automationListQuerySchema)) query: AutomationListQuery,
  ): Promise<AutomationListResponse> {
    return this.automations.list(storeId, query);
  }

  @Get(':automationId')
  @RequirePermission('automations.view')
  get(
    @CurrentStore() storeId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
  ): Promise<AutomationDetailResponse> {
    return this.automations.get(storeId, automationId);
  }

  @Get(':automationId/step-stats')
  @RequirePermission('automations.view')
  stepStats(
    @CurrentStore() storeId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
  ): Promise<AutomationStepStats> {
    return this.automations.stepStats(storeId, automationId);
  }

  @Get(':automationId/trigger-preview')
  @RequirePermission('automations.view')
  triggerPreview(
    @CurrentStore() storeId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
  ): Promise<AutomationTriggerPreview> {
    return this.previews.preview(storeId, automationId);
  }

  @Post()
  @RequirePermission('automations.edit')
  create(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(createAutomationSchema)) input: CreateAutomationInput,
  ): Promise<AutomationResponse> {
    return this.automations.create(storeId, input, { kind: 'user', userId });
  }

  @Patch(':automationId')
  @RequirePermission('automations.edit')
  change(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
    @Body(new ZodValidationPipe(changeAutomationSchema)) input: ChangeAutomationInput,
  ): Promise<AutomationResponse> {
    return this.automations.change(storeId, automationId, input, { kind: 'user', userId });
  }

  @Post(':automationId/publish')
  @RequireWritableStore()
  @HttpCode(200)
  @RequirePermission('automations.edit')
  publish(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('automationId', ParseUUIDPipe) automationId: string,
  ): Promise<AutomationResponse> {
    return this.automations.publish(storeId, automationId, {
      access,
      actor: { kind: 'user', userId },
    });
  }

  @Post(':automationId/enable')
  @RequireWritableStore()
  @HttpCode(200)
  @RequirePermission('automations.edit')
  enable(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('automationId', ParseUUIDPipe) automationId: string,
  ): Promise<AutomationResponse> {
    return this.automations.enable(storeId, automationId, {
      access,
      actor: { kind: 'user', userId },
    });
  }

  @Get(':automationId/review')
  @RequirePermission('automations.view')
  reviewList(
    @CurrentStore() storeId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
  ): Promise<AutomationReviewList> {
    return this.review.list(storeId, automationId);
  }

  @Post(':automationId/review/send')
  @RequireWritableStore()
  @HttpCode(200)
  @RequirePermission('automations.edit')
  reviewSend(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('automationId', ParseUUIDPipe) automationId: string,
    @Body(new ZodValidationPipe(automationReviewActionSchema)) input: AutomationReviewActionInput,
  ): Promise<AutomationReviewResult> {
    return this.review.approve(storeId, automationId, input, access);
  }

  @Post(':automationId/review/cancel')
  @HttpCode(200)
  @RequirePermission('automations.edit')
  reviewCancel(
    @CurrentStore() storeId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
    @Body(new ZodValidationPipe(automationReviewActionSchema)) input: AutomationReviewActionInput,
  ): Promise<AutomationReviewResult> {
    return this.review.cancel(storeId, automationId, input);
  }

  @Post(':automationId/pause')
  @HttpCode(200)
  @RequirePermission('automations.edit')
  pause(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
  ): Promise<AutomationResponse> {
    return this.automations.pause(storeId, automationId, { kind: 'user', userId });
  }

  @Post(':automationId/archive')
  @HttpCode(204)
  @RequirePermission('automations.edit')
  archive(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
  ): Promise<void> {
    return this.automations.archive(storeId, automationId, { kind: 'user', userId });
  }

  @Post(':automationId/versions/:versionId/stop')
  @HttpCode(204)
  @RequirePermission('automations.edit')
  stopVersion(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('automationId', ParseUUIDPipe) automationId: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ): Promise<void> {
    return this.automations.stopVersion(storeId, automationId, versionId, {
      kind: 'user',
      userId,
    });
  }
}
