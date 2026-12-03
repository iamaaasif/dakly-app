import { Inject, Injectable } from '@nestjs/common';

import { abuseReportReviewRoles } from '@dakly/contracts/admin';
import type {
  AdminShopDetail,
  AdminShopListQuery,
  AdminShopListResponse,
} from '@dakly/contracts/admin-shops';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { StaffTransaction } from '../platform/database/staff-transaction';
import { AbuseReportsRepository } from './abuse-reports.repository';
import { ShopsRepository } from './shops.repository';
import { supportError } from './support.errors';

const PAGE_SIZE = 25;

@Injectable()
export class ShopsService {
  constructor(
    @Inject(ShopsRepository) private readonly repository: ShopsRepository,
    @Inject(StaffTransaction) private readonly transaction: StaffTransaction,
    @Inject(AbuseReportsRepository) private readonly abuseReports: AbuseReportsRepository,
  ) {}

  async list(
    query: AdminShopListQuery,
    role: StaffIdentity['role'],
  ): Promise<AdminShopListResponse> {
    const rows = await this.repository.list(query, PAGE_SIZE + 1);
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    return {
      rows: await this.withAbuseCounts(page, role),
      cursor: rows.length > PAGE_SIZE && last ? `${last.createdAt}|${last.storeId}` : null,
    };
  }

  // The view is recorded before the metadata is returned, so no read goes unrecorded (ADM-R3).
  async detail(
    staff: StaffIdentity & { sessionId: string },
    storeId: string,
    ip: string,
  ): Promise<AdminShopDetail> {
    const detail = await this.repository.detail(storeId);
    if (!detail) throw supportError('STORE_NOT_FOUND');
    await this.transaction.run(staff.id, () => this.repository.recordView(staff.id, storeId, ip));
    const [shop = detail] = await this.withAbuseCounts([detail], staff.role);
    return shop;
  }

  private async withAbuseCounts<Shop extends { storeId: string }>(
    shops: Shop[],
    role: StaffIdentity['role'],
  ): Promise<Shop[]> {
    if (!shops.length || !abuseReportReviewRoles.includes(role)) return shops;
    const counts = await this.abuseReports.countOpenByShop(shops.map((shop) => shop.storeId));
    const byShop = new Map(counts.map(({ storeId, total }) => [storeId, total]));
    return shops.map((shop) => ({ ...shop, openAbuseReports: byShop.get(shop.storeId) ?? 0 }));
  }
}
