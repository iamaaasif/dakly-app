import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { ClockModule } from '../platform/clock.module';
import { AiRegressionCasesController } from './ai-regression-cases.controller';
import { AiRegressionCasesRepository } from './ai-regression-cases.repository';
import { AiRegressionCasesService } from './ai-regression-cases.service';

@Module({
  imports: [AuditModule, ClockModule],
  providers: [AiRegressionCasesRepository, AiRegressionCasesService],
  controllers: [AiRegressionCasesController],
  exports: [AiRegressionCasesService],
})
export class AiRegressionCasesModule {}
