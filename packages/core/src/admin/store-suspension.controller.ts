import { Body, Controller, Inject, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';

import {
  changeStoreSuspensionSchema,
  type ChangeStoreSuspensionInput,
  type StoreSuspensionResponse,
} from '@dakly/contracts/admin-shops';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import type { StaffRequest } from './staff.guard';
import { StoreSuspensionService } from './store-suspension.service';
import { storeSuspensionRoles } from './support-roles';

@Controller('admin/stores/:storeId')
@StaffAccess(true, storeSuspensionRoles)
export class StoreSuspensionController {
  constructor(
    @Inject(StoreSuspensionService) private readonly suspension: StoreSuspensionService,
  ) {}

  @Post('suspend')
  suspend(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body(new ZodValidationPipe(changeStoreSuspensionSchema)) input: ChangeStoreSuspensionInput,
  ): Promise<StoreSuspensionResponse> {
    return this.suspension.change({
      staff: request.staff,
      storeId,
      status: 'suspended',
      input,
      ip: request.ip,
    });
  }

  @Post('unsuspend')
  unsuspend(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body(new ZodValidationPipe(changeStoreSuspensionSchema)) input: ChangeStoreSuspensionInput,
  ): Promise<StoreSuspensionResponse> {
    return this.suspension.change({
      staff: request.staff,
      storeId,
      status: 'active',
      input,
      ip: request.ip,
    });
  }
}
