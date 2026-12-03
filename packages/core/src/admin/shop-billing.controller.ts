import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';

import {
  shopBillingChangeSchema,
  shopBillingEditRoles,
  shopBillingQuerySchema,
  shopBillingViewRoles,
  type ShopBillingChange,
  type ShopBillingQuery,
} from '@dakly/contracts/admin-shop-billing';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { ShopBillingService } from './shop-billing.service';
import type { StaffRequest } from './staff.guard';

@Controller('admin/stores/:storeId/billing')
export class ShopBillingController {
  constructor(@Inject(ShopBillingService) private readonly billing: ShopBillingService) {}

  @Get()
  @StaffAccess(true, shopBillingViewRoles)
  view(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Query(new ZodValidationPipe(shopBillingQuerySchema)) query: ShopBillingQuery,
  ) {
    return this.billing.view(request.staff, storeId, query, request.ip);
  }

  @Post('changes')
  @StaffAccess(true, shopBillingEditRoles)
  change(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body(new ZodValidationPipe(shopBillingChangeSchema)) input: ShopBillingChange,
  ) {
    return this.billing.change(request.staff, storeId, input, request.ip);
  }
}
