import { Body, Controller, Inject, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';

import { reopenStoreSchema, type ReopenStoreInput } from '@dakly/contracts/admin-shops';
import type { StoreClosureResponse } from '@dakly/contracts/stores';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import type { StaffRequest } from './staff.guard';
import { StoreReopenService } from './store-reopen.service';
import { dataRequestRoles } from './support-roles';

@Controller('admin/stores/:storeId/reopen')
@StaffAccess(true, dataRequestRoles)
export class StoreReopenController {
  constructor(@Inject(StoreReopenService) private readonly reopening: StoreReopenService) {}

  @Post()
  reopen(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body(new ZodValidationPipe(reopenStoreSchema)) input: ReopenStoreInput,
  ): Promise<StoreClosureResponse> {
    return this.reopening.reopen(request.staff, storeId, input, request.ip);
  }
}
