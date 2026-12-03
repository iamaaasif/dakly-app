import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { ImportsService } from '../imports.service';
import { PosImportsService } from '../pos-imports.service';
import { ProductImportsService } from '../product-imports.service';

export const FAIL_STUCK_IMPORTS = 'fail-stuck-imports';

// A scheduled sweep over every store, so the payload has no store.
const payload = z.strictObject({});
@HandlesJob({ queue: QUEUES.bulk, name: FAIL_STUCK_IMPORTS })
export class FailStuckImportsJob implements JobHandler {
  constructor(
    @Inject(ImportsService) private readonly importsService: ImportsService,
    @Inject(PosImportsService) private readonly posImports: PosImportsService,
    @Inject(ProductImportsService) private readonly productImports: ProductImportsService,
  ) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.importsService.sweepStuckImports();
    await this.posImports.sweepStuckImports();
    await this.productImports.sweepStuckImports();
  }
}
