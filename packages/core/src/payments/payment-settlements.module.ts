import { Module } from '@nestjs/common';

import { PaymentSettlementsRepository } from './payment-settlements.repository';
import { PaymentSettlementsService } from './payment-settlements.service';

@Module({
  providers: [PaymentSettlementsRepository, PaymentSettlementsService],
  exports: [PaymentSettlementsRepository, PaymentSettlementsService],
})
export class PaymentSettlementsModule {}
