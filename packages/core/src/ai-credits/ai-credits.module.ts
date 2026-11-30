import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module';
import { ClockModule } from '../platform/clock.module';
import { AiCreditsController } from './ai-credits.controller';
import { AiCreditsRepository } from './ai-credits.repository';
import { AiCreditsService } from './ai-credits.service';

@Module({
  imports: [ClockModule, PaymentsModule],
  controllers: [AiCreditsController],
  providers: [AiCreditsRepository, AiCreditsService],
  exports: [AiCreditsService],
})
export class AiCreditsModule {}
