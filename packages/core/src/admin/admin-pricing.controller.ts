import { Body, Controller, Get, Inject, Param, Put, Req } from '@nestjs/common';

import {
  updateAiCreditPackPriceSchema,
  type AdminPricing,
  type UpdateAiCreditPackPriceInput,
} from '@dakly/contracts/admin-pricing';
import type { AiCreditPack } from '@dakly/contracts/ai-credits';

import { AiCreditsService } from '../ai-credits/ai-credits.service';
import { newId } from '../platform/database/new-id';
import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AdminPricingService } from './admin-pricing.service';
import type { StaffRequest } from './staff.guard';
import { planEditRoles, planViewRoles } from './support-roles';

@Controller('admin/pricing')
export class AdminPricingController {
  constructor(
    @Inject(AdminPricingService) private readonly pricing: AdminPricingService,
    @Inject(AiCreditsService) private readonly credits: AiCreditsService,
  ) {}

  @Get()
  @StaffAccess(true, planViewRoles)
  read(): Promise<AdminPricing> {
    return this.pricing.read();
  }

  @Put('packs/:packId')
  @StaffAccess(true, planEditRoles)
  updatePack(
    @Req() request: StaffRequest,
    @Param('packId') packId: string,
    @Body(new ZodValidationPipe(updateAiCreditPackPriceSchema))
    change: UpdateAiCreditPackPriceInput,
  ): Promise<AiCreditPack> {
    return this.credits.updatePackPrice({
      auditId: newId(),
      staffUserId: request.staff.id,
      packId,
      change,
      ip: request.ip,
    });
  }
}
