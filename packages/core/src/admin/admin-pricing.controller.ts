import { Controller, Get, Inject } from '@nestjs/common';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { AdminPricingService } from './admin-pricing.service';
import { planViewRoles } from './support-roles';

@Controller('admin/pricing')
export class AdminPricingController {
  constructor(@Inject(AdminPricingService) private readonly pricing: AdminPricingService) {}

  @Get()
  @StaffAccess(true, planViewRoles)
  read(): AdminPricing {
    return this.pricing.read();
  }
}
