import { Module } from '@nestjs/common';

import { StaffAlertsModule } from '../admin/staff-alerts.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { PaymentsModule } from '../payments/payments.module';
import { ClockModule } from '../platform/clock.module';
import { AiCreditLedgerRepository } from './ai-credit-ledger.repository';
import { AiCreditsController } from './ai-credits.controller';
import { AiCreditsRepository } from './ai-credits.repository';
import { AiCreditsService } from './ai-credits.service';

@Module({
  imports: [ClockModule, InvoicesModule, PaymentsModule, StaffAlertsModule],
  controllers: [AiCreditsController],
  providers: [AiCreditLedgerRepository, AiCreditsRepository, AiCreditsService],
  exports: [AiCreditsService],
})
export class AiCreditsModule {}
