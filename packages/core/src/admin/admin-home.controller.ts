import { Controller, Get, Inject, Req } from '@nestjs/common';

import type { AdminHomeResponse } from '@dakly/contracts/admin-home';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { AdminHomeService } from './admin-home.service';
import type { StaffRequest } from './staff.guard';

@Controller('admin/home')
export class AdminHomeController {
  constructor(@Inject(AdminHomeService) private readonly home: AdminHomeService) {}

  @Get()
  @StaffAccess()
  dashboard(@Req() request: StaffRequest): Promise<AdminHomeResponse> {
    return this.home.dashboard(request.staff);
  }
}
