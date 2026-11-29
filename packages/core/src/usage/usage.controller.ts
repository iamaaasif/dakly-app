import { Controller, Get, Inject } from '@nestjs/common';

import type { AiUsage } from '@dakly/contracts/billing';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { UsageService } from './usage.service';

@Controller('billing/usage')
export class UsageController {
  constructor(@Inject(UsageService) private readonly usage: UsageService) {}

  @Get()
  @RequirePermission('billing.view')
  current(@CurrentStore() storeId: string): Promise<AiUsage> {
    return this.usage.aiUsage(storeId);
  }
}
