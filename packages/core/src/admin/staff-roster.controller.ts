import { Controller, Get, Inject, Query, Req } from '@nestjs/common';

import { staffRosterQuerySchema, type StaffRosterQuery } from '@dakly/contracts/staff-roster';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { StaffRosterService } from './staff-roster.service';
import type { StaffRequest } from './staff.guard';

@Controller('admin/staff')
@StaffAccess(true, ['super_admin'])
export class StaffRosterController {
  constructor(@Inject(StaffRosterService) private readonly roster: StaffRosterService) {}

  @Get()
  list(
    @Req() request: StaffRequest,
    @Query(new ZodValidationPipe(staffRosterQuerySchema)) query: StaffRosterQuery,
  ) {
    return this.roster.list(request.staff.id, query);
  }
}
