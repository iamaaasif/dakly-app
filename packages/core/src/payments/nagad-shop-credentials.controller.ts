import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';

import {
  connectNagadShopSchema,
  replaceNagadShopSchema,
  type ConnectNagadShop,
  type ReplaceNagadShop,
} from '@dakly/contracts/payments';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { NagadShopCredentialsService } from './nagad-shop-credentials.service';

@Controller('payment-gateways/nagad')
export class NagadShopCredentialsController {
  constructor(
    @Inject(NagadShopCredentialsService) private readonly accounts: NagadShopCredentialsService,
  ) {}

  @Get()
  @RequirePermission('billing.view')
  list(@CurrentStore() storeId: string) {
    return this.accounts.list(storeId);
  }

  @Post()
  @RequirePermission('billing.edit')
  connect(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(connectNagadShopSchema)) input: ConnectNagadShop,
  ) {
    return this.accounts.connect(storeId, userId, input);
  }

  @Post(':credentialId/replace')
  @RequirePermission('billing.edit')
  replace(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('credentialId', ParseUUIDPipe) credentialId: string,
    @Body(new ZodValidationPipe(replaceNagadShopSchema)) input: ReplaceNagadShop,
  ) {
    return this.accounts.replace(storeId, userId, credentialId, input);
  }
}
