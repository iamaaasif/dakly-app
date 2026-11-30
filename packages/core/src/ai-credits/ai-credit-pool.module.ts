import { Module } from '@nestjs/common';

import { AiCreditLedgerRepository } from './ai-credit-ledger.repository';
import { AiCreditPoolService } from './ai-credit-pool.service';

// Kept apart from AiCreditsModule so usage can spend credits without loading payments.
@Module({
  providers: [AiCreditLedgerRepository, AiCreditPoolService],
  exports: [AiCreditPoolService],
})
export class AiCreditPoolModule {}
