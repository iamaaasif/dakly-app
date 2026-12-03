import type { INestApplicationContext } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { expect } from 'vitest';

import { ReconcilePaymentSettlementsJob } from '../src/payments/jobs/reconcile-payment-settlements.job';
import { SweepPaymentSettlementsJob } from '../src/payments/jobs/sweep-payment-settlements.job';
import { PaymentCallbacksRepository } from '../src/payments/payment-callbacks.repository';
import {
  PaymentJobsService,
  RECONCILE_PAYMENT_SETTLEMENTS,
} from '../src/payments/payment-jobs.service';
import { PaymentSettlementsRepository } from '../src/payments/payment-settlements.repository';
import { Clock } from '../src/platform/clock';
import { TenantDatabase } from '../src/platform/database/tenant-database';
import { StoresService } from '../src/stores/stores.service';

export async function nightlySettlementFeed(app: INestApplicationContext) {
  const enqueued: Parameters<Queue['addBulk']>[0] = [];
  const queue = {
    addBulk: (jobs: typeof enqueued) => {
      enqueued.push(...jobs);
    },
  } as unknown as Queue;
  const jobs = new PaymentJobsService(
    app.get(PaymentCallbacksRepository),
    new PaymentSettlementsRepository(app.get(TenantDatabase)),
    app.get(StoresService),
    app.get(Clock),
    queue,
  );
  await new SweepPaymentSettlementsJob(jobs).handle();
  const worker = new ReconcilePaymentSettlementsJob(jobs);
  return (storeId: string) => {
    const job = enqueued.find(
      ({ name, data }) => name === RECONCILE_PAYMENT_SETTLEMENTS && data.storeId === storeId,
    );
    expect(job).toBeDefined();
    return worker.handle(job?.data);
  };
}
