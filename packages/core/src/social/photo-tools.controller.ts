import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';

import {
  photoToolsSchema,
  type PhotoToolsAvailability,
  type PhotoToolsInput,
} from '@dakly/contracts/social';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { PhotoToolsService } from './photo-tools.service';

@Controller('post-photo-tools')
export class PhotoToolsController {
  constructor(@Inject(PhotoToolsService) private readonly tools: PhotoToolsService) {}

  @Get()
  @RequirePermission('social.edit')
  availability(): PhotoToolsAvailability {
    return { enabled: this.tools.enabled() };
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('social.edit')
  edit(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(photoToolsSchema)) input: PhotoToolsInput,
  ) {
    return this.tools.edit(storeId, userId, access, input);
  }
}
