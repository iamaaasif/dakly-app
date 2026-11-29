import { Inject, Injectable } from '@nestjs/common';

import type { RegisterPushSubscriptionInput } from '@dakly/contracts/notifications';

import { notificationError } from './notifications.errors';
import { PushSubscriptionsRepository } from './push-subscriptions.repository';

@Injectable()
export class PushSubscriptionsService {
  constructor(
    @Inject(PushSubscriptionsRepository) private readonly repository: PushSubscriptionsRepository,
  ) {}

  register(userId: string, input: RegisterPushSubscriptionInput): Promise<string> {
    return this.repository.upsert(userId, input);
  }

  async remove(userId: string, pushSubscriptionId: string): Promise<void> {
    if (!(await this.repository.remove(userId, pushSubscriptionId))) {
      throw notificationError('PUSH_SUBSCRIPTION_NOT_FOUND');
    }
  }
}
