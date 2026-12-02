import { Module } from '@nestjs/common';

import { AiCreditsModule } from './ai-credits.module';
import { ApplyAiTopUpPayment } from './jobs/apply-ai-top-up-payment.job';

@Module({ imports: [AiCreditsModule], providers: [ApplyAiTopUpPayment] })
export class AiCreditsJobsModule {}
