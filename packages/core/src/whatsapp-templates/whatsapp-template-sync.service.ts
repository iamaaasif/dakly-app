import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { Clock } from '../platform/clock';
import { AppError } from '../platform/errors/app-error';
import { QUEUES } from '../platform/queue/queues';
import { HOUR_MS } from '../platform/time';
import { WhatsAppTemplatesRepository } from './whatsapp-templates.repository';
import { WhatsAppTemplatesService } from './whatsapp-templates.service';

export const SYNC_WHATSAPP_TEMPLATES = 'sync-whatsapp-templates';
const SYNC_EVERY_MS = 6 * HOUR_MS;

// The webhook is the fast path; this reads Meta again so a missed event, or a template made in
// Meta's own tools, still reaches the shop.
@Injectable()
export class WhatsAppTemplateSyncService {
  private readonly logger = new Logger(WhatsAppTemplateSyncService.name);

  constructor(
    @Inject(WhatsAppTemplatesRepository) private readonly repository: WhatsAppTemplatesRepository,
    @Inject(WhatsAppTemplatesService) private readonly templates: WhatsAppTemplatesService,
    @Inject(Clock) private readonly clock: Clock,
    @InjectQueue(QUEUES.sync) private readonly queue: Queue,
  ) {}

  async enqueueAll(): Promise<void> {
    const slot = Math.floor(this.clock.now().getTime() / SYNC_EVERY_MS);
    let after: string | null = null;
    for (;;) {
      const storeIds = await this.repository.storesWithWhatsApp(after);
      const last = storeIds.at(-1);
      if (!last) return;
      await this.queue.addBulk(
        storeIds.map((storeId) => ({
          name: SYNC_WHATSAPP_TEMPLATES,
          data: { storeId },
          opts: {
            jobId: `${SYNC_WHATSAPP_TEMPLATES}-${storeId}-${slot}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: { age: SYNC_EVERY_MS / 1000 },
            removeOnFail: 100,
          },
        })),
      );
      after = last;
    }
  }

  // A shop whose number is disconnected or whose Meta call is refused is left for the next round.
  async syncStore(storeId: string): Promise<void> {
    try {
      await this.templates.sync(storeId);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      this.logger.warn({ message: 'WhatsApp template sync skipped', storeId, code: error.code });
    }
  }
}
