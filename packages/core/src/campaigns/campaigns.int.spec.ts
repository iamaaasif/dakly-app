import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { campaignListQuerySchema, createCampaignSchema } from '@dakly/contracts/campaigns';
import type { StoreAccess } from '@dakly/contracts/team';
import { createDatabase } from '@dakly/db/client';

import { DatabaseModule } from '../platform/database/database.module';
import * as smsAvailability from '../sms/sms.service';
import { CampaignDuplicateService } from './campaign-duplicate.service';
import { CampaignResultsService } from './campaign-results.service';
import { CampaignStatusCountsService } from './campaign-status-counts.service';
import { CampaignsModule } from './campaigns.module';
import { CampaignsService } from './campaigns.service';

class TestModule {}
Module({ imports: [DatabaseModule, CampaignsModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeId = randomUUID();
const userId = randomUUID();
const actor = { kind: 'user', userId } as const;
const owner = {
  access: {
    role: 'owner',
    areas: { campaigns: 'edit' },
    seeFullPhone: false,
    exportLists: false,
    refund: false,
  } satisfies StoreAccess,
  actor,
};
let app: INestApplicationContext;
let service: CampaignsService;
let results: CampaignResultsService;
let copies: CampaignDuplicateService;
let statuses: CampaignStatusCountsService;

async function withSmsAvailable<Result>(work: () => Promise<Result>) {
  const availability = vi
    .spyOn(smsAvailability, 'requireSmsAvailable')
    .mockImplementation(() => {});
  try {
    return await work();
  } finally {
    availability.mockRestore();
  }
}

function draft(name: string) {
  const input = createCampaignSchema.parse({ name, channel: 'sms' });
  return withSmsAvailable(() => service.create(storeId, input, actor));
}

describe('CampaignsService drafts (Postgres)', () => {
  beforeAll(async () => {
    await admin.pool.query(
      "insert into stores(id,name,time_zone) values($1,'রিনার দোকান','Asia/Karachi')",
      [storeId],
    );
    await admin.pool.query(
      "insert into users(id,name,email) values($1::uuid,'রিনা',$1::text || '@example.test')",
      [userId],
    );
    app = await NestFactory.createApplicationContext(TestModule, { logger: false });
    service = app.get(CampaignsService);
    results = app.get(CampaignResultsService);
    copies = app.get(CampaignDuplicateService);
    statuses = app.get(CampaignStatusCountsService);
  });

  afterAll(async () => {
    try {
      await app?.close();
      await admin.pool.query('delete from outbox_events where store_id=$1', [storeId]);
      await admin.pool.query('delete from campaigns where store_id=$1', [storeId]);
      await admin.pool.query('delete from contacts where store_id=$1', [storeId]);
      await admin.pool.query('delete from stores where id=$1', [storeId]);
      await admin.pool.query('delete from users where id=$1', [userId]);
    } finally {
      await admin.pool.end();
    }
  });

  it('saves a draft with an empty message and lists the newest first, a page at a time', async () => {
    const first = await draft('শীতের অফার');
    const second = await draft('ঈদের অফার');
    expect(first).toMatchObject({
      status: 'draft',
      channel: 'sms',
      goal: null,
      content: { text: '' },
      includeSegmentIds: [],
      scheduledFor: null,
    });
    const page = await service.list(storeId, { limit: 1 });
    expect(page.items.map((item) => item.id)).toEqual([second.id]);
    const next = await service.list(storeId, { limit: 1, cursor: page.nextCursor! });
    expect(next.items.map((item) => item.id)).toEqual([first.id]);
  });

  it('pages by creation time down to the microsecond and breaks ties by descending id', async () => {
    const suffix = randomUUID().slice(8);
    const newest = `10000000${suffix}`;
    const lowerTie = `20000000${suffix}`;
    const higherTie = `30000000${suffix}`;
    await admin.pool.query(
      `insert into campaigns(id, store_id, name, channel, content, created_at)
       values ($1, $4, 'নববর্ষের অফার', 'sms', '{}', '2026-04-14T00:00:00.000002Z'),
              ($2, $4, 'নববর্ষের অফার', 'sms', '{}', '2026-04-14T00:00:00.000001Z'),
              ($3, $4, 'নববর্ষের অফার', 'sms', '{}', '2026-04-14T00:00:00.000001Z')`,
      [newest, lowerTie, higherTie, storeId],
    );

    const query = { limit: 1, search: 'নববর্ষের অফার' };
    const first = await service.list(storeId, query);
    expect(first.items.map(({ id }) => id)).toEqual([newest]);
    expect(first.nextCursor).toBe(newest);
    const second = await service.list(storeId, { ...query, cursor: newest });
    expect(second.items.map(({ id }) => id)).toEqual([higherTie]);
    expect(second.nextCursor).toBe(higherTie);
    const third = await service.list(storeId, { ...query, cursor: higherTie });
    expect(third.items.map(({ id }) => id)).toEqual([lowerTie]);
    expect(third.nextCursor).toBeNull();
  });

  it('filters names literally, includes both calendar dates in the store time zone', async () => {
    const matching = await draft('VIP 20%');
    const earlier = await draft('VIP 20% earlier');
    const later = await draft('VIP 20% later');
    const wildcard = await draft('VIP 200');
    const otherStatus = await draft('VIP 20% sent');
    await admin.pool.query('update campaigns set created_at=$1 where id=any($2::uuid[])', [
      '2026-11-17T19:00:00.000Z',
      [matching.id, wildcard.id, otherStatus.id],
    ]);
    await admin.pool.query('update campaigns set created_at=$1 where id=$2', [
      '2026-11-17T18:59:59.999Z',
      earlier.id,
    ]);
    await admin.pool.query('update campaigns set created_at=$1 where id=$2', [
      '2026-11-18T19:00:00.000Z',
      later.id,
    ]);
    await admin.pool.query("update campaigns set status='sent' where id=$1", [otherStatus.id]);

    const query = campaignListQuerySchema.parse({
      search: 'vip 20%',
      status: 'draft',
      channel: 'sms',
      createdFrom: '2026-11-18',
      createdThrough: '2026-11-18',
    });
    const result = await service.list(storeId, query);
    expect(result.items.map(({ id }) => id)).toEqual([matching.id]);
    expect(result.nextCursor).toBeNull();
    expect((await service.list(storeId, { ...query, channel: 'whatsapp' })).items).toEqual([]);
  });

  it('names the member who last changed a campaign, and counts campaigns by status', async () => {
    const mine = await draft('Tally one');
    const sent = await draft('Tally two');
    await admin.pool.query("update campaigns set status='sent' where id=$1", [sent.id]);
    await service.changeDraft(storeId, mine.id, { name: 'Tally one, renamed' }, actor);

    const { items } = await service.list(storeId, { limit: 100, search: 'Tally one' });
    expect(items.map(({ updatedByName }) => updatedByName)).toEqual(['রিনা']);

    const counts = await statuses.counts(storeId, { search: 'Tally' });
    expect(counts).toMatchObject({ all: 2, draft: 1, sent: 1, paused: 0, cancelled: 0 });
    // The status filter is not part of the counts, but the channel is.
    expect(await statuses.counts(storeId, { search: 'Tally', channel: 'whatsapp' })).toMatchObject({
      all: 0,
    });
  });

  it('changes only the fields sent', async () => {
    const campaign = await draft('ফিরে আসুন');
    const segmentId = randomUUID();
    const changed = await service.changeDraft(
      storeId,
      campaign.id,
      { content: { text: 'আপনার জন্য ১৫% ছাড়' }, includeSegmentIds: [segmentId] },
      actor,
    );
    expect(changed).toMatchObject({
      name: 'ফিরে আসুন',
      content: { text: 'আপনার জন্য ১৫% ছাড়' },
      includeSegmentIds: [segmentId],
    });
    const scheduled = await service.changeDraft(
      storeId,
      campaign.id,
      { scheduledFor: '2026-11-20T13:30:00.000Z' },
      actor,
    );
    expect(scheduled).toMatchObject({
      scheduledFor: '2026-11-20T13:30:00.000Z',
      content: { text: 'আপনার জন্য ১৫% ছাড়' },
    });
  });

  it('refuses to change or delete a campaign that is no longer a draft', async () => {
    const campaign = await draft('ভিআইপি অফার');
    await admin.pool.query("update campaigns set status='scheduled' where id=$1", [campaign.id]);
    await expect(
      service.changeDraft(storeId, campaign.id, { name: 'নতুন নাম' }, actor),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_DRAFT' });
    await expect(service.removeDraft(storeId, campaign.id, actor)).rejects.toMatchObject({
      code: 'CAMPAIGN_NOT_DRAFT',
    });
    expect(await service.get(storeId, campaign.id)).toMatchObject({
      name: 'ভিআইপি অফার',
      status: 'scheduled',
    });
  });

  it('deletes a draft and then reports it missing', async () => {
    const campaign = await draft('পুরনো খসড়া');
    await service.removeDraft(storeId, campaign.id, actor);
    await expect(service.get(storeId, campaign.id)).rejects.toMatchObject({
      code: 'CAMPAIGN_NOT_FOUND',
    });
    await expect(
      service.changeDraft(storeId, campaign.id, { name: 'আবার' }, actor),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_FOUND' });
  });

  it('reads results of an unsent campaign, and reports a campaign of another shop missing', async () => {
    const campaign = await draft('ফলাফল');
    expect(await results.results(storeId, campaign.id)).toEqual({
      costPoisha: '0',
      returnPerTaka: null,
      attributionWindowDays: expect.any(Number),
      resultsFinalAt: null,
      failureReasons: [],
      smsFallbackCount: 0,
      optedOutCount: 0,
    });
    expect(
      await results.customers(storeId, campaign.id, { outcome: 'ordered', limit: 25 }),
    ).toEqual({ items: [], nextCursor: null });
    const otherStoreId = randomUUID();
    await expect(results.results(otherStoreId, campaign.id)).rejects.toMatchObject({
      code: 'CAMPAIGN_NOT_FOUND',
    });
    await expect(
      results.customers(otherStoreId, campaign.id, { outcome: 'failed', limit: 25 }),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_FOUND' });
  });

  it('duplicates any campaign into a fresh draft, and reports a campaign of another shop missing', async () => {
    const source = await draft('ঈদের অফার');
    await service.changeDraft(
      storeId,
      source.id,
      { content: { text: 'ঈদে ২০% ছাড়' }, goal: 'seasonal' },
      actor,
    );
    const copy = await withSmsAvailable(() => copies.duplicate(storeId, source.id, actor));
    expect(copy).toMatchObject({
      name: 'Copy of ঈদের অফার',
      goal: 'seasonal',
      status: 'draft',
      channel: 'sms',
      content: { text: 'ঈদে ২০% ছাড়' },
      scheduledFor: null,
      counts: { sent: 0 },
    });
    expect(copy.id).not.toBe(source.id);
    await expect(copies.duplicate(randomUUID(), source.id, actor)).rejects.toMatchObject({
      code: 'CAMPAIGN_NOT_FOUND',
    });
  });

  it('refuses to create or approve an SMS campaign in release 1', async () => {
    const input = createCampaignSchema.parse({
      name: 'বর্ষার নতুন অফার',
      channel: 'sms',
      content: { text: 'নতুন শাড়ি এসেছে' },
      audienceAll: true,
    });
    await expect(service.create(storeId, input, actor)).rejects.toMatchObject({
      code: 'SMS_COMING_SOON',
      status: 409,
    });
    const { rows: created } = await admin.pool.query(
      'select id from campaigns where store_id=$1 and name=$2',
      [storeId, input.name],
    );
    expect(created).toEqual([]);

    const savedId = randomUUID();
    await admin.pool.query(
      "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'সুমি','01712345678','manual','customer')",
      [randomUUID(), storeId],
    );
    await admin.pool.query(
      "insert into campaigns(id,store_id,name,channel,content,audience_all) values($1,$2,$3,'sms',$4,true)",
      [savedId, storeId, input.name, input.content],
    );
    await expect(service.approve(storeId, savedId, owner)).rejects.toMatchObject({
      code: 'SMS_COMING_SOON',
      status: 409,
    });
    expect(await service.get(storeId, savedId)).toMatchObject({ status: 'draft', approval: null });
    const { rows: queued } = await admin.pool.query(
      "select id from outbox_events where store_id=$1 and type='campaign.approval_started'",
      [storeId],
    );
    expect(queued).toEqual([]);
  });
});
