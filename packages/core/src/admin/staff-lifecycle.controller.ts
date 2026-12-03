import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';

import {
  disableStaffAccountSchema,
  type DisableStaffAccount,
} from '@dakly/contracts/staff-lifecycle';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { StaffLifecycleService } from './staff-lifecycle.service';
import type { StaffRequest } from './staff.guard';

@Controller('admin/staff')
@StaffAccess(true, ['super_admin'])
export class StaffLifecycleController {
  constructor(@Inject(StaffLifecycleService) private readonly lifecycle: StaffLifecycleService) {}

  @Post(':staffId/disable')
  @HttpCode(204)
  disable(
    @Req() request: StaffRequest,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body(new ZodValidationPipe(disableStaffAccountSchema)) input: DisableStaffAccount,
  ) {
    return this.lifecycle.disable(request.staff, staffId.toLowerCase(), input.reason, request.ip);
  }
}
