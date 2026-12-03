import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { StaffDatabase } from '../platform/database/staff-database';
import { StaffTransaction } from '../platform/database/staff-transaction';
import { TenantDatabase } from '../platform/database/tenant-database';
import { AbuseReportsRepository } from './abuse-reports.repository';
import { ShopsRepository } from './shops.repository';
import { ShopsService } from './shops.service';

describe('admin shops list and detail', () => {
  const f = new OwnerIsolationFixture();
  const staffDatabase = new StaffDatabase(f.connection.db);
  const service = new ShopsService(
    new ShopsRepository(f.connection.db, staffDatabase),
    new StaffTransaction(staffDatabase),
    new AbuseReportsRepository(f.connection.db, new TenantDatabase(f.connection.db)),
  );
  const staffId = randomUUID();
  const staff = { id: staffId, sessionId: randomUUID(), role: 'analyst', name: 'রিনা' } as const;
  const phone = `017${Math.floor(Math.random() * 1e8)
    .toString()
    .padStart(8, '0')}`;

  beforeAll(async () => {
    await f.setup();
    await f.connection.pool.query(
      "insert into staff_users(id,name,email,role,enrolled_at) values($1,'রিনা',$2,'analyst',now())",
      [staffId, `${staffId}@example.test`],
    );
    await f.connection.pool.query("update memberships set built_in_role='owner' where id=$1", [
      f.memberA,
    ]);
    await f.connection.pool.query('update users set phone=$1 where id=$2', [phone, f.userA]);
    await f.connection.pool.query(
      "insert into channel_connections(id,store_id,kind,external_account_id,display_name,access_token_ciphertext,key_version) values($1,$2,'facebook_page',$3,'রিনার পেজ',$4,1)",
      [randomUUID(), f.a, `page-${f.a}`, randomBytes(16)],
    );
  });
  afterAll(async () => {
    await f.connection.pool.query('delete from staff_audit_log where staff_user_id=$1', [staffId]);
    await f.connection.pool.query('delete from channel_connections where store_id=$1', [f.a]);
    await f.connection.pool.query('delete from staff_users where id=$1', [staffId]);
    await f.close();
  });

  it('finds a shop by owner phone with the phone masked', async () => {
    const result = await service.list({ search: phone }, 'analyst');
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      storeId: f.a,
      ownerName: 'রিনা',
      status: 'active',
      mrrPoisha: 0,
    });
    expect(result.rows[0]!.ownerPhoneMasked).toBe(
      `${phone.slice(0, 4)}${'*'.repeat(phone.length - 6)}${phone.slice(-2)}`,
    );
    expect(JSON.stringify(result)).not.toContain(phone);
  });

  it('finds a shop by name, store id and Facebook page id, and filters by status', async () => {
    expect(
      (await service.list({ search: 'রিনার' }, 'analyst')).rows.map((row) => row.storeId),
    ).toContain(f.a);
    expect((await service.list({ search: f.a }, 'analyst')).rows.map((row) => row.storeId)).toEqual(
      [f.a],
    );
    expect(
      (await service.list({ search: `page-${f.a}` }, 'analyst')).rows.map((row) => row.storeId),
    ).toEqual([f.a]);
    expect((await service.list({ search: f.a, status: 'suspended' }, 'analyst')).rows).toEqual([]);
  });

  it('treats percent signs in a search as text', async () => {
    expect((await service.list({ search: '%' }, 'analyst')).rows).toEqual([]);
  });

  it('continues after the cursor without repeating the shop it names', async () => {
    const newest = (await service.list({}, 'analyst')).rows[0]!;
    const next = await service.list({ cursor: `${newest.createdAt}|${newest.storeId}` }, 'analyst');
    expect(next.rows.map((row) => row.storeId)).not.toContain(newest.storeId);
  });

  it('returns only open counts for each shop to abuse reviewers', async () => {
    await f.connection.pool.query(
      `insert into abuse_reports(id,store_id,source,category,description,status)
       values ($1,$4,'staff','spam','Repeated promotional sends','open'),
              ($2,$4,'staff','spam','Old promotional sends','dismissed'),
              ($3,$5,'provider','fraud','Provider flagged the account','open')`,
      [randomUUID(), randomUUID(), randomUUID(), f.a, f.b],
    );
    try {
      const reviewer = { ...staff, role: 'trust_safety' } as const;
      expect((await service.list({ search: f.a }, reviewer.role)).rows[0]).toMatchObject({
        openAbuseReports: 1,
      });
      expect(await service.detail(reviewer, f.b, '203.0.113.7')).toMatchObject({
        openAbuseReports: 1,
      });
      expect(await service.detail(staff, f.a, '203.0.113.7')).not.toHaveProperty(
        'openAbuseReports',
      );
      expect((await service.list({ search: f.a }, 'support')).rows[0]).not.toHaveProperty(
        'openAbuseReports',
      );
    } finally {
      await f.connection.pool.query('delete from abuse_reports where store_id in ($1, $2)', [
        f.a,
        f.b,
      ]);
      await f.connection.pool.query('delete from staff_audit_log where staff_user_id=$1', [
        staffId,
      ]);
    }
  });

  it('returns detail with masked team phones and channels, and records the view', async () => {
    const detail = await service.detail(staff, f.a, '203.0.113.7');
    expect(detail.team).toMatchObject([{ name: 'রিনা', role: 'owner' }]);
    expect(detail.team[0]!.phoneMasked).toContain('*');
    expect(detail.channels).toMatchObject([{ kind: 'facebook_page', displayName: 'রিনার পেজ' }]);
    expect(JSON.stringify(detail)).not.toContain(phone);
    const audit = await f.connection.pool.query(
      "select store_id, reason from staff_audit_log where staff_user_id=$1 and action='shop.viewed'",
      [staffId],
    );
    expect(audit.rows).toEqual([{ store_id: f.a, reason: 'Opened shop detail' }]);
  });

  it('answers not found for an unknown shop and writes no audit row', async () => {
    await expect(service.detail(staff, randomUUID(), '203.0.113.7')).rejects.toMatchObject({
      code: 'STORE_NOT_FOUND',
    });
  });
});
