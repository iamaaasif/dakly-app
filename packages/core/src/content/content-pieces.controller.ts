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
  contentPieceListQuerySchema,
  createContentPieceSchema,
  updateContentPieceSchema,
  type ContentPiece,
  type ContentPieceList,
  type ContentPieceListQuery,
  type CreateContentPieceInput,
  type UpdateContentPieceInput,
} from '@dakly/contracts/content';
import {
  contentWriteRequestSchema,
  weeklyPlanIdSchema,
  type ContentCredits,
  type ContentWriteInput,
  type ContentWriteResult,
  type SharedWeeklyPlan,
  type WeeklyPlan,
} from '@dakly/contracts/content-writing';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { ContentWeeklyPlanService } from './content-weekly-plan.service';
import { ContentService } from './content.service';

@Controller('content-pieces')
export class ContentPiecesController {
  constructor(
    @Inject(ContentService) private readonly content: ContentService,
    @Inject(ContentWeeklyPlanService) private readonly weeklyPlans: ContentWeeklyPlanService,
  ) {}

  @Get()
  @RequirePermission('social.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(contentPieceListQuerySchema)) query: ContentPieceListQuery,
  ): Promise<ContentPieceList> {
    return this.content.listPieces(storeId, query);
  }

  @Get('credits')
  @RequirePermission('social.view')
  credits(@CurrentStore() storeId: string): Promise<ContentCredits> {
    return this.content.credits(storeId);
  }

  @Get(':contentPieceId')
  @RequirePermission('social.view')
  get(
    @CurrentStore() storeId: string,
    @Param('contentPieceId', ParseUUIDPipe) id: string,
  ): Promise<ContentPiece> {
    return this.content.getPiece(storeId, id);
  }

  @Post()
  @RequirePermission('social.edit')
  create(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(createContentPieceSchema)) input: CreateContentPieceInput,
  ): Promise<ContentPiece> {
    return this.content.createPiece(storeId, { kind: 'user', userId }, input);
  }

  @Post('generate')
  @HttpCode(200)
  @RequirePermission('social.edit')
  write(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(contentWriteRequestSchema)) input: ContentWriteInput,
  ): Promise<ContentWriteResult> {
    return this.content.write(storeId, access, input);
  }

  @Post('weekly-plan')
  @HttpCode(200)
  @RequirePermission('social.edit')
  weeklyPlan(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
  ): Promise<WeeklyPlan> {
    return this.weeklyPlans.plan(storeId, userId, access);
  }

  @Get('weekly-plan/shared')
  @RequirePermission('social.view')
  async sharedWeeklyPlan(@CurrentStore() storeId: string): Promise<SharedWeeklyPlan> {
    return { plan: await this.weeklyPlans.latestShared(storeId) };
  }

  @Post('weekly-plan/:planId/approve')
  @HttpCode(200)
  @RequirePermission('social.edit')
  approveWeeklyPlan(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('planId', new ZodValidationPipe(weeklyPlanIdSchema)) planId: string,
  ): Promise<WeeklyPlan> {
    return this.weeklyPlans.approve(storeId, userId, planId);
  }

  @Patch(':contentPieceId')
  @RequirePermission('social.edit')
  update(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('contentPieceId', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateContentPieceSchema)) input: UpdateContentPieceInput,
  ): Promise<ContentPiece> {
    return this.content.updatePiece(storeId, id, { kind: 'user', userId }, input);
  }

  @Delete(':contentPieceId')
  @RequirePermission('social.edit')
  @HttpCode(204)
  remove(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('contentPieceId', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.content.deletePiece(storeId, id, { kind: 'user', userId });
  }
}
