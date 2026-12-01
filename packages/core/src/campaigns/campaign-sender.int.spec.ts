import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { BullModule } from '@nestjs/bullmq';
import { Logger, Module } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { ValkeyClient } from '../platform/cache/valkey-client';
import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { DatabaseModule } from '../platform/database/database.module';
import { ErrorReporter } from '../platform/logging/error-reporter';
import { runWithJobContext } from '../platform/logging/job-context';
import { toRedisConnection } from '../platform/queue/redis-connection';
import { DAY_MS } from '../platform/time';
import { CampaignSendingRepository } from './campaign-sending.repository';
import { CampaignSweepService } from './campaign-sweep.service';
import { CampaignTemplatePauseService } from './campaign-template-pause.service';
import { CampaignsModule } from './campaigns.module';

class TestModule {}
Module({
  imports: [
    DatabaseModule,
    CampaignsModule.forWorker(),
    BullModule.forRoot({
      connection: toRedisConnection(loadEnv().REDIS_URL),
      prefix: `${loadEnv().QUEUE_PREFIX}-campaign-sweep-${randomUUID()}`,
    }),
  ],
})(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeId = randomUUID();
const sendAt = new Date('2026-11-18T06:00:00Z');
let app: INestApplicationContext;
let sweeper: CampaignSweepService;
let clockNow: Date;

async function campaignRow(campaignId: string) {
  const { rows } = await admin.pool.query('select status, started_at from campaigns where id=$1', [
    campaignId,
  ]);
  return rows[0] as { status: string; started_at: Date | null };
}

describe('Campaign sweep (Postgres)', () => {
  beforeAll(async () => {
    await admin.pool.query("insert into stores(id,name) values($1,'সুমির দোকান')", [storeId]);
    app = await NestFactory.createApplicationContext(TestModule, { logger: false });
    sweeper = app.get(CampaignSweepService);
    vi.spyOn(app.get(Clock), 'now').mockImplementation(() => clockNow);
  });

  beforeEach(async () => {
    await app.get(ValkeyClient).connection.del('campaign-start:store');
  });

  afterAll(async () => {
    try {
      await app?.close();
      await admin.pool.query('delete from campaigns where store_id=$1', [storeId]);
      await admin.pool.query('delete from stores where id=$1', [storeId]);
    } finally {
      await admin.pool.end();
    }
  });

  it('starts a scheduled campaign once its time has come', async () => {
    const id = randomUUID();
    await admin.pool.query(
      `insert into campaigns(id,store_id,name,channel,content,status,scheduled_for,approved_at)
       values($1,$2,'নতুন কালেকশন','sms','{"text":"নতুন"}','scheduled',$3,now())`,
      [id, storeId, sendAt],
    );

    clockNow = new Date(sendAt.getTime() - 60 * 1000);
    await sweeper.startDue();
    expect(await campaignRow(id)).toEqual({ status: 'scheduled', started_at: null });

    clockNow = sendAt;
    await sweeper.startDue();
    expect(await campaignRow(id)).toEqual({ status: 'sending', started_at: sendAt });
  });

  describe('a campaign paused for its WhatsApp template', () => {
    const connectionId = randomUUID();
    const templateId = randomUUID();

    beforeAll(async () => {
      await admin.pool.query(
        "insert into channel_connections(id,store_id,kind,external_account_id,display_name) values($1::uuid,$2,'whatsapp',$1::text,'রিনার নম্বর')",
        [connectionId, storeId],
      );
      await admin.pool.query(
        `insert into whatsapp_templates(id,store_id,channel_connection_id,name,language,category,components,status)
         values($1,$2,$3,'offer','bn','marketing','{}','rejected')`,
        [templateId, storeId, connectionId],
      );
    });

    afterAll(async () => {
      await admin.pool.query('delete from campaigns where whatsapp_template_id=$1', [templateId]);
      await admin.pool.query('delete from whatsapp_templates where id=$1', [templateId]);
      await admin.pool.query('delete from channel_connections where id=$1', [connectionId]);
    });

    async function pausedCampaign(reason: string) {
      const id = randomUUID();
      await admin.pool.query(
        `insert into campaigns(id,store_id,name,channel,channel_connection_id,whatsapp_template_id,content,status,pause_reason,approved_at)
         values($1,$2,'অফার','whatsapp',$3,$4,'{"variables":[]}','paused',$5,now())`,
        [id, storeId, connectionId, templateId, reason],
      );
      return id;
    }

    it('pauses a sending campaign with the reason and leaves one that is not sending', async () => {
      const sending = await pausedCampaign('manual');
      const draft = randomUUID();
      await admin.pool.query(
        "update campaigns set status='sending', pause_reason=null where id=$1",
        [sending],
      );
      await admin.pool.query(
        "insert into campaigns(id,store_id,name,channel,content) values($1,$2,'খসড়া','sms','{}')",
        [draft, storeId],
      );
      const pauser = app.get(CampaignTemplatePauseService);

      await pauser.pause(storeId, sending, 'template_rejected');
      await pauser.pause(storeId, draft, 'template_rejected');

      const { rows } = await admin.pool.query(
        'select id, status, pause_reason from campaigns where id = any($1::uuid[])',
        [[sending, draft]],
      );
      expect(rows.find((row) => row.id === sending)).toMatchObject({
        status: 'paused',
        pause_reason: 'template_rejected',
      });
      expect(rows.find((row) => row.id === draft)).toMatchObject({ status: 'draft' });
      await admin.pool.query('delete from campaigns where id=$1', [draft]);
    });

    it('stays paused until Meta approves the template, then sends again', async () => {
      const id = await pausedCampaign('template_rejected');
      clockNow = sendAt;
      await sweeper.startDue();
      expect(await campaignRow(id)).toMatchObject({ status: 'paused' });

      await admin.pool.query("update whatsapp_templates set status='approved' where id=$1", [
        templateId,
      ]);
      await sweeper.startDue();
      expect(await campaignRow(id)).toMatchObject({ status: 'sending' });
      const { rows } = await admin.pool.query('select pause_reason from campaigns where id=$1', [
        id,
      ]);
      expect(rows[0]).toEqual({ pause_reason: null });
    });

    it('keeps a quality pause while the template is rated red and leaves manual pauses alone', async () => {
      const quality = await pausedCampaign('whatsapp_quality');
      const manual = await pausedCampaign('manual');
      await admin.pool.query("update whatsapp_templates set quality_rating='red' where id=$1", [
        templateId,
      ]);
      await sweeper.startDue();
      expect(await campaignRow(quality)).toMatchObject({ status: 'paused' });

      await admin.pool.query("update whatsapp_templates set quality_rating='green' where id=$1", [
        templateId,
      ]);
      await sweeper.startDue();
      expect(await campaignRow(quality)).toMatchObject({ status: 'sending' });
      expect(await campaignRow(manual)).toMatchObject({ status: 'paused' });
    });
  });

  it('continues and advances the store cursor when one store fails', async () => {
    const store = randomUUID();
    const [first, next] = [storeId, store].sort() as [string, string];
    const [failing, healthy] = [randomUUID(), randomUUID()];
    await admin.pool.query("insert into stores(id,name) values($1,'নতুন দোকান')", [store]);
    const start = CampaignSendingRepository.prototype.startDueInStore;
    const failFirst = vi
      .spyOn(CampaignSendingRepository.prototype, 'startDueInStore')
      .mockImplementation(async function (this: CampaignSendingRepository, ...args) {
        if (args[0] === first) throw new Error('database unavailable');
        return start.apply(this, args);
      });
    const quiet = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const report = vi
      .spyOn(app.get(ErrorReporter), 'reportJob')
      .mockImplementation(() => undefined);
    const connection = app.get(ValkeyClient).connection;
    try {
      await admin.pool.query(
        `insert into campaigns(id,store_id,name,channel,content,status,scheduled_for,approved_at)
         values($1,$2,'নতুন কালেকশন','sms','{"text":"নতুন"}','scheduled',$5,$5),
               ($3,$4,'নতুন কালেকশন','sms','{"text":"নতুন"}','scheduled',$5,$5)`,
        [failing, first, healthy, next, sendAt],
      );
      clockNow = sendAt;

      await runWithJobContext(() => sweeper.startDue(), 'sweep-job-1');

      expect(report).toHaveBeenCalledOnce();
      expect(report).toHaveBeenCalledWith(
        expect.objectContaining({ errorClass: 'Error' }),
        'sweep-job-1',
      );
      expect(await campaignRow(failing)).toMatchObject({ status: 'scheduled' });
      expect(await campaignRow(healthy)).toMatchObject({ status: 'sending' });
      expect(await connection.get('campaign-start:store')).toBe(next);
    } finally {
      failFirst.mockRestore();
      quiet.mockRestore();
      report.mockRestore();
      await admin.pool.query('delete from campaigns where id in ($1,$2)', [failing, healthy]);
      await admin.pool.query('delete from stores where id=$1', [store]);
    }
  });

  it('includes the nil store only on the first page', async () => {
    const nil = '00000000-0000-0000-0000-000000000000';
    await admin.pool.query("insert into stores(id,name) values($1,'নতুন দোকান')", [nil]);
    try {
      await admin.pool.query(
        `insert into campaigns(id,store_id,name,channel,content,status,scheduled_for,approved_at)
         values($1,$2,'নতুন প্রচারণা','sms','{"text":"নতুন"}','scheduled',$3,$3)`,
        [randomUUID(), nil, sendAt],
      );
      const repository = app.get(CampaignSendingRepository);
      expect(await repository.listDueStores(sendAt, null, 1)).toEqual([nil]);
      expect(await repository.listDueStores(sendAt, nil, 1)).not.toContain(nil);
    } finally {
      await admin.pool.query('delete from campaigns where store_id=$1', [nil]);
      await admin.pool.query('delete from stores where id=$1', [nil]);
    }
  });

  it('starts another store’s campaign while the first due row is locked', async () => {
    const store = randomUUID();
    const [locked, sameStore, other] = [randomUUID(), randomUUID(), randomUUID()];
    await admin.pool.query("insert into stores(id,name) values($1,'নতুন দোকান')", [store]);
    const blocker = await admin.pool.connect();
    let sweep: Promise<void> | undefined;
    try {
      for (const [id, owner] of [
        [locked, storeId],
        [sameStore, storeId],
        [other, store],
      ]) {
        await admin.pool.query(
          `insert into campaigns(id,store_id,name,channel,content,status,scheduled_for,approved_at)
           values($1,$2,'নতুন কালেকশন','sms','{"text":"নতুন"}','scheduled',$3,$3)`,
          [id, owner, sendAt],
        );
      }
      await blocker.query('begin');
      await blocker.query('select id from campaigns where id=$1 for update', [locked]);
      vi.spyOn(app.get(CampaignSendingRepository), 'listDueStores').mockResolvedValueOnce([
        storeId,
        store,
      ]);
      clockNow = sendAt;
      sweep = sweeper.startDue();
      await expect.poll(() => campaignRow(other)).toMatchObject({ status: 'sending' });
      expect(await campaignRow(sameStore)).toMatchObject({ status: 'sending' });
      expect(await campaignRow(locked)).toMatchObject({ status: 'scheduled' });
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await sweep;
      vi.mocked(app.get(CampaignSendingRepository).listDueStores).mockRestore();
      await admin.pool.query('delete from campaigns where id=any($1::uuid[])', [
        [locked, sameStore, other],
      ]);
      await admin.pool.query('delete from stores where id=$1', [store]);
    }
  });

  it('starts up to 100 due campaigns per store in one sweep', async () => {
    const store = randomUUID();
    await admin.pool.query("insert into stores(id,name) values($1,'আরেকটি দোকান')", [store]);
    const backlog = Array.from({ length: 103 }, () => randomUUID());
    const outsideBacklog = randomUUID();
    try {
      for (const [owner, ids] of [
        [storeId, backlog],
        [store, [outsideBacklog]],
      ] as const) {
        await admin.pool.query(
          `insert into campaigns(id,store_id,name,channel,content,status,scheduled_for,approved_at)
           select id,$1,'নতুন কালেকশন','sms','{"text":"নতুন"}','scheduled',$2,$2
           from unnest($3::uuid[]) as id`,
          [owner, sendAt, ids],
        );
      }
      const repository = app.get(CampaignSendingRepository);
      const selected = await repository.listDueStores(sendAt, null, 2);
      expect(selected).toEqual([storeId, store].sort());
      expect(selected).toContain(store);
      const [first] = await repository.listDueStores(sendAt, null, 1);
      const [next] = await repository.listDueStores(sendAt, first!, 1);
      expect([first, next]).toEqual(selected);
      clockNow = sendAt;
      await sweeper.startDue();
      const { rows } = await admin.pool.query(
        `select count(*) filter (where status='sending')::int as sending,
                count(*) filter (where status='scheduled')::int as scheduled
         from campaigns where id=any($1::uuid[])`,
        [backlog],
      );
      expect(rows).toEqual([{ sending: 100, scheduled: 3 }]);
      expect(await campaignRow(outsideBacklog)).toMatchObject({ status: 'sending' });
      await sweeper.startDue();
      const remaining = await admin.pool.query(
        "select count(*)::int as count from campaigns where id=any($1::uuid[]) and status='scheduled'",
        [backlog],
      );
      expect(remaining.rows).toEqual([{ count: 0 }]);
    } finally {
      await admin.pool.query('delete from campaigns where id=any($1::uuid[])', [
        [...backlog, outsideBacklog],
      ]);
      await admin.pool.query('delete from stores where id=$1', [store]);
    }
  });

  it('passes future-only stores without spending the due-store page limit', async () => {
    const stores = Array.from({ length: 4 }, (_, i) => `00000000-0000-4000-8000-00000000020${i}`);
    const nextDay = new Date(sendAt.getTime() + DAY_MS);
    const [firstDue, nextDue] = [stores[1]!, stores[3]!];
    try {
      await admin.pool.query(
        "insert into stores(id,name) select id,'নতুন দোকান' from unnest($1::uuid[]) as id",
        [stores],
      );
      await admin.pool.query(
        `insert into campaigns(id,store_id,name,channel,content,status,scheduled_for,approved_at)
         select gen_random_uuid(),store_id,'নতুন প্রচারণা','sms','{"text":"নতুন"}',
                'scheduled',scheduled_for,$3
         from unnest($1::uuid[],$2::timestamptz[]) as fixture(store_id,scheduled_for)`,
        [stores, [nextDay, sendAt, nextDay, sendAt], sendAt],
      );

      const repository = app.get(CampaignSendingRepository);
      expect(await repository.listDueStores(sendAt, null, 2)).toEqual([firstDue, nextDue]);
      expect(await repository.listDueStores(sendAt, firstDue, 1)).toEqual([nextDue]);
    } finally {
      await admin.pool.query('delete from campaigns where store_id=any($1::uuid[])', [stores]);
      await admin.pool.query('delete from stores where id=any($1::uuid[])', [stores]);
    }
  });
});
