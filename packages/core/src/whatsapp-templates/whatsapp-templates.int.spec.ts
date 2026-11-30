import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { WhatsAppTemplatesRepository, type TemplateToSave } from './whatsapp-templates.repository';

const now = new Date('2026-11-30T06:00:00Z');

function template(overrides: Partial<TemplateToSave> = {}): TemplateToSave {
  return {
    metaTemplateId: randomUUID(),
    name: 'order_shipped',
    language: 'bn',
    category: 'utility',
    status: 'pending',
    rejectionReason: null,
    qualityRating: 'unknown',
    components: {
      headerText: null,
      hasMediaHeader: false,
      body: 'হ্যালো {{1}}, আপনার অর্ডার রওনা হয়েছে।',
      bodyExamples: ['রিনা'],
      footer: null,
      buttons: [],
    },
    ...overrides,
  };
}

describe('WhatsApp templates without RLS assistance', () => {
  const f = new OwnerIsolationFixture();
  const repository = new WhatsAppTemplatesRepository(f.tenant);
  const connectionA = randomUUID();
  const connectionB = randomUUID();

  beforeAll(async () => {
    await f.setup();
    for (const [id, storeId] of [
      [connectionA, f.a],
      [connectionB, f.b],
    ])
      await f.connection.pool.query(
        "insert into channel_connections (id, store_id, kind, external_account_id, display_name) values ($1::uuid, $2, 'whatsapp', $3, 'Shop')",
        [id, storeId, id],
      );
  });
  afterAll(async () => {
    try {
      await f.connection.pool.query(
        'delete from whatsapp_templates where store_id = any($1::uuid[])',
        [[f.a, f.b]],
      );
      await f.connection.pool.query('delete from channel_connections where id = any($1::uuid[])', [
        [connectionA, connectionB],
      ]);
    } finally {
      await f.close();
    }
  });

  it('keeps each store to its own templates', async () => {
    const first = await repository.save(f.a, connectionA, template(), now);
    const second = await repository.save(f.b, connectionB, template(), now);
    expect((await repository.list(f.a)).map(({ id }) => id)).toEqual([first.id]);
    expect((await repository.list(f.b)).map(({ id }) => id)).toEqual([second.id]);
    expect(await repository.find(f.b, first.id)).toBeUndefined();
    expect(
      await repository.updateAfterEdit(
        f.b,
        first.id,
        { category: 'marketing', components: template().components },
        now,
      ),
    ).toBeUndefined();
  });

  it('overwrites status from Meta and drops a template Meta no longer lists', async () => {
    const kept = template({ name: 'kept', metaTemplateId: 'meta-kept' });
    const gone = template({ name: 'gone', metaTemplateId: 'meta-gone' });
    await repository.replaceFromMeta(f.a, connectionA, [kept, gone], now);
    await repository.replaceFromMeta(
      f.a,
      connectionA,
      [{ ...kept, status: 'rejected', rejectionReason: 'SCAM' }],
      now,
    );
    const names = (await repository.list(f.a)).map(({ name }) => name);
    expect(names).not.toContain('gone');
    expect(await repository.list(f.a, 'rejected')).toEqual([
      expect.objectContaining({ name: 'kept', rejectionReason: 'SCAM' }),
    ]);
    // Store B's templates stay when store A syncs.
    expect(await repository.list(f.b)).toHaveLength(1);
  });

<<<<<<< HEAD
  it('puts an edited template back in review and clears the reason', async () => {
    const saved = await repository.save(
      f.a,
      connectionA,
      template({ name: 'to_fix', status: 'rejected', rejectionReason: 'INVALID_FORMAT' }),
      now,
    );
    const updated = await repository.updateAfterEdit(
      f.a,
      saved.id,
      { category: 'marketing', components: template().components },
      now,
    );
    expect(updated).toMatchObject({
      status: 'pending',
      rejectionReason: null,
      category: 'marketing',
    });
=======
  it('keeps a template a campaign uses and disables it when Meta drops it', async () => {
    const used = template({ name: 'used', metaTemplateId: 'meta-used' });
    await repository.replaceFromMeta(f.a, connectionA, [used], now);
    const [row] = await repository.list(f.a);
    const campaign = randomUUID();
    await f.connection.pool.query(
      "insert into campaigns (id, store_id, name, channel, channel_connection_id, whatsapp_template_id, content) values ($1, $2, 'Eid', 'whatsapp', $3, $4, '{}')",
      [campaign, f.a, connectionA, row?.id],
    );
    try {
      await repository.replaceFromMeta(f.a, connectionA, [], now);
      expect(await repository.list(f.a)).toEqual([
        expect.objectContaining({ name: 'used', status: 'disabled' }),
      ]);
    } finally {
      await f.connection.pool.query('delete from campaigns where id = $1', [campaign]);
    }
>>>>>>> feat/camp-1-whatsapp-templates-api
  });
});
