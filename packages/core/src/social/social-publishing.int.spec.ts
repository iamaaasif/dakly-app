import { randomUUID } from 'node:crypto';

import { Queue, Worker } from 'bullmq';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { ScheduledPostTarget } from '@dakly/contracts/social';
import { createDatabase } from '@dakly/db/client';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import { FakeMetaPublishingDriver } from '@dakly/providers/social/meta/fake-meta-publishing-driver';
import { MetaPublishingError } from '@dakly/providers/social/meta-publishing-driver';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import type { AuditService } from '../audit/audit.service';
import type { ChannelConnectionsService } from '../channels/channel-connections.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { loadEnv } from '../platform/config/env';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { StoreTransaction } from '../platform/database/store-transaction';
import type { OutboxService } from '../platform/outbox/outbox.service';
import { QUEUES } from '../platform/queue/queues';
import { toRedisConnection } from '../platform/queue/redis-connection';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../platform/time';
import type { StoresService } from '../stores/stores.service';
import { SocialPublishRecoveryRepository } from './social-publish-recovery.repository';
import { SocialPublishingQueueService } from './social-publishing-queue.service';
import { SocialPublishingService } from './social-publishing.service';
import { SocialRecoveryService } from './social-recovery.service';
import { SocialRescheduleRepository } from './social-reschedule.repository';
import { SocialRepository } from './social.repository';

