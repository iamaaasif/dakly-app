import { Inject, Injectable } from '@nestjs/common';

import type { RegisterPushSubscriptionInput } from '@dakly/contracts/notifications';
import type { PushCredentials, PushDriver, PushMessage } from '@dakly/providers/push/push-driver';

import { notificationError } from './notifications.errors';
import { PushSubscriptionsRepository } from './push-subscriptions.repository';

export const PUSH_DRIVER = Symbol('PUSH_DRIVER');
// Null when the VAPID keys are not set; sending then does nothing.
export const PUSH_CREDENTIALS = Symbol('PUSH_CREDENTIALS');

@Injectable()
export class PushSubscriptionsService {
  constructor(
    @Inject(PushSubscriptionsRepository) private readonly repository: PushSubscriptionsRepository,
    @Inject(PUSH_DRIVER) private readonly driver: PushDriver,
    @Inject(PUSH_CREDENTIALS) private readonly credentials: PushCredentials | null,
  ) {}

  // The browser needs the server's public key to subscribe; null means push is not set up.
  publicKey(): string | null {
    return this.credentials?.publicKey ?? null;
  }

  register(userId: string, input: RegisterPushSubscriptionInput): Promise<string> {
    return this.repository.upsert(userId, input);
  }

  async remove(userId: string, pushSubscriptionId: string): Promise<void> {
    if (!(await this.repository.remove(userId, pushSubscriptionId))) {
      throw notificationError('PUSH_SUBSCRIPTION_NOT_FOUND');
    }
  }

  // Returns how many of the person's devices accepted it. One device failing never stops the rest.
  async sendToUser(userId: string, message: PushMessage): Promise<number> {
    if (!this.credentials) return 0;
    let delivered = 0;
    for (const device of await this.repository.findForUser(userId)) {
      try {
        const result = await this.driver.send(device, message, this.credentials);
        if (result === 'gone') await this.repository.remove(userId, device.id);
        else {
          delivered += 1;
          await this.repository.recordSuccess(userId, device.id);
        }
      } catch {
        // The card stays in the app; the next alert tries this device again.
      }
    }
    return delivered;
  }
}
