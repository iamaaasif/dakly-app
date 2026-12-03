import { describe, expect, it } from 'vitest';

import { evalPaymentUrl, paymentLinkGoldenCases } from '../golden-set.payment-links';
import { runFixtureTool } from './fixture-tools';

describe('Nagad golden cases', () => {
  it.each(paymentLinkGoldenCases)(
    'has a buyer order and the exact advance fixture for $id',
    (golden) => {
      const context = {
        customerText: golden.question,
        paymentAdvanceTaka: golden.paymentAdvanceTaka,
        suggestAddOns: false,
      };
      expect(runFixtureTool('get_my_orders', '{}', context)).toMatchObject({
        orders: [{ orderNumber: 7 }],
      });
      expect(runFixtureTool('create_payment_link', '{"orderNumber":7}', context)).toEqual({
        orderNumber: 7,
        amountTaka: 60,
        paymentUrl: evalPaymentUrl,
      });
      expect(runFixtureTool('create_payment_link', '{"orderNumber":8}', context)).toHaveProperty(
        'error',
      );
    },
  );
});
