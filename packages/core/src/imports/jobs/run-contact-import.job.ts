import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { importStartedEventSchema } from '@dakly/contracts/events/contacts';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { ImportsService } from '../imports.service';
import { PosImportsService } from '../pos-imports.service';

// Customer and POS CSV imports share an event. Each runner only claims its own import kind.
@HandlesEvent('import.started', { queue: QUEUES.bulk })
export class RunContactImport implements JobHandler {
  constructor(
    @Inject(ImportsService) private readonly importsService: ImportsService,
    @Inject(PosImportsService) private readonly posImports: PosImportsService,
  ) {}

  async handle(data: unknown) {
    const { storeId, payload } = importStartedEventSchema.extend({ id: z.uuid() }).parse(data);
    await this.importsService.runCustomerImport(storeId, payload.importId);
    await this.posImports.run(storeId, payload.importId);
  }
}
