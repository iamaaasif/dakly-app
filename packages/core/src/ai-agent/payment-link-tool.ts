import { createPaymentLinkTool } from '@dakly/contracts/ai-agent-tools';

import type { OrderPaymentLinksService } from '../payments/order-payment-links.service';
import type { ToolScope } from './tool-scope';

export async function createPaymentLink(
  links: OrderPaymentLinksService,
  { storeId, contactId, chat, paymentLinkAuthorized }: ToolScope,
  raw: unknown,
) {
  const { orderNumber } = createPaymentLinkTool.input.parse(raw);
  if (!chat || !paymentLinkAuthorized) return { error: 'PAYMENT_LINK_NOT_REQUESTED' };
  const link = await links.createDeliveryAdvanceForBuyer(storeId, contactId, orderNumber);
  return { orderNumber, paymentUrl: link.url, amountTaka: link.amountPoisha / 100 };
}
