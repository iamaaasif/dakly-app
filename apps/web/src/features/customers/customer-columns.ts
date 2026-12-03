import type { ContactSource } from '@dakly/contracts/contacts';

export const orderColumns = ['orders', 'spent', 'last_purchase'] as const;

// Customer and Type always show.
export const customerColumns = [
  'phone',
  'whatsapp',
  'email',
  'location',
  ...orderColumns,
  'source',
  'tags',
  'consent',
] as const;
export type CustomerColumn = (typeof customerColumns)[number];

export const customerColumnLabels: Record<CustomerColumn, string> = {
  phone: 'Phone',
  whatsapp: 'WhatsApp',
  email: 'Email',
  location: 'Location',
  orders: 'Orders',
  spent: 'Spent',
  last_purchase: 'Last purchase',
  source: 'Source',
  tags: 'Tags',
  consent: 'Consent',
};

export const defaultCustomerColumns: CustomerColumn[] = [
  'phone',
  'whatsapp',
  'email',
  'location',
  ...orderColumns,
  'source',
  'tags',
];

export const contactSourceLabels: Record<ContactSource, string> = {
  messenger: 'Messenger',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  website: 'Website',
  comment: 'Comment',
  order_link: 'Order link',
  manual: 'Added by hand',
  voice: 'Added by voice',
  import: 'Import',
  shopify: 'Shopify',
  woocommerce: 'WooCommerce',
  pos: 'Shop sale',
  khata_import: 'Khata import',
};

// An absent `columns` address value means the defaults; an empty one means none.
export function parseCustomerColumns(value: string | undefined): CustomerColumn[] {
  if (value === undefined) return defaultCustomerColumns;
  const chosen = value.split(',');
  return customerColumns.filter((column) => chosen.includes(column));
}

export function customerColumnsParam(columns: CustomerColumn[]): string | undefined {
  return columns.join(',') === defaultCustomerColumns.join(',') ? undefined : columns.join(',');
}
