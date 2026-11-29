import { Body, Controller, Get, Inject, Put } from '@nestjs/common';

import { updateNotificationPreferencesSchema } from '@dakly/contracts/notifications';
import type { NotificationPreferences } from '@dakly/contracts/stores';

import { AnyMember } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { TeamService } from '../team/team.service';
import { notificationError } from './notifications.errors';

// Preferences belong to the signed-in member in the session's store; no one edits another member's.
@Controller('notifications/preferences')
@AnyMember()
export class NotificationPreferencesController {
  constructor(@Inject(TeamService) private readonly team: TeamService) {}

  @Get()
  async read(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
  ): Promise<NotificationPreferences> {
    const preferences = await this.team.notificationPreferences(storeId, userId);
    if (!preferences) throw notificationError('NOTIFICATION_PREFERENCES_NOT_FOUND');
    return preferences;
  }

  @Put()
  async save(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(updateNotificationPreferencesSchema))
    input: NotificationPreferences,
  ): Promise<NotificationPreferences> {
    const saved = await this.team.saveNotificationPreferences(storeId, userId, input);
    if (!saved) throw notificationError('NOTIFICATION_PREFERENCES_NOT_FOUND');
    return input;
  }
}
