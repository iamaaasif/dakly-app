import { Body, Controller, Get, HttpCode, Inject, Patch, Post } from '@nestjs/common';

import type { StoreAccess } from '@dakly/contracts/team';
import {
  websiteChannelSettingsSchema,
  type WebsiteChannelSettings,
} from '@dakly/contracts/website-channel';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { WebsiteChannelService } from './website-channel.service';

@Controller('website-channel')
export class WebsiteChannelController {
  constructor(@Inject(WebsiteChannelService) private readonly website: WebsiteChannelService) {}

  @Get()
  @RequirePermission('storeSettings.view')
  async get(@CurrentStore() storeId: string) {
    return { channel: await this.website.get(storeId) };
  }

  @Post()
  @RequirePermission('storeSettings.edit')
  enable(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(websiteChannelSettingsSchema)) body: WebsiteChannelSettings,
  ) {
    return this.website.enable(storeId, access, userId, body);
  }

  @Patch()
  @RequirePermission('storeSettings.edit')
  update(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(websiteChannelSettingsSchema)) body: WebsiteChannelSettings,
  ) {
    return this.website.updateSettings(storeId, access, body);
  }

  @Post('rotate-key')
  @HttpCode(200)
  @RequirePermission('storeSettings.edit')
  rotateKey(@CurrentStore() storeId: string, @CurrentAccess() access: StoreAccess) {
    return this.website.rotateKey(storeId, access);
  }
}
