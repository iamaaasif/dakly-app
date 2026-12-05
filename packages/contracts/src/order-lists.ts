export const orderSources = [
  'messenger',
  'instagram',
  'whatsapp',
  'website',
  'comment',
  'order_link',
  'manual',
  'pos_csv',
  'shopify',
  'woocommerce',
  'khata_import',
] as const;

export const couriers = ['steadfast', 'pathao', 'redx', 'own_delivery', 'other'] as const;

export const orderTabs = [
  'to_confirm',
  'on_hold',
  'to_pack',
  'with_courier',
  'delivered',
  'returned',
] as const;

export const orderSorts = ['newest', 'oldest'] as const;

// Fulfilment and money are separate fields. Allowed moves are in orders/order-stage.ts.
export const orderStages = [
  'to_confirm',
  'on_hold',
  'to_pack',
  'with_courier',
  'delivered',
  'partially_delivered',
  'returned',
  'cancelled',
] as const;

export const orderPaymentStatuses = [
  'cod_pending',
  'advance_requested',
  'advance_paid',
  'paid',
  'cod_collected',
  'refund_due',
  'refunded',
] as const;

export type OrderStage = (typeof orderStages)[number];

export const editableOrderStages: readonly OrderStage[] = ['to_confirm', 'on_hold', 'to_pack'];
export const editablePaymentStatuses: readonly (typeof orderPaymentStatuses)[number][] = [
  'cod_pending',
  'advance_paid',
];
