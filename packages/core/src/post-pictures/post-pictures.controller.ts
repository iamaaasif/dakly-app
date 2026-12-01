import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';

import {
  generatePostPictureSchema,
  type GeneratePostPictureInput,
  type PostPictureResponse,
} from '@dakly/contracts/post-picture';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { PostPicturesService } from './post-pictures.service';

@Controller('post-pictures')
export class PostPicturesController {
  constructor(@Inject(PostPicturesService) private readonly pictures: PostPicturesService) {}

  @Post()
  @HttpCode(200)
  @RequirePermission('social.edit')
  generate(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(generatePostPictureSchema)) input: GeneratePostPictureInput,
  ): Promise<PostPictureResponse> {
    return this.pictures.generate(storeId, userId, access, input);
  }
}
