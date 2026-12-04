import { Inject, Injectable } from '@nestjs/common';

import type { UserStorePageQuery, UserStorePage } from '@dakly/contracts/sessions';
import {
  type NotificationPreferences,
  notificationPreferencesSchema,
} from '@dakly/contracts/stores';
import {
  customRolePermissionsSchema,
  type StoreAccess,
  type PermissionArea,
  type AccessLevel,
  type Permission,
} from '@dakly/contracts/team';

import { builtInRoleAccess } from './built-in-roles';
import {
  canAccess,
  canApproveSends,
  canApproveSupport,
  canChangeExtensions,
  canDo,
  canReviewSocialPosts,
  canWriteOffDue,
  hasStoreAdminRole,
} from './permissions';
import { TeamRepository } from './team.repository';

@Injectable()
export class TeamService {
  constructor(@Inject(TeamRepository) private readonly repository: TeamRepository) {}

  canAccess(access: StoreAccess, area: PermissionArea, level: AccessLevel): boolean {
    return canAccess(access, area, level);
  }

  canApproveSupport(access: StoreAccess) {
    return canApproveSupport(access);
  }

  canApproveSends(access: StoreAccess): boolean {
    return canApproveSends(access);
  }

  // The route also needs View Customers, so the screen shows the button only with both.
  canExportCustomers(access: StoreAccess): boolean {
    return access.exportLists && canAccess(access, 'customers', 'view');
  }

  canChangeAttributionWindow(access: StoreAccess): boolean {
    return canDo(access, 'attribution.window.edit');
  }

  canCloseStore(access: StoreAccess): boolean {
    return canDo(access, 'store.close');
  }

  canEraseCustomers(access: StoreAccess): boolean {
    return canDo(access, 'customer.erase');
  }

  canTransferOwnership(access: StoreAccess): boolean {
    return canDo(access, 'ownership.transfer');
  }

  canChangeExtensions(access: StoreAccess): boolean {
    return canChangeExtensions(access);
  }

  canRecordShopRefund(access: StoreAccess): boolean {
    return hasStoreAdminRole(access) && access.refund;
  }

  canWriteOffDue(access: StoreAccess): boolean {
    return canWriteOffDue(access);
  }

  canManageChannelConnections(access: StoreAccess): boolean {
    return hasStoreAdminRole(access);
  }

  canReviewSocialPosts(access: StoreAccess, action: 'view' | 'approve'): boolean {
    return canReviewSocialPosts(access, action);
  }

  async accessFor(storeId: string, userId: string): Promise<StoreAccess | undefined> {
    const membership = await this.repository.findAccess(storeId, userId);
    return membership && toStoreAccess(membership);
  }

  // Stored values that predate a new field read back with its default.
  async notificationPreferences(
    storeId: string,
    userId: string,
  ): Promise<NotificationPreferences | undefined> {
    const stored = await this.repository.findNotificationPreferences(storeId, userId);
    if (stored === undefined) return undefined;
    const { preferences } = splitNotificationPreferences(stored);
    return notificationPreferencesSchema.parse(preferences);
  }

  saveNotificationPreferences(
    storeId: string,
    userId: string,
    preferences: NotificationPreferences,
  ): Promise<boolean> {
    return this.repository.saveNotificationPreferences(storeId, userId, preferences);
  }

  async whatsappDigestConsent(storeId: string, userId: string) {
    const stored = await this.repository.findNotificationPreferences(storeId, userId);
    return splitNotificationPreferences(stored).whatsappDigestConsent;
  }

  saveWhatsAppDigestConsent(storeId: string, userId: string, fingerprint: string | null) {
    return this.repository.saveWhatsAppDigestConsent(storeId, userId, fingerprint);
  }

  async userIdsWithPermission(storeId: string, permission: Permission): Promise<string[]> {
    const [area, level] = permission.split('.') as [PermissionArea, AccessLevel];
    const members = await this.repository.findActiveAccess(storeId);
    return members.flatMap((member) => {
      const access = toStoreAccess(member);
      return member.userId && access && canAccess(access, area, level) ? [member.userId] : [];
    });
  }

  enabledOwnerId(storeId: string): Promise<string | undefined> {
    return this.repository.enabledOwnerId(storeId);
  }

  async inboxNotificationRecipient(storeId: string, assigneeUserId: string | null) {
    const members = await this.repository.findActiveAccess(storeId);
    const assignee = assigneeUserId && members.find((member) => member.userId === assigneeUserId);
    const access = assignee && toStoreAccess(assignee);
    if (access && canAccess(access, 'chats', 'view')) return assigneeUserId;
    return members.find((member) => member.builtInRole === 'owner')?.userId;
  }

  lockAndFindOwnedStore(storeId: string, userId: string): Promise<string | undefined> {
    return this.repository.lockAndFindOwnedStore(storeId, userId);
  }

  addOwner(storeId: string, userId: string): Promise<void> {
    return this.repository.addOwner(storeId, userId);
  }

  accountOwnerContacts(userId: string) {
    return this.repository.accountOwnerContacts(userId);
  }

  storeExtensions(storeId: string): Promise<string[]> {
    return this.repository.extensions(storeId);
  }

  storeContext(userId: string, storeId?: string) {
    return this.repository.storeContext(userId, storeId);
  }

  async storesFor(
    userId: string,
    query: UserStorePageQuery = { limit: 50 },
  ): Promise<UserStorePage> {
    const rows = await this.repository.storesFor(userId, query);
    const items = rows.slice(0, query.limit);
    return { items, nextCursor: rows.length > query.limit ? items.at(-1)!.storeId : null };
  }
}

function splitNotificationPreferences(stored: unknown) {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored))
    return { preferences: stored, whatsappDigestConsent: undefined };
  const { whatsappDigestConsent, ...preferences } = stored as Record<string, unknown>;
  return {
    preferences,
    whatsappDigestConsent:
      typeof whatsappDigestConsent === 'string' ? whatsappDigestConsent : undefined,
  };
}

function toStoreAccess(
  membership: Awaited<ReturnType<TeamRepository['findActiveAccess']>>[number],
): StoreAccess | undefined {
  if (membership.builtInRole) return structuredClone(builtInRoleAccess[membership.builtInRole]);
  if (!membership.roleId) return undefined;
  // Stored custom JSON crosses the database boundary; invalid grants fail closed.
  const permissions = customRolePermissionsSchema.safeParse({
    areas: membership.areas,
    seeFullPhone: membership.seeFullPhone,
    exportLists: membership.exportLists,
    refund: membership.refund,
  });
  return permissions.success ? { role: 'custom', ...permissions.data } : undefined;
}
