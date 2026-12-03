import { Inject, Injectable } from '@nestjs/common';

import type { ReconciliationLine } from '@dakly/contracts/admin-reconciliation';

import { PaymentSettlementsRepository } from './payment-settlements.repository';

@Injectable()
export class PaymentSettlementsService {
  constructor(
    @Inject(PaymentSettlementsRepository) private readonly repository: PaymentSettlementsRepository,
  ) {}

  confirmManually(
    storeId: string,
    paymentIntentId: string,
    line: Pick<ReconciliationLine, 'id' | 'gateway' | 'amountPoisha'>,
    now: Date,
  ): Promise<boolean> {
    return this.repository.confirmManually(storeId, paymentIntentId, line, now);
  }
}