describe('SocialPublishingService', () => {
  const fixture = new OwnerIsolationFixture();
  const application = createDatabase(process.env.DATABASE_URL!);
  const now = new Date('2026-11-20T06:00:00Z');
  const encryption = new EnvelopeEncryption(loadEnv().encryption);
  const queue = new Queue<ScheduledPostTarget>(QUEUES.outbound, {
    connection: toRedisConnection(process.env.REDIS_URL!),
    prefix: `social-tests-${randomUUID()}`,
  });

  beforeAll(() => fixture.setup());
  afterAll(async () => {
    await queue.obliterate({ force: true });
    await queue.close();
    await fixture.close();
    await application.pool.end();
  });

  function publishing(
    driver = new FakeMetaPublishingDriver(),
    expiresAt = new Date(now.getTime() + DAY_MS),
  ) {
    const clock = { now: vi.fn(() => now) };
    const secret = encryption.encrypt(
      { owner: 'store', storeId: fixture.a, purpose: 'channel-access-token' },
      Buffer.from('fake-page-token'),
    );
    const accounts = new Map<string, 'facebook_page' | 'instagram'>();
    const postingCredential = vi.fn(async (_storeId: string, channelConnectionId: string) => {
      const kind = accounts.get(channelConnectionId);
      return kind && { ...secret, expiresAt, kind, externalAccountId: channelConnectionId };
    });
    const recordRejectedToken = vi.fn(async (_storeId: string, channelConnectionId: string) => {
      accounts.delete(channelConnectionId);
    });
    const repository = new SocialRepository(fixture.tenant);
    const storage = {
      getObjectMetadata: vi.fn<FileStorageDriver['getObjectMetadata']>(async () => ({
        contentType: 'image/jpeg',
        sizeBytes: 42,
      })),
      createDownloadUrl: vi.fn(() => 'https://storage.test/photo.jpg'),
      readBytes: vi.fn<FileStorageDriver['readBytes']>(async () => ({
        kind: 'found',
        bytes: await jpeg(1080, 1080),
      })),
      writeBytes: vi.fn<FileStorageDriver['writeBytes']>(async () => {}),
    };
    const notify = vi.fn();
    const isActive = vi.fn(async () => true);
    const stores = { isActive, isWorkObsolete: async () => false } as unknown as StoresService;
    const publish = vi.fn();
    const record = vi.fn();
    const service = new SocialPublishingService(
      repository,
      { postingCredential, recordRejectedToken } as unknown as ChannelConnectionsService,
      storage,
      driver,
      encryption,
      new StoreTransaction(fixture.tenant),
      { record } as unknown as AuditService,
      { publish } as unknown as OutboxService,
      { notify } as unknown as NotificationsService,
      clock,
      stores,
    );
    const recovery = new SocialPublishRecoveryRepository(application.db);
    const scheduling = new SocialPublishingQueueService(
      repository,
      recovery,
      clock,
      service,
      queue,
    );
    return {
      service,
      scheduling,
      notify,
      accounts,
      publish,
      record,
      storage,
      postingCredential,
      recordRejectedToken,
      clock,
      isActive,
    };
  }

  async function setupTarget(
    accounts: Map<string, 'facebook_page' | 'instagram'>,
    kind: 'facebook_page' | 'instagram',
    postId: string,
    deadline = now,
  ) {
    const channel = randomUUID();
    const target = randomUUID();
    await fixture.connection.pool.query(
      "insert into channel_connections(id,store_id,kind,external_account_id,display_name) values($1::uuid,$2,$3,$1::text,'রিনার পেজ')",
      [channel, fixture.a, kind],
    );
    await fixture.connection.pool.query(
      "insert into post_targets (id,store_id,post_id,channel_connection_id,status,scheduled_for,caption_override) values($1,$2,$3,$4,'scheduled',$5,$6)",
      [
        target,
        fixture.a,
        postId,
        channel,
        deadline,
        kind === 'instagram' ? '' : 'Facebook caption',
      ],
    );
    accounts.set(channel, kind);
    return { postTargetId: target, scheduledFor: deadline.toISOString() };
  }

  async function post(firstComment: string | null = null) {
    const postId = randomUUID();
    const fileId = randomUUID();
    await fixture.connection.pool.query(
      "insert into files(id,store_id,purpose,object_key,content_type,size_bytes,status) values($1::uuid,$2,'post_media',$1::text,'image/jpeg',42,'ready')",
      [fileId, fixture.a],
    );
    await fixture.connection.pool.query(
      "insert into posts(id,store_id,caption,media_file_ids,created_by_user_id,first_comment) values($1,$2,'Common caption',$3,$4,$5)",
      [postId, fixture.a, [fileId], fixture.userA, firstComment],
    );
    return postId;
  }

  it('ignores every publish retry for a post retired at recovery', async () => {
    const driver = new FakeMetaPublishingDriver();
    const publishPost = vi.spyOn(driver, 'publishFacebook');
    const { service, accounts, clock } = publishing(driver);
    const id = await post();
    const target = await setupTarget(accounts, 'facebook_page', id);
    const publishAll = vi.fn();
    const recovery = new SocialRecoveryService(
      new SocialRescheduleRepository(fixture.tenant),
      clock,
      { publishAll } as unknown as OutboxService,
    );
    await new StoreTransaction(fixture.tenant).runLocked(fixture.a, () =>
      recovery.cancelBeforeRecovery(fixture.a),
    );

    await service.publishTarget(fixture.a, target, false);
    await service.publishTarget(fixture.a, target, true);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_STORE_INACTIVE',
    });
    expect(publishPost).not.toHaveBeenCalled();
    expect(publishAll.mock.calls.flat(2)).toContainEqual(
      expect.objectContaining({
        type: 'post.failed',
        payload: {
          postId: id,
          postTargetId: target.postTargetId,
          errorCode: 'POST_STORE_INACTIVE',
        },
      }),
    );
  });

  async function jpeg(width: number, height: number) {
    return sharp({ create: { width, height, channels: 3, background: 'white' } })
      .jpeg()
      .toBuffer();
  }

  it('sends an Instagram crop and keeps the original Facebook photo', async () => {
    const driver = new FakeMetaPublishingDriver();
    const facebook = vi.spyOn(driver, 'uploadFacebookPhotos');
    const instagram = vi.spyOn(driver, 'createInstagramContainer');
    vi.spyOn(driver, 'instagramContainerState').mockResolvedValueOnce('processing');
    const { service, accounts, storage, clock } = publishing(driver);
    const postId = await post();
    const page = await setupTarget(accounts, 'facebook_page', postId);
    const ig = await setupTarget(accounts, 'instagram', postId);
    await fixture.connection.pool.query(
      'update posts set instagram_photo_positions=jsonb_build_object(media_file_ids[1]::text, 100) where id=$1',
      [postId],
    );
    const widePhoto = await sharp(await jpeg(1280, 650))
      .composite([
        {
          input: { create: { width: 30, height: 650, channels: 3, background: 'black' } },
          left: 0,
          top: 0,
        },
      ])
      .jpeg()
      .toBuffer();
    storage.readBytes.mockResolvedValue({ kind: 'found', bytes: widePhoto });
    storage.createDownloadUrl.mockImplementation((key?: string) => `https://storage.test/${key}`);

    await service.publishTarget(fixture.a, page, true);
    await expect(service.publishTarget(fixture.a, ig, false)).rejects.toMatchObject({
      code: 'POST_CONTAINER_PROCESSING',
    });
    clock.now.mockReturnValue(new Date(now.getTime() + MINUTE_MS));
    storage.readBytes.mockRejectedValue(new Error('Storage unavailable during retry'));
    await service.publishTarget(fixture.a, ig, true);
    expect(await fixture.row('post_targets', ig.postTargetId)).toMatchObject({
      status: 'published',
    });

    const photos = facebook.mock.calls[0]?.[1];
    const [key, bytes] = storage.writeBytes.mock.calls[0] ?? [];
    expect(photos).toEqual([expect.stringMatching(/storage\.test\/[a-f0-9-]+$/)]);
    expect(key).toEqual(expect.stringContaining('/instagram-crops/'));
    const cropped = sharp(bytes);
    expect(await cropped.metadata()).toMatchObject({ width: 1241, height: 650 });
    const topLeft = await cropped
      .extract({ left: 0, top: 0, width: 1, height: 1 })
      .raw()
      .toBuffer();
    expect([...topLeft]).toEqual([255, 255, 255]);
    expect(instagram.mock.calls[0]?.[1].photoUrls).toEqual([`https://storage.test/${key}`]);
  });

  it('rejects PNG bytes declared as JPEG before creating an Instagram container', async () => {
    const driver = new FakeMetaPublishingDriver();
    const instagram = vi.spyOn(driver, 'createInstagramContainer');
    const { service, accounts, storage } = publishing(driver);
    const target = await setupTarget(accounts, 'instagram', await post());
    const png = await sharp({
      create: { width: 500, height: 500, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    storage.readBytes.mockResolvedValue({ kind: 'found', bytes: png });

    await service.publishTarget(fixture.a, target, true);

    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_INSTAGRAM_PHOTO_FORMAT',
    });
    expect(instagram).not.toHaveBeenCalled();
  });

  it('publishes Facebook while Instagram fails after three retries on the same post', async () => {
    const driver = new FakeMetaPublishingDriver();
    const facebook = vi.spyOn(driver, 'publishFacebook');
    const instagram = vi
      .spyOn(driver, 'publishInstagram')
      .mockRejectedValueOnce(new MetaPublishingError('retryable'))
      .mockRejectedValue(new MetaPublishingError('rejected'));
    const { service, accounts, publish, notify, clock } = publishing(driver);
    const postId = await post();
    const page = await setupTarget(accounts, 'facebook_page', postId);
    const ig = await setupTarget(accounts, 'instagram', postId);
    await service.publishTarget(fixture.a, page, false);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      clock.now.mockReturnValue(new Date(now.getTime() + attempt * 5 * MINUTE_MS));
      await expect(service.publishTarget(fixture.a, ig, false)).rejects.toThrow();
    }
    clock.now.mockReturnValue(new Date(now.getTime() + 15 * MINUTE_MS));
    await service.publishTarget(fixture.a, ig, true);
    expect(await fixture.row('post_targets', page.postTargetId)).toMatchObject({
      status: 'published',
      external_post_id: expect.stringContaining('fake-facebook'),
      attempts: 1,
    });
    const { next_metrics_at: firstRefresh } = await fixture.row('post_targets', page.postTargetId);
    expect(new Date(String(firstRefresh))).toEqual(new Date(now.getTime() + 6 * HOUR_MS));
    expect(await fixture.row('post_targets', ig.postTargetId)).toMatchObject({
      status: 'failed',
      attempts: 4,
    });
    expect(facebook).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: 'fake-page-token' }),
      expect.objectContaining({ caption: 'Facebook caption' }),
      expect.any(Array),
    );
    expect(instagram).toHaveBeenCalledTimes(4);
    expect(publish.mock.calls.map(([event]) => event.type)).toEqual([
      'post.published',
      'post.failed',
    ]);
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      fixture.a,
      expect.objectContaining({ category: 'fix_now', recipientPermission: 'social.edit' }),
    );
  });

  it('does not publish twice when Instagram accepted the post before its response was lost', async () => {
    const driver = new FakeMetaPublishingDriver();
    const performPublish = driver.publishInstagram.bind(driver);
    const publish = vi
      .spyOn(driver, 'publishInstagram')
      .mockImplementationOnce(async (account, container) => {
        await performPublish(account, container);
        throw new MetaPublishingError('unavailable');
      });
    const create = vi.spyOn(driver, 'createInstagramContainer');
    const { service, accounts, clock } = publishing(driver);
    const target = await setupTarget(accounts, 'instagram', await post());
    await expect(service.publishTarget(fixture.a, target, false)).rejects.toThrow();
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'publishing',
    });
    clock.now.mockReturnValue(new Date(now.getTime() + 5 * MINUTE_MS));
    await service.publishTarget(fixture.a, target, false);
    await service.publishTarget(fixture.a, target, false);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
    });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps the first delivery’s success when a duplicate arrives during photo upload', async () => {
    const driver = new FakeMetaPublishingDriver();
    const reply = Promise.withResolvers<string[]>();
    const preparing = Promise.withResolvers<void>();
    const upload = vi.spyOn(driver, 'uploadFacebookPhotos').mockImplementationOnce(() => {
      preparing.resolve();
      return reply.promise;
    });
    const send = vi.spyOn(driver, 'publishFacebook');
    const { service, accounts } = publishing(driver);
    const target = await setupTarget(accounts, 'facebook_page', await post());
    const first = service.publishTarget(fixture.a, target, false);
    await Promise.race([preparing.promise, first]);
    try {
      await expect(service.publishTarget(fixture.a, target, false)).rejects.toThrow(
        'Check the account',
      );
    } finally {
      reply.resolve(['photo']);
      await first;
    }
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
      attempts: 1,
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('records the confirmed result after an event write fails without publishing again', async () => {
    const driver = new FakeMetaPublishingDriver();
    const send = vi.spyOn(driver, 'publishFacebook');
    const { service, accounts, publish, notify } = publishing(driver);
    const target = await setupTarget(accounts, 'facebook_page', await post());
    publish.mockRejectedValueOnce(new Error('Cannot write event'));
    await expect(service.publishTarget(fixture.a, target, true)).rejects.toThrow(
      'Cannot write event',
    );
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'publishing',
      external_post_id: expect.stringContaining('fake-facebook'),
    });
    await service.publishTarget(fixture.a, target, true);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it('sends the first comment only to Instagram when the post goes to both accounts', async () => {
    const driver = new FakeMetaPublishingDriver();
    const comment = vi.spyOn(driver, 'comment');
    const { service, accounts } = publishing(driver);
    const postId = await post('ইনস্টাগ্রাম');
    const page = await setupTarget(accounts, 'facebook_page', postId);
    const instagram = await setupTarget(accounts, 'instagram', postId);
    await service.publishTarget(fixture.a, page, true);
    await service.publishTarget(fixture.a, instagram, true);
    expect(comment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ accessToken: 'fake-page-token' }),
      expect.stringContaining('fake-instagram'),
      'ইনস্টাগ্রাম',
    );
  });

  it('does not publish after the page disconnects while its photos are uploading', async () => {
    const driver = new FakeMetaPublishingDriver();
    const send = vi.spyOn(driver, 'publishFacebook');
    const { service, accounts } = publishing(driver);
    const target = await setupTarget(accounts, 'facebook_page', await post());
    vi.spyOn(driver, 'uploadFacebookPhotos').mockImplementationOnce(async () => {
      accounts.clear();
      return ['photo'];
    });
    await service.publishTarget(fixture.a, target, true);
    expect(send).not.toHaveBeenCalled();
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_TOKEN_EXPIRED',
    });
  });

  it('keeps the post published without commenting after its Instagram account disconnects', async () => {
    const driver = new FakeMetaPublishingDriver();
    const comment = vi.spyOn(driver, 'comment');
    const { service, accounts } = publishing(driver);
    const postId = await post('ইনস্টাগ্রাম');
    const target = await setupTarget(accounts, 'instagram', postId);
    vi.spyOn(driver, 'publishInstagram').mockImplementationOnce(async () => {
      accounts.clear();
      return 'published-post';
    });
    await service.publishTarget(fixture.a, target, true);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
      error_code: 'POST_COMMENT_UNCONFIRMED',
    });
    expect(comment).not.toHaveBeenCalled();
  });

  it('sends the first comment once when the publication event needs a retry', async () => {
    const driver = new FakeMetaPublishingDriver();
    const comment = vi.spyOn(driver, 'comment');
    const { service, accounts, publish } = publishing(driver);
    const postId = await post('ইনস্টাগ্রাম');
    const target = await setupTarget(accounts, 'instagram', postId);
    publish.mockRejectedValueOnce(new Error('Cannot write event'));
    await expect(service.publishTarget(fixture.a, target, true)).rejects.toThrow(
      'Cannot write event',
    );
    await service.publishTarget(fixture.a, target, true);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
      error_code: null,
    });
    expect(comment).toHaveBeenCalledTimes(1);
  });

  it('retries a comment audit failure without sending another post or first comment', async () => {
    const driver = new FakeMetaPublishingDriver();
    const send = vi.spyOn(driver, 'publishInstagram');
    const comment = vi.spyOn(driver, 'comment');
    const { service, accounts, clock, record } = publishing(driver);
    const target = await setupTarget(accounts, 'instagram', await post('ইনস্টাগ্রাম'));
    record.mockImplementation(async (_storeId, entry) => {
      if (entry.action === 'post.comment_attempted') throw new Error('Audit unavailable');
    });
    await expect(service.publishTarget(fixture.a, target, true)).rejects.toThrow(
      'Audit unavailable',
    );
    clock.now.mockReturnValue(new Date(now.getTime() + 5 * MINUTE_MS));
    await service.publishTarget(fixture.a, target, true);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
      error_code: 'POST_COMMENT_UNCONFIRMED',
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(comment).not.toHaveBeenCalled();
  });

  it('keeps the first comment result when a duplicate job arrives while it is sending', async () => {
    const driver = new FakeMetaPublishingDriver();
    const entered = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<void>();
    const comment = vi.spyOn(driver, 'comment').mockImplementationOnce(() => {
      entered.resolve();
      return reply.promise;
    });
    const { service, accounts } = publishing(driver);
    const target = await setupTarget(accounts, 'instagram', await post('ইনস্টাগ্রাম'));
    const first = service.publishTarget(fixture.a, target, false);
    await Promise.race([entered.promise, first]);
    try {
      await expect(service.publishTarget(fixture.a, target, false)).rejects.toMatchObject({
        code: 'POST_PUBLISH_UNCONFIRMED',
      });
    } finally {
      reply.resolve();
      await first;
    }
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
      error_code: null,
    });
    expect(comment).toHaveBeenCalledTimes(1);
  });

  it('leaves a target recoverable when recording the attempt fails before calling Meta', async () => {
    const driver = new FakeMetaPublishingDriver();
    const send = vi.spyOn(driver, 'publishFacebook');
    const { service, accounts, record } = publishing(driver);
    const target = await setupTarget(accounts, 'facebook_page', await post());
    record.mockRejectedValueOnce(new Error('Audit unavailable'));
    await expect(service.publishTarget(fixture.a, target, true)).rejects.toThrow(
      'Audit unavailable',
    );
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'scheduled',
      attempts: 0,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('stops before any Meta request when the store is suspended', async () => {
    const driver = new FakeMetaPublishingDriver();
    const upload = vi.spyOn(driver, 'uploadFacebookPhotos');
    const { service, accounts, isActive } = publishing(driver);
    const target = await setupTarget(accounts, 'facebook_page', await post());
    isActive.mockResolvedValue(false);
    await expect(service.publishTarget(fixture.a, target, false)).rejects.toMatchObject({
      code: 'POST_STORE_INACTIVE',
    });
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'scheduled',
      attempts: 0,
    });
    await service.publishTarget(fixture.a, target, true);
    expect(upload).not.toHaveBeenCalled();
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_STORE_INACTIVE',
    });
  });

  it('does not send photos to Meta if the store is suspended during media lookup', async () => {
    const driver = new FakeMetaPublishingDriver();
    const upload = vi.spyOn(driver, 'uploadFacebookPhotos');
    const { service, accounts, isActive, storage } = publishing(driver);
    storage.getObjectMetadata.mockImplementationOnce(async () => {
      isActive.mockResolvedValue(false);
      return { contentType: 'image/jpeg', sizeBytes: 42 };
    });
    const target = await setupTarget(accounts, 'facebook_page', await post());
    await service.publishTarget(fixture.a, target, true);
    expect(upload).not.toHaveBeenCalled();
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_STORE_INACTIVE',
    });
  });

  it('recovers one publish job and one day-ahead check for a target due within 24 hours', async () => {
    const { scheduling, accounts } = publishing();
    const date = new Date(now.getTime() + DAY_MS);
    const later = new Date(now.getTime() + 2 * DAY_MS);
    const target = await setupTarget(accounts, 'facebook_page', await post(), date);
    const future = await setupTarget(accounts, 'facebook_page', await post(), later);
    const id = `${target.postTargetId}-${date.getTime()}`;
    const futureId = `${future.postTargetId}-${later.getTime()}`;
    await scheduling.recoverDueTargets();
    expect(await queue.getJob(`publish-${futureId}`)).toBeUndefined();
    await scheduling.enqueueTargets(fixture.a, [target]);
    const check = await queue.getJob(`check-${id}`);
    const publish = await queue.getJob(`publish-${id}`);
    const jobIds = (await queue.getJobs(['delayed', 'waiting'])).filter(({ id: jobId }) =>
      jobId?.endsWith(id),
    );
    expect(jobIds.map(({ name }) => name).sort()).toEqual([
      'check-post-target',
      'publish-post-target',
    ]);
    expect(check).toMatchObject({
      data: { storeId: fixture.a, ...target },
      opts: { delay: 0 },
    });
    expect(publish).toMatchObject({
      data: { storeId: fixture.a, ...target },
      opts: { delay: DAY_MS, attempts: 4 },
    });
  });

  async function failPublishJob(target: Omit<ScheduledPostTarget, 'storeId'>) {
    const id = `publish-${target.postTargetId}-${Date.parse(target.scheduledFor)}`;
    await queue.add(
      'publish-post-target',
      { storeId: fixture.a, ...target },
      { jobId: id, attempts: 1 },
    );
    const worker = new Worker(
      QUEUES.outbound,
      async () => {
        throw new Error('Write unavailable');
      },
      {
        connection: toRedisConnection(process.env.REDIS_URL!),
        prefix: queue.opts.prefix,
      },
    );
    try {
      await expect.poll(() => queue.getJobState(id)).toBe('failed');
    } finally {
      await worker.close();
    }
    return id;
  }

  it('requeues a failed publishing job when the target still needs work', async () => {
    const { scheduling, accounts } = publishing();
    const target = await setupTarget(accounts, 'facebook_page', await post());
    const id = await failPublishJob(target);
    await scheduling.recoverDueTargets();
    expect(await queue.getJobState(id)).toBe('waiting');
    expect((await queue.getJob(id))?.attemptsMade).toBe(1);
  });

  it('settles an exhausted publishing job without retrying it after the retry window', async () => {
    const driver = new FakeMetaPublishingDriver();
    const send = vi.spyOn(driver, 'publishFacebook');
    const { scheduling, accounts, notify } = publishing(driver);
    const past = new Date(now.getTime() - 30 * MINUTE_MS);
    const target = await setupTarget(accounts, 'facebook_page', await post(), past);
    const id = await failPublishJob(target);
    await scheduling.recoverDueTargets();
    expect(await queue.getJobState(id)).toBe('failed');
    expect((await queue.getJob(id))?.attemptsMade).toBe(1);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_PUBLISH_WINDOW_ENDED',
    });
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      fixture.a,
      expect.objectContaining({ category: 'fix_now' }),
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('settles an expired target after Valkey evicts its failed job', async () => {
    const { scheduling, accounts } = publishing();
    const past = new Date(now.getTime() - 31 * MINUTE_MS);
    const target = await setupTarget(accounts, 'facebook_page', await post(), past);
    const id = await failPublishJob(target);
    await queue.remove(id);
    await scheduling.recoverDueTargets();
    expect(await queue.getJobState(id)).toBe('unknown');
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_PUBLISH_WINDOW_ENDED',
    });
  });

  it('fails a target first queued after the retry window instead of posting late', async () => {
    const { scheduling, accounts } = publishing();
    const past = new Date(now.getTime() - 31 * MINUTE_MS);
    const target = await setupTarget(accounts, 'facebook_page', await post(), past);
    await scheduling.enqueueTargets(fixture.a, [target]);
    expect(await queue.getJobState(`publish-${target.postTargetId}-${past.getTime()}`)).toBe(
      'unknown',
    );
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_PUBLISH_WINDOW_ENDED',
    });
  });

  it('uses a saved Meta receipt when an exhausted job is past its retry window', async () => {
    const driver = new FakeMetaPublishingDriver();
    const send = vi.spyOn(driver, 'publishFacebook');
    const { scheduling, accounts, notify, publish } = publishing(driver);
    const past = new Date(now.getTime() - 31 * MINUTE_MS);
    const target = await setupTarget(accounts, 'facebook_page', await post(), past);
    const repository = new SocialRepository(fixture.tenant);
    await fixture.connection.pool.query(
      "update post_targets set status='publishing' where store_id=$1 and id=$2",
      [fixture.a, target.postTargetId],
    );
    const beforeReceipt = await repository.findPublishTarget(fixture.a, target);
    await fixture.connection.pool.query(
      "update post_targets set published_at=$1, external_post_id='page-post-id' where store_id=$2 and id=$3",
      [past, fixture.a, target.postTargetId],
    );
    expect(
      await repository.updatePublishTarget(fixture.a, beforeReceipt!.target, { status: 'failed' }),
    ).toBeUndefined();
    const id = await failPublishJob(target);
    await scheduling.recoverDueTargets();
    expect(await queue.getJobState(id)).toBe('failed');
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
      external_post_id: 'page-post-id',
    });
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'post.published' }),
    );
    expect(notify).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('flags a missing storage object before publishing', async () => {
    const { service, accounts, storage } = publishing();
    const target = await setupTarget(
      accounts,
      'instagram',
      await post(),
      new Date(now.getTime() + DAY_MS / 2),
    );
    storage.getObjectMetadata.mockResolvedValue(null);
    await service.checkTarget(fixture.a, target);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'scheduled',
      error_code: 'POST_MEDIA_NOT_FOUND',
    });
  });

  it('validates the stored Instagram caption before calling Meta', async () => {
    const driver = new FakeMetaPublishingDriver();
    const create = vi.spyOn(driver, 'createInstagramContainer');
    const { service, accounts } = publishing(driver);
    const target = await setupTarget(accounts, 'instagram', await post());
    await fixture.connection.pool.query(
      'update post_targets set caption_override=$1 where store_id=$2 and id=$3',
      ['ক'.repeat(2201), fixture.a, target.postTargetId],
    );
    await service.publishTarget(fixture.a, target, true);
    expect(create).not.toHaveBeenCalled();
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_CAPTION_TOO_LONG',
    });
  });

  it('marks a rejected token for reconnect and keeps the target retryable', async () => {
    const driver = new FakeMetaPublishingDriver();
    const send = vi
      .spyOn(driver, 'publishFacebook')
      .mockRejectedValueOnce(new MetaPublishingError('auth_error'));
    const { service, accounts, recordRejectedToken, notify, clock } = publishing(driver);
    const target = await setupTarget(accounts, 'facebook_page', await post());
    const [channelConnectionId] = [...accounts.keys()];
    await expect(service.publishTarget(fixture.a, target, false)).rejects.toMatchObject({
      code: 'auth_error',
    });
    expect(recordRejectedToken).toHaveBeenCalledExactlyOnceWith(
      fixture.a,
      channelConnectionId,
      expect.any(Buffer),
    );
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'scheduled',
    });
    clock.now.mockReturnValue(new Date(now.getTime() + 5 * MINUTE_MS));
    await service.publishTarget(fixture.a, target, true);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_TOKEN_EXPIRED',
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      fixture.a,
      expect.objectContaining({ category: 'fix_now' }),
    );
  });

  it('preserves the token rejection if recording the reconnect fails', async () => {
    const driver = new FakeMetaPublishingDriver();
    vi.spyOn(driver, 'publishFacebook').mockRejectedValueOnce(
      new MetaPublishingError('auth_error'),
    );
    const { service, accounts, recordRejectedToken } = publishing(driver);
    const target = await setupTarget(accounts, 'facebook_page', await post());
    recordRejectedToken.mockRejectedValueOnce(new Error('Reconnect write unavailable'));
    await service.publishTarget(fixture.a, target, true);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_TOKEN_EXPIRED',
    });
  });

  it('marks the Instagram account for reconnect when its first comment rejects the token', async () => {
    const driver = new FakeMetaPublishingDriver();
    vi.spyOn(driver, 'comment').mockRejectedValueOnce(new MetaPublishingError('auth_error'));
    const { service, accounts, recordRejectedToken } = publishing(driver);
    const target = await setupTarget(accounts, 'instagram', await post('ইনস্টাগ্রাম'));
    const [channelConnectionId] = [...accounts.keys()];
    await service.publishTarget(fixture.a, target, true);
    expect(recordRejectedToken).toHaveBeenCalledExactlyOnceWith(
      fixture.a,
      channelConnectionId,
      expect.any(Buffer),
    );
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'published',
      error_code: 'POST_COMMENT_UNCONFIRMED',
    });
  });

  it('refuses an expired Page token at publish time without calling Meta', async () => {
    const driver = new FakeMetaPublishingDriver();
    const callMeta = vi.spyOn(driver, 'publishFacebook');
    const { service, accounts, postingCredential, storage } = publishing(
      driver,
      new Date(now.getTime() - MINUTE_MS),
    );
    const target = await setupTarget(accounts, 'facebook_page', await post());
    await service.publishTarget(fixture.b, target, true);
    expect(postingCredential).not.toHaveBeenCalled();
    await service.publishTarget(fixture.a, target, true);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'failed',
      error_code: 'POST_TOKEN_EXPIRED',
    });
    expect(callMeta).not.toHaveBeenCalled();
    expect(storage.getObjectMetadata).not.toHaveBeenCalled();
  });

  it('flags an expired Page token for its store without calling Meta', async () => {
    const driver = new FakeMetaPublishingDriver();
    const callMeta = vi.spyOn(driver, 'publishFacebook');
    const { service, accounts, postingCredential, storage } = publishing(
      driver,
      new Date(now.getTime() - MINUTE_MS),
    );
    const target = await setupTarget(
      accounts,
      'facebook_page',
      await post(),
      new Date(now.getTime() + DAY_MS),
    );
    await service.checkTarget(fixture.b, target);
    expect(postingCredential).not.toHaveBeenCalled();
    await service.checkTarget(fixture.a, target);
    expect(await fixture.row('post_targets', target.postTargetId)).toMatchObject({
      status: 'scheduled',
      error_code: 'POST_TOKEN_EXPIRED',
    });
    expect(callMeta).not.toHaveBeenCalled();
    expect(storage.getObjectMetadata).not.toHaveBeenCalled();
  });
});
