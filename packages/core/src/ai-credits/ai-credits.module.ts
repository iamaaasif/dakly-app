import { Module } from '@nestjs/common';

import { StaffAlertsModule } from '../admin/staff-alerts.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { PaymentsModule } from '../payments/payments.module';
import { ClockModule } from '../platform/clock.module';
import { AiCreditPackPricesRepository } from './ai-credit-pack-prices.repository';
import { AiCreditPoolModule } from './ai-credit-pool.module';
import { AiCreditsController } from './ai-credits.controller';
import { AiCreditsRepository } from './ai-credits.repository';
import { AiCreditsService } from './ai-credits.service';

@Module({
  imports: [AiCreditPoolModule, ClockModule, InvoicesModule, PaymentsModule, StaffAlertsModule],
  controllers: [AiCreditsController],
  providers: [AiCreditPackPricesRepository, AiCreditsRepository, AiCreditsService],
  exports: [AiCreditsService],
})
export class AiCreditsModule {}
