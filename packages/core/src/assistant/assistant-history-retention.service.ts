import { Inject, Injectable, Logger } from '@nestjs/common';

import { StoresService } from '../stores/stores.service';
import { AssistantHistoryService } from './assistant-history.service';
import { assistantError } from './assistant.errors';

const STORE_PAGE_SIZE = 100;

@Injectable()
export class AssistantHistoryRetentionService {
  private readonly logger = new Logger(AssistantHistoryRetentionService.name);

  constructor(
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(AssistantHistoryService) private readonly history: AssistantHistoryService,
  ) {}

  async purgeExpired() {
    let after: string | null = null;
    let failed = false;
    for (;;) {
      const page = await this.stores.maintenanceStoreIds(after, STORE_PAGE_SIZE);
      for (const storeId of page) {
        try {
          await this.history.purgeExpired(storeId);
        } catch {
          failed = true;
          this.logger.error({ storeId }, 'Could not purge expired Ask Dakly history');
        }
      }
      if (page.length < STORE_PAGE_SIZE) break;
      after = page.at(-1) ?? null;
    }
    if (failed) throw assistantError('ASK_HISTORY_PURGE_FAILED');
  }
}
