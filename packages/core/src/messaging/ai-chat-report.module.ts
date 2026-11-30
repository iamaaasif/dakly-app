import { Module } from '@nestjs/common';

import { ClockModule } from '../platform/clock.module';
import { AiChatReportRepository } from './ai-chat-report.repository';
import { AiChatReportService } from './ai-chat-report.service';
import { AiVersionReportRepository } from './ai-version-report.repository';
import { AiVersionReportService } from './ai-version-report.service';

@Module({
  imports: [ClockModule],
  providers: [
    AiChatReportRepository,
    AiChatReportService,
    AiVersionReportRepository,
    AiVersionReportService,
  ],
  exports: [AiChatReportService, AiVersionReportService],
})
export class AiChatReportModule {}
