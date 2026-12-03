import { Inject, Injectable } from '@nestjs/common';

import { usesConfirmLink, usesOrderFields } from '@dakly/contracts/automations/text';
import { releaseOneMessagingChannels } from '@dakly/contracts/channels';

import { NotificationsService } from '../notifications/notifications.service';
import { OrderConfirmationService } from '../orders/order-confirmation.service';
import { OrderReportingService } from '../orders/order-reporting.service';
import type { SendDecision } from '../sending/send-policy.service';
import { renderOrderText } from './automation-order-text';
import type { RunFacts } from './automation-step-rules';
import { automationError } from './automations.errors';

export type PreparedOrderText = {
  // Filled with a stand-in link of the real length, to count SMS parts before credits are reserved.
  counted: string;
  render: () => Promise<string>;
};

@Injectable()
export class AutomationOrderTextService {
  constructor(
    @Inject(OrderReportingService) private readonly orders: OrderReportingService,
    @Inject(OrderConfirmationService) private readonly confirmations: OrderConfirmationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async notifyUnreachableConfirmation(
    { storeId, templateKey, orderId }: RunFacts,
    decision: SendDecision,
  ) {
    if (
      releaseOneMessagingChannels.includes('sms') ||
      templateKey !== 'cod_order_confirmation' ||
      !orderId ||
      decision.action !== 'skip'
    )
      return;
    await this.notifications.notify(storeId, {
      type: 'order_confirmation_needs_staff',
      category: 'fix_now',
      dedupeKey: 'order-confirmation:' + orderId,
      title: 'An order needs confirmation',
      body: 'Dakly could not reach the customer in chat. Confirm the order when they respond.',
      recipientPermission: 'orders.edit',
      actionUrl: '/orders?selected=' + orderId,
    });
  }

  // Undefined when the text names no order field.
  async prepare(
    storeId: string,
    orderId: string | null,
    text: string,
  ): Promise<PreparedOrderText | undefined> {
    if (!usesOrderFields(text)) return undefined;
    const order = orderId ? await this.orders.triggerFacts(storeId, orderId) : undefined;
    if (!orderId || !order) throw automationError('AUTOMATION_ORDER_MISSING');
    return {
      counted: renderOrderText(text, order, this.confirmations.sampleUrl()),
      render: async () => {
        const link = usesConfirmLink(text)
          ? await this.confirmations.issueUrl(storeId, orderId)
          : '';
        return renderOrderText(text, order, link);
      },
    };
  }
}
