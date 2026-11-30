import { Inject, Injectable } from '@nestjs/common';

import type { AiChatReportRange } from './ai-chat-report.repository';
import { AiVersionReportRepository } from './ai-version-report.repository';

@Injectable()
export class AiVersionReportService {
  constructor(
    @Inject(AiVersionReportRepository) private readonly repository: AiVersionReportRepository,
  ) {}

  versions(storeId: string, range: AiChatReportRange) {
    return this.repository.read(storeId, range);
  }
}
