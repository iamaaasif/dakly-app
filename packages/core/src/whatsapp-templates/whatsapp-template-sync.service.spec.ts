import { describe, expect, it, vi } from 'vitest';

import type { Clock } from '../platform/clock';
import { AppError } from '../platform/errors/app-error';
import { WhatsAppTemplateSyncService } from './whatsapp-template-sync.service';
import type { WhatsAppTemplatesRepository } from './whatsapp-templates.repository';
import type { WhatsAppTemplatesService } from './whatsapp-templates.service';

function serviceWith(sync: () => Promise<unknown>, pages: string[][] = []) {
  const addBulk = vi.fn(async () => []);
  const repository = {
    storesWithWhatsApp: vi.fn(async () => pages.shift() ?? []),
  } as unknown as WhatsAppTemplatesRepository;
  const service = new WhatsAppTemplateSyncService(
    repository,
    { sync } as unknown as WhatsAppTemplatesService,
    { now: () => new Date('2026-12-01T12:00:00Z') } as Clock,
    { addBulk } as never,
  );
  return { service, addBulk };
}

describe('WhatsAppTemplateSyncService', () => {
  it('leaves a shop whose number or Meta call is refused for the next round', async () => {
    const refused = () =>
      Promise.reject(new AppError('CHANNEL_NOT_CONNECTED', { status: 409, message: 'no' }));

    await expect(serviceWith(refused).service.syncStore('store')).resolves.toBeUndefined();
  });

  it('retries a failure it does not understand', async () => {
    const broken = () => Promise.reject(new Error('database down'));

    await expect(serviceWith(broken).service.syncStore('store')).rejects.toThrow('database down');
  });

  it('queues one sync per store, once for each six-hour slot', async () => {
    const { service, addBulk } = serviceWith(async () => undefined, [['s1', 's2'], ['s3']]);

    await service.enqueueAll();

    const queued = addBulk.mock.calls.flatMap(
      ([jobs]) => jobs as unknown as { data: { storeId: string }; opts: { jobId: string } }[],
    );
    expect(queued.map((job) => job.data.storeId)).toEqual(['s1', 's2', 's3']);
    expect(new Set(queued.map((job) => job.opts.jobId)).size).toBe(3);
  });
});
