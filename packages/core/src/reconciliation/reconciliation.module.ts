import { Module } from '@nestjs/common';

import { PaymentSettlementsModule } from '../payments/payment-settlements.module';
import { ClockModule } from '../platform/clock.module';
import { ReconciliationRepository } from './reconciliation.repository';
import { ReconciliationService } from './reconciliation.service';

@Module({
  imports: [ClockModule, PaymentSettlementsModule],
  providers: [ReconciliationRepository, ReconciliationService],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
