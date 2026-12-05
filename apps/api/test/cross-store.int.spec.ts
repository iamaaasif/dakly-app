import 'reflect-metadata';
import { createHash, createHmac, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

import { LLM_DRIVER } from '@dakly/core/ai/ai.config';
import { AiService } from '@dakly/core/ai/ai.service';
import { KnowledgeIndexService } from '@dakly/core/ai/knowledge/knowledge-index.service';
import { KnowledgeRepository } from '@dakly/core/ai/knowledge/knowledge.repository';
import { KnowledgeSearchService } from '@dakly/core/ai/knowledge-search.service';
import { AnalyticsService } from '@dakly/core/analytics/analytics.service';
import { CampaignApprovalService } from '@dakly/core/campaigns/campaign-approval.service';
import { META_CHANNEL_DRIVER } from '@dakly/core/channels/meta-channel-driver';
import { DeliveryService } from '@dakly/core/delivery/delivery.service';
import { EmailService } from '@dakly/core/email/email.service';
import { NotificationStreamService } from '@dakly/core/notifications/notification-stream.service';
import { NotificationsService } from '@dakly/core/notifications/notifications.service';
import { BillingPaymentStartService } from '@dakly/core/payments/billing-payment-start.service';
import { CUSTOMER_PAYMENT_BOT_CHECK } from '@dakly/core/payments/customer-nagad-checkout.service';
import { type buildPaymentDrivers, PAYMENT_DRIVERS } from '@dakly/core/payments/payment-drivers';
import { PaymentsService } from '@dakly/core/payments/payments.service';
import { RateLimiter } from '@dakly/core/platform/cache/rate-limiter';
import { ValkeyClient } from '@dakly/core/platform/cache/valkey-client';
import { Clock } from '@dakly/core/platform/clock';
import { loadEnv, resetEnvForTests } from '@dakly/core/platform/config/env';
import { EnvelopeEncryption } from '@dakly/core/platform/crypto/envelope-encryption';
import { DATABASE_CONNECTION } from '@dakly/core/platform/database/database.tokens';
import { StoreTransaction } from '@dakly/core/platform/database/store-transaction';
import {
  type createFileStorageDriver,
  FILE_STORAGE_DRIVER,
} from '@dakly/core/platform/file-storage/file-storage.provider';
import { UploadSafetyService } from '@dakly/core/platform/file-storage/upload-safety.service';
import { createHttpServer } from '@dakly/core/platform/http/http-server';
import { registerSessionCookies, SESSION_COOKIE } from '@dakly/core/platform/http/session-cookie';
import { OutboxService } from '@dakly/core/platform/outbox/outbox.service';
import type { ProductsService } from '@dakly/core/products/products.service';
import { SessionsService } from '@dakly/core/sessions/sessions.service';
import { SmsService } from '@dakly/core/sms/sms.service';
import { UsageService } from '@dakly/core/usage/usage.service';
import { WebsiteChannelService } from '@dakly/core/website-channel/website-channel.service';

import { AppModule } from '../src/app.module';
import { isolationBoundaries } from './isolation-boundaries';
import { type Actor, IsolationFixture, type Shop, uniquePhone } from './isolation-fixture';
import { IsolationInventory } from './isolation-inventory';
import { captureRequestLogs } from './request-log-sink';

const permissions = {
  areas: { customers: 'view' },
  seeFullPhone: false,
  exportLists: false,
  refund: false,
};
const phone = () => uniquePhone('018');
const fixtures = new Map<string, () => Promise<void>>();
let app: NestFastifyApplication, f: IsolationFixture;
const inventory = new IsolationInventory();
const requireFromApi = createRequire(resolve('package.json'));
const requireFromCore = createRequire(requireFromApi.resolve('@dakly/core/sms/sms.service'));
const { releaseOneMessagingChannels } = requireFromCore('@dakly/contracts/channels') as {
  releaseOneMessagingChannels: string[];
};

// The built Nest services read this same CommonJS export. Route fixtures run in series.
async function withSmsAvailable<Result>(work: () => Promise<Result>) {
  if (releaseOneMessagingChannels.includes('sms')) return work();
  releaseOneMessagingChannels.push('sms');
  try {
    return await work();
  } finally {
    releaseOneMessagingChannels.pop();
  }
}

function fixture(route: string, run: () => Promise<void>) {
  fixtures.set(route, run);
}
function smsFixture(route: string, run: () => Promise<void>) {
  fixture(route, () => withSmsAvailable(run));
}
async function pair() {
  return { a: await f.shop(), b: await f.shop() };
}
async function success(
  shop: Shop,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  status: number,
  payload?: object,
) {
  const result = await f.request(shop.owner, method, url, payload);
  expect(result.statusCode, result.body).toBe(status);
  return result;
}
async function smsComingSoon(shop: Shop, url: string, payload?: object) {
  const result = await success(shop, 'POST', url, 409, payload);
  expect(result.json()).toMatchObject({
    error: { code: 'SMS_COMING_SOON', message: 'SMS is coming soon.' },
  });
}
async function hidden(
  shop: Shop,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: (id: string) => string,
  id: string,
  payload?: (id: string) => object,
) {
  const foreign = await f.request(shop.owner, method, url(id), payload?.(id));
  const absent = randomUUID();
  const missing = await f.request(shop.owner, method, url(absent), payload?.(absent));
  expect(foreign.statusCode, foreign.body).toBe(404);
  expect(missing.statusCode, missing.body).toBe(404);
  expect(foreign.json()).toEqual(missing.json());
}
async function contact(shop: Shop) {
  const result = await success(shop, 'POST', '/contacts', 201, { name: 'রিনা', phone: phone() });
  expect(result.json().name).toBe('রিনা');
  return result.json().id as string;
}
async function role(shop: Shop) {
  return (await success(shop, 'POST', '/roles', 201, { name: 'সহায়তা', permissions })).json()
    .id as string;
}
async function smsCredits(shop: Shop, quantity: number) {
  const id = randomUUID();
  await f.admin.pool.query(
    "insert into wallet_ledger(id,store_id,wallet,revision,kind,quantity_delta,balance_quantity_after,idempotency_key,actor_type) values($1::uuid,$2,'sms_credits',1,'top_up',$3,$3,$1::text,'system')",
    [id, shop.id, quantity],
  );
  return id;
}
async function order(shop: Shop, number = 1001): Promise<string> {
  const id = randomUUID();
  await f.admin.pool.query(
    `insert into orders (id,store_id,number,source,created_by_type,recipient_name,
       recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,cod_amount_poisha)
     values($1,$2,$4,'manual','user','রিনা',$3,'ধানমন্ডি','Dhaka',9000,9000)`,
    [id, shop.id, shop.owner.phone, number],
  );
  return id;
}

async function orderVariant(shop: Shop): Promise<string> {
  const result = await success(shop, 'POST', '/products', 201, {
    name: 'পাঞ্জাবি',
    pricePoisha: 125000,
    isStockTracked: false,
  });
  return result.json().variants[0].id as string;
}

fixture('POST /orders', async () => {
  const { a, b } = await pair();
  const ownVariant = await orderVariant(b);
  const foreignVariant = await orderVariant(a);
  const ownBuyer = await contact(b);
  const foreignBuyer = await contact(a);
  await deliveryZone(b);
  await f.admin.pool.query('insert into store_counters(store_id) values ($1)', [b.id]);
  const input = (contactId: string, variantId: string) => ({
    buyer: { contactId },
    recipient: { name: 'রিনা', phone: b.owner.phone, address: 'ধানমন্ডি', areaId: 301 },
    items: [{ variantId, quantity: 1 }],
  });
  const create = (payload: object, key = randomUUID()) =>
    f.request(b.member, 'POST', '/orders', payload, { 'idempotency-key': key });
  const before = await f.row('product_variants', foreignVariant);
  const buyerBefore = await f.row('contacts', foreignBuyer);
  for (const [foreign, missing] of [
    [input(foreignBuyer, ownVariant), input(randomUUID(), ownVariant)],
    [input(ownBuyer, foreignVariant), input(ownBuyer, randomUUID())],
  ] as const) {
    const denied = await create(foreign);
    const absent = await create(missing);
    expect(denied.statusCode, denied.body).toBe(404);
    expect(absent.statusCode, absent.body).toBe(404);
    expect(denied.json()).toEqual(absent.json());
  }
  expect(await f.row('product_variants', foreignVariant)).toEqual(before);
  expect(await f.row('contacts', foreignBuyer)).toEqual(buyerBefore);
  const key = randomUUID();
  const goodInput = input(ownBuyer, ownVariant);
  const created = await create(goodInput, key);
  expect(created.statusCode, created.body).toBe(201);
  expect(created.json()).toMatchObject({
    number: 1001,
    buyerContactId: ownBuyer,
    stage: 'to_confirm',
  });
  expect((await create(goodInput, key)).json()).toEqual(created.json());
  expect((await f.request(b.member, 'POST', '/orders', goodInput)).statusCode).toBe(400);
  const ownPhone = phone();
  const captured = await create({
    ...goodInput,
    buyer: { name: 'Rahim' },
    recipient: { ...goodInput.recipient, phone: ownPhone },
  });
  expect(captured.statusCode, captured.body).toBe(201);
  const buyerId = captured.json().buyerContactId;
  expect(await f.row('contacts', buyerId)).toMatchObject({ phone: ownPhone });
  const profileEdit = await f.request(b.member, 'PATCH', `/contacts/${buyerId}`, { name: 'Karim' });
  expect(profileEdit.statusCode).toBe(403);
});

fixture('PATCH /orders/:orderId', async () => {
  const { a, b } = await pair();
  const foreignId = await order(a);
  const ownId = await order(b);
  const variantId = await orderVariant(b);
  const edit = { items: [{ variantId, quantity: 2 }] };
  const before = await f.row('orders', foreignId);
  expect((await success(b, 'PATCH', `/orders/${ownId}`, 200, edit)).json()).toMatchObject({
    id: ownId,
    items: [{ variantId, quantity: 2 }],
    itemsSubtotalPoisha: 250000,
  });
  await hidden(
    b,
    'PATCH',
    (value) => `/orders/${value}`,
    foreignId,
    () => edit,
  );
  expect(await f.row('orders', foreignId)).toEqual(before);
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'PATCH', `/orders/${ownId}`, edit)).statusCode).toBe(403);
});

fixture('GET /orders', async () => {
  const { a, b } = await pair();
  const ownA = await order(a);
  const ownB = await order(b);
  for (const [shop, id] of [
    [a, ownA],
    [b, ownB],
  ] as const) {
    const result = await success(shop, 'GET', '/orders?stage=to_confirm', 200);
    expect(result.json()).toMatchObject({ items: [{ id }], counts: { to_confirm: 1 } });
    expect(result.json().items).toHaveLength(1);
  }
  for (const shop of [a, b])
    expect(
      (await success(shop, 'GET', `/orders?buyerContactId=${randomUUID()}`, 200)).json().items,
    ).toEqual([]);
  await f.admin.pool.query("update stores set time_zone='America/New_York' where id=$1", [b.id]);
  await f.admin.pool.query(
    `update orders set stage='delivered', source='whatsapp', courier='pathao',
      created_at=case when id=$1 then '2026-11-16T18:00:00Z'::timestamptz
                      else '2026-11-18T04:59:59Z'::timestamptz end
      where id in ($1,$2)`,
    [ownA, ownB],
  );
  const filtered =
    '/orders?stage=delivered&source=whatsapp&courier=pathao&createdFrom=2026-11-17&createdThrough=2026-11-17';
  for (const [shop, id] of [
    [a, ownA],
    [b, ownB],
  ] as const) {
    expect((await success(shop, 'GET', filtered, 200)).json().items).toEqual([
      expect.objectContaining({ id }),
    ]);
  }
  await f.admin.pool.query("update orders set created_at='2026-11-18T05:00:00Z' where id=$1", [
    ownB,
  ]);
  expect((await success(b, 'GET', filtered, 200)).json().items).toEqual([]);
  for (const unmatched of [
    filtered.replace('source=whatsapp', 'source=manual'),
    filtered.replace('courier=pathao', 'courier=redx'),
    filtered.replaceAll('2026-11-17', '2026-11-18'),
    filtered.replace(
      '&createdFrom=2026-11-17&createdThrough=2026-11-17',
      '&createdThrough=2026-11-16',
    ),
  ]) {
    expect((await success(a, 'GET', unmatched, 200)).json().items).toEqual([]);
  }
});

fixture('GET /orders/catalogue', async () => {
  const { a, b } = await pair();
  const own = (
    await success(b, 'POST', '/products', 201, {
      name: 'Panjabi',
      pricePoisha: 125000,
      isStockTracked: true,
    })
  ).json();
  const foreign = await success(a, 'POST', '/products', 201, {
    name: 'Panjabi',
    pricePoisha: 80000,
  });
  expect(foreign.statusCode).toBe(201);
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'GET', '/orders/catalogue')).statusCode).toBe(403);
  const role = (
    await success(b, 'POST', '/roles', 201, {
      name: 'Order desk',
      permissions: { ...permissions, areas: { orders: 'edit' } },
    })
  ).json();
  await success(b, 'PATCH', `/members/${b.membership}`, 200, { roleId: role.id });
  expect((await f.request(b.member, 'GET', '/products')).statusCode).toBe(403);
  const catalogue = await f.request(b.member, 'GET', '/orders/catalogue?search=Panjabi');
  expect(catalogue.statusCode).toBe(200);
  expect(catalogue.json()).toEqual({
    items: [
      {
        id: own.id,
        name: 'Panjabi',
        isStockTracked: true,
        stockStatus: 'in_stock',
        variants: [
          {
            id: own.variants[0].id,
            title: own.variants[0].title,
            isDefault: true,
            pricePoisha: 125000,
            compareAtPricePoisha: null,
            available: 0,
            photoUrl: null,
          },
        ],
      },
    ],
    nextCursor: null,
  });
});

fixture('GET /orders/catalogue/stock', async () => {
  const { a, b } = await pair();
  const product = (
    await success(b, 'POST', '/products', 201, {
      name: 'Tracked Panjabi',
      pricePoisha: 125000,
      isStockTracked: true,
    })
  ).json();
  const own = product.variants[0].id as string;
  const foreign = await orderVariant(a);
  await f.admin.pool.query(
    "update product_variants set on_hand=7,reserved=3,status='archived' where store_id=$1 and id=$2",
    [b.id, own],
  );
  const url = `/orders/catalogue/stock?variantIds=${own},${foreign},${randomUUID()}`;
  expect((await success(b, 'GET', url, 200)).json()).toEqual([{ variantId: own, available: 4 }]);
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'GET', url)).statusCode).toBe(403);
});

fixture('GET /orders/catalogue/:productId', async () => {
  const { a, b } = await pair();
  const product = (
    await success(a, 'POST', '/products', 201, {
      name: 'Panjabi',
      pricePoisha: 125000,
    })
  ).json();
  await f.admin.pool.query(
    "insert into product_variants (id,store_id,product_id,title,status) values ($1,$2,$3,'Old size','archived')",
    [randomUUID(), a.id, product.id],
  );
  const url = (id: string) => `/orders/catalogue/${id}`;
  expect((await success(a, 'GET', url(product.id), 200)).json()).toMatchObject({
    id: product.id,
    variants: [{ id: product.variants[0].id, pricePoisha: 125000 }],
  });
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    a.membership,
  ]);
  expect((await f.request(a.member, 'GET', url(product.id))).statusCode).toBe(403);
  await hidden(b, 'GET', url, product.id);
  await success(a, 'DELETE', `/products/${product.id}`, 204);
  await hidden(a, 'GET', url, product.id);
});

fixture('GET /orders/export', async () => {
  const { a, b } = await pair();
  for (const [shop, productName] of [
    [a, 'Shop A cotton scarf'],
    [b, 'Shop B silk scarf'],
  ] as const) {
    const orderId = await order(shop);
    const variantId = await orderVariant(shop);
    await f.admin.pool.query(
      `insert into order_items (id,store_id,order_id,variant_id,product_name,variant_title,
        quantity,unit_price_poisha,is_stock_tracked)
       values ($1,$2,$3,$4,$5,'Default',1,9000,false)`,
      [randomUUID(), shop.id, orderId, variantId, productName],
    );
  }
  const url = '/orders/export?format=csv';
  for (const [shop, own, foreign] of [
    [a, 'Shop A cotton scarf', 'Shop B silk scarf'],
    [b, 'Shop B silk scarf', 'Shop A cotton scarf'],
  ] as const) {
    const result = await success(shop, 'GET', url, 200);
    expect(result.headers['x-row-count']).toBe('1');
    expect(result.payload).toContain(own);
    expect(result.payload).not.toContain(foreign);
  }
});

fixture('GET /orders/:orderId', async () => {
  const { a, b } = await pair();
  const id = await order(a);
  expect((await success(a, 'GET', `/orders/${id}`, 200)).json()).toMatchObject({
    id,
    items: [],
    timeline: [],
  });
  const restricted = await f.request(a.member, 'GET', `/orders/${id}`);
  expect(restricted.statusCode, restricted.body).toBe(200);
  expect(restricted.json().recipientPhone).toBe(
    `${a.owner.phone.slice(0, 5)}-XXX${a.owner.phone.slice(-3)}`,
  );
  await hidden(b, 'GET', (value) => `/orders/${value}`, id);
});

fixture('GET /orders/:orderId/invoice', async () => {
  const { a, b } = await pair();
  const id = await order(a);
  const url = (value: string) => `/orders/${value}/invoice`;
  await f.admin.pool.query(
    "update stores set name='Mirpur Shop', phone='01701000015' where id=$1",
    [a.id],
  );
  const readOnlyRole = await success(a, 'POST', '/roles', 201, {
    name: 'Print orders',
    permissions: { ...permissions, areas: { orders: 'view' } },
  });
  await f.admin.pool.query('update memberships set built_in_role=null,role_id=$2 where id=$1', [
    a.membership,
    readOnlyRole.json().id,
  ]);
  const restricted = await f.request(a.member, 'GET', url(id));
  expect(restricted.statusCode, restricted.body).toBe(200);
  expect(restricted.json()).toMatchObject({
    number: 1001,
    store: { name: 'Mirpur Shop', phone: '01701000015', timeZone: 'Asia/Dhaka' },
    recipientPhone: `${a.owner.phone.slice(0, 5)}-XXX${a.owner.phone.slice(-3)}`,
    items: [],
    codAmountPoisha: 9000,
  });
  expect((await f.request(a.member, 'GET', '/store')).statusCode).toBe(403);

  const productId = randomUUID();
  const variantId = randomUUID();
  const returnedVariantId = randomUUID();
  await f.admin.pool.query(
    "insert into products (id,store_id,name,price_poisha) values ($1,$2,'পাঞ্জাবি',3500)",
    [productId, a.id],
  );
  await f.admin.pool.query(
    "insert into product_variants (id,store_id,product_id,title) values ($1,$2,$3,'M'),($4,$2,$3,'L')",
    [variantId, a.id, productId, returnedVariantId],
  );
  await f.admin.pool.query(
    `insert into order_items (id, store_id, order_id, variant_id, product_name, variant_title,
       quantity, unit_price_poisha, line_discount_poisha, delivered_quantity,
       delivered_line_discount_poisha, is_stock_tracked)
     values ($1, $2, $3, $4, 'পাঞ্জাবি', 'M', 3, 3200, 600, 2, 400, false),
            ($5, $2, $3, $6, 'পাঞ্জাবি', 'L', 1, 3200, 200, 0, 0, false)`,
    [randomUUID(), a.id, id, variantId, randomUUID(), returnedVariantId],
  );
  await f.admin.pool.query(
    `update orders set stage='partially_delivered', order_discount_poisha=900,
       delivered_items_subtotal_poisha=6000, delivered_order_discount_poisha=600,
       cod_amount_poisha=5400 where id=$1`,
    [id],
  );
  expect((await success(a, 'GET', url(id), 200)).json()).toMatchObject({
    isPartialDelivery: true,
    itemsSubtotalPoisha: 6000,
    orderDiscountPoisha: 600,
    codAmountPoisha: 5400,
    items: [
      { productName: 'পাঞ্জাবি', quantity: 2, unitPricePoisha: 3200, lineDiscountPoisha: 400 },
    ],
  });

  await hidden(b, 'GET', url, id);
  await f.admin.pool.query(
    "update memberships set role_id=null,built_in_role='marketer' where id=$1",
    [a.membership],
  );
  expect((await f.request(a.member, 'GET', url(id))).statusCode).toBe(403);
});

fixture('GET /orders/shipping-labels', async () => {
  const { a, b } = await pair();
  const cod = await order(a);
  const paid = await order(a, 1002);
  const returned = await order(a, 1003);
  const cancelled = await order(a, 1004);
  const foreign = await order(b);
  const url = (...ids: string[]) => `/orders/shipping-labels?orderIds=${ids.join(',')}`;
  const variantId = await orderVariant(a);
  await f.admin.pool.query(
    "update stores set name='Mirpur Shop', phone='01701000015' where id=$1",
    [a.id],
  );
  await f.admin.pool.query(
    "update orders set payment_status='cod_collected', cod_collected_poisha=9000 where id=$1",
    [paid],
  );
  await f.admin.pool.query(
    "update orders set stage='returned', payment_status='refund_due', cod_collected_poisha=9000 where id=$1",
    [returned],
  );
  await f.admin.pool.query(
    "update orders set stage='cancelled', cancel_reason='customer_cancelled' where id=$1",
    [cancelled],
  );
  await f.admin.pool.query(
    `insert into order_items (id, store_id, order_id, variant_id, product_name, variant_title,
       quantity, unit_price_poisha, delivered_quantity, is_stock_tracked)
     values ($1, $2, $3, $4, 'পাঞ্জাবি', 'M', 4, 3200, 2, false),
            ($5, $2, $6, $4, 'পাঞ্জাবি', 'M', 3, 3200, null, false)`,
    [randomUUID(), a.id, cod, variantId, randomUUID(), paid],
  );
  const readOnlyRole = await success(a, 'POST', '/roles', 201, {
    name: 'Print shipping labels',
    permissions: { ...permissions, areas: { orders: 'view' } },
  });
  await f.admin.pool.query('update memberships set built_in_role=null,role_id=$2 where id=$1', [
    a.membership,
    readOnlyRole.json().id,
  ]);
  const restricted = await f.request(a.member, 'GET', url(paid, cod, returned, cancelled));
  expect(restricted.statusCode, restricted.body).toBe(403);
  expect(restricted.json()).toEqual({
    error: {
      code: 'ORDER_SHIPPING_LABELS_PHONE_REQUIRED',
      message: 'You need full phone access to print labels',
    },
  });

  await f.admin.pool.query('update roles set can_see_full_phone=true where id=$1', [
    readOnlyRole.json().id,
  ]);
  const eligible = await f.request(a.member, 'GET', url(paid, cod, returned, cancelled));
  expect(eligible.statusCode, eligible.body).toBe(200);
  expect(eligible.headers['cache-control']).toBe('no-store');
  expect(eligible.json()).toMatchObject({
    store: { name: 'Mirpur Shop', phone: '01701000015' },
    labels: [
      { id: paid, number: 1002, itemCount: 3, codDuePoisha: 0 },
      {
        id: cod,
        number: 1001,
        recipientName: 'রিনা',
        recipientPhone: a.owner.phone,
        recipientAddress: 'ধানমন্ডি',
        recipientDistrict: 'Dhaka',
        itemCount: 2,
        codDuePoisha: 9000,
      },
      { id: returned, number: 1003, codDuePoisha: 0 },
      { id: cancelled, number: 1004, codDuePoisha: 0 },
    ],
  });
  await f.admin.pool.query('update orders set cod_collected_poisha=3000 where id=$1', [paid]);
  expect((await success(a, 'GET', url(paid), 200)).json().labels).toMatchObject([
    { id: paid, codDuePoisha: 6000 },
  ]);
  expect((await success(a, 'GET', url(cod), 200)).json().labels[0].recipientPhone).toBe(
    a.owner.phone,
  );
  expect((await success(b, 'GET', url(foreign), 200)).json().labels).toMatchObject([
    { id: foreign },
  ]);
  await hidden(a, 'GET', (id) => url(cod, id), foreign);

  expect((await f.request(a.owner, 'GET', url('bad-id'))).statusCode).toBe(400);
  expect((await f.request(a.owner, 'GET', url(...Array<string>(101).fill(cod)))).statusCode).toBe(
    400,
  );
  await f.admin.pool.query(
    "update memberships set role_id=null,built_in_role='marketer' where id=$1",
    [a.membership],
  );
  expect((await f.request(a.member, 'GET', url(cod))).statusCode).toBe(403);
});

fixture('POST /orders/:orderId/courier', async () => {
  const { a, b } = await pair();
  const foreign = await order(a);
  const own = await order(b);
  await f.admin.pool.query("update orders set stage='to_pack' where id=any($1::uuid[])", [
    [foreign, own],
  ]);
  const url = (id: string) => `/orders/${id}/courier`;
  const input = { courier: 'other', courierOtherName: 'Local rider', trackingCode: 'DP123' };
  const before = await f.row('orders', foreign);
  expect((await success(b, 'POST', url(own), 200, input)).json()).toMatchObject({
    stage: 'with_courier',
    courier: 'other',
    courierOtherName: 'Local rider',
    trackingCode: 'DP123',
    shippedByUserId: b.owner.id,
  });
  await hidden(b, 'POST', url, foreign, () => input);
  expect(await f.row('orders', foreign)).toEqual(before);
});

fixture('POST /orders/:orderId/cod-collected', async () => {
  const { a, b } = await pair();
  const foreign = await order(a);
  const own = await order(b);
  await f.admin.pool.query("update orders set stage='delivered' where id=any($1::uuid[])", [
    [foreign, own],
  ]);
  const url = (id: string) => `/orders/${id}/cod-collected`;
  const input = { amountPoisha: 9000 };
  const before = await f.row('orders', foreign);
  expect((await success(b, 'POST', url(own), 200, input)).json()).toMatchObject({
    stage: 'delivered',
    paymentStatus: 'cod_collected',
    codCollectedPoisha: 9000,
  });
  await hidden(b, 'POST', url, foreign, () => input);
  expect(await f.row('orders', foreign)).toEqual(before);
});

async function paymentCredential(shop: Shop) {
  const id = randomUUID();
  await f.admin.pool.query(
    `insert into payment_gateway_credentials (id,store_id,gateway,mode,account_label,ciphertext,key_version)
     values ($1,$2,'nagad','live','Shop merchant','\\x00',1)`,
    [id, shop.id],
  );
  return id;
}

fixture('GET /payment-gateways/nagad', async () => {
  const { a, b } = await pair();
  const url = '/payment-gateways/nagad';
  const callbackUrl = new URL('/api/webhooks/payments/nagad', loadEnv().WEB_ORIGINS[0]).href;
  const id = await paymentCredential(a);
  expect((await success(a, 'GET', url, 200)).json()).toEqual({
    accounts: [{ id, mode: 'live', status: 'connected' }],
    callbackUrl,
  });
  expect((await success(b, 'GET', url, 200)).json()).toEqual({ accounts: [], callbackUrl });
  expect((await f.request(a.member, 'GET', url)).statusCode).toBe(403);
});

fixture('POST /payment-gateways/nagad', async () => {
  const { a, b } = await pair();
  const url = '/payment-gateways/nagad';
  const callbackUrl = new URL('/api/webhooks/payments/nagad', loadEnv().WEB_ORIGINS[0]).href;
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const input = {
    mode: 'sandbox',
    merchantId: 'fixture-merchant',
    merchantPrivateKey: privateKey,
    nagadPublicKey: publicKey,
  };
  expect((await f.request(a.member, 'POST', url, input)).statusCode).toBe(403);
  await success(b, 'POST', url, 400, { ...input, storeId: a.id });
  await success(a, 'POST', url, 400, { ...input, merchantId: 'invalid/path' });
  const invalid = await success(a, 'POST', url, 400, { ...input, merchantPrivateKey: 'invalid' });
  expect(invalid.json().error.code).toBe('PAYMENT_NAGAD_KEYS_INVALID');
  const connected = (await success(a, 'POST', url, 201, input)).json();
  expect(connected).toEqual({ id: expect.any(String), mode: 'sandbox', status: 'connected' });
  const repeated = await success(a, 'POST', url, 409, input);
  expect(repeated.json().error.code).toBe('PAYMENT_NAGAD_ALREADY_CONNECTED');
  expect((await success(b, 'GET', url, 200)).json()).toEqual({ accounts: [], callbackUrl });
  const { rows } = await f.admin.pool.query(
    'select store_id, ciphertext, key_version from payment_gateway_credentials where id=$1',
    [connected.id],
  );
  expect(rows[0]).toMatchObject({ store_id: a.id, key_version: expect.any(Number) });
  expect(rows[0].ciphertext.toString()).not.toContain(input.merchantId);
  const audit = await f.admin.pool.query(
    "select after from audit_log where store_id=$1 and action='payment_gateway.connected' and entity_id=$2",
    [a.id, connected.id],
  );
  expect(audit.rows).toEqual([{ after: { state: 'sandbox' } }]);
});

fixture('POST /payment-gateways/nagad/:credentialId/replace', async () => {
  const { a, b } = await pair();
  const id = await paymentCredential(a);
  const url = (credentialId: string) => `/payment-gateways/nagad/${credentialId}/replace`;
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const input = {
    merchantId: 'replacement-merchant',
    merchantPrivateKey: privateKey,
    nagadPublicKey: publicKey,
  };
  await hidden(b, 'POST', url, id, () => input);
  expect((await f.request(a.member, 'POST', url(id), input)).statusCode).toBe(403);
  const old = await f.row('payment_gateway_credentials', id);
  await success(a, 'POST', url(id), 400, { ...input, merchantPrivateKey: 'invalid' });
  expect(await f.row('payment_gateway_credentials', id)).toEqual(old);

  const [first, second] = await Promise.all([
    f.request(a.owner, 'POST', url(id), input),
    f.request(a.owner, 'POST', url(id), input),
  ]);
  expect([first.statusCode, second.statusCode].sort()).toEqual([201, 404]);
  const account = (first.statusCode === 201 ? first : second).json();
  expect(account).toEqual({ id: expect.any(String), mode: 'live', status: 'connected' });
  expect(account.id).not.toBe(id);
  expect((await success(a, 'GET', '/payment-gateways/nagad', 200)).json().accounts).toEqual([
    account,
  ]);
  const retired = await f.row('payment_gateway_credentials', id);
  expect(retired).toMatchObject({ ...old, status: 'disconnected', updated_at: expect.any(String) });

  const { rows } = await f.admin.pool.query(
    "select after from audit_log where store_id=$1 and action='payment_gateway.replaced' and entity_id=$2",
    [a.id, account.id],
  );
  expect(rows).toEqual([{ after: { state: 'live' } }]);
});

fixture('POST /orders/:orderId/payment-links', async () => {
  const { a, b } = await pair();
  const foreign = await order(a);
  const own = await order(b);
  const credentialId = await paymentCredential(b);
  const url = (id: string) => `/orders/${id}/payment-links`;
  const input = { gateway: 'nagad', credentialId, kind: 'advance', amountPoisha: 3000 };
  const before = await f.row('orders', foreign);
  expect((await success(b, 'POST', url(own), 201, input)).json()).toMatchObject({
    amountPoisha: 3000,
    kind: 'advance',
    status: 'created',
  });
  await hidden(b, 'POST', url, foreign, () => input);
  expect(await f.row('orders', foreign)).toEqual(before);
  const other = await f.request(b.owner, 'POST', url(own), {
    ...input,
    credentialId: randomUUID(),
  });
  expect(other.statusCode, other.body).toBe(409);
});

fixture('GET /l/pay/:code/quote', async () => {
  const { a, b } = await pair();
  const orderId = await order(a);
  const credentialId = await paymentCredential(a);
  const created = await success(a, 'POST', `/orders/${orderId}/payment-links`, 201, {
    gateway: 'nagad',
    credentialId,
    kind: 'advance',
    amountPoisha: 3000,
  });
  const link = created.json();
  const code = new URL(link.url).pathname.split('/').at(-1)!;
  const quoteUrl = (value: string) => `/l/pay/${value}/quote`;
  expect(new URL(link.url).pathname).toMatch(/\/pay\/[a-f0-9-]{36}$/);

  const anonymous = await app.inject({ url: quoteUrl(code) });
  expect(anonymous.statusCode, anonymous.body).toBe(200);
  expect(anonymous.headers['cache-control']).toBe('no-store');
  expect(anonymous.headers['referrer-policy']).toBe('no-referrer');
  expect(anonymous.json()).toEqual({
    amountPoisha: 3000,
    expiresAt: link.expiresAt,
    status: 'created',
  });
  const otherShop = await success(b, 'GET', `${quoteUrl(code)}?storeId=${b.id}`, 200);
  expect(otherShop.json()).toEqual(anonymous.json());

  const absent = await app.inject({ url: quoteUrl(randomUUID()) });
  expect(absent.statusCode, absent.body).toBe(404);
  expect(absent.json().error.code).toBe('PAYMENT_LINK_NOT_FOUND');
  const publicId = await app.inject({ url: quoteUrl(link.id) });
  expect(publicId.statusCode, publicId.body).toBe(400);
  expect(publicId.json().error.code).toBe('VALIDATION_FAILED');
  await f.admin.pool.query('update orders set manual_advance_paid_poisha=null where id=$1', [
    orderId,
  ]);
  const untracked = await app.inject({ url: quoteUrl(code) });
  expect(untracked.statusCode).toBe(404);
  expect(untracked.json()).toEqual(absent.json());
  await f.admin.pool.query('update orders set manual_advance_paid_poisha=0 where id=$1', [orderId]);

  const malformed = await app.inject({ url: quoteUrl('not-a-uuid') });
  expect(malformed.statusCode).toBe(400);

  const merchantReference = randomUUID();
  await f.admin.pool.query('update payment_intents set merchant_reference=$1 where id=$2', [
    merchantReference,
    link.id,
  ]);
  const merchant = await app.inject({ url: quoteUrl(merchantReference) });
  expect(merchant.statusCode, merchant.body).toBe(404);
  expect(merchant.json()).toEqual(absent.json());

  const limiter = vi.spyOn(app.get(RateLimiter), 'consume');
  try {
    limiter.mockResolvedValueOnce({ allowed: false, retryAfter: 60 });
    const limited = await app.inject({ url: quoteUrl(code) });
    expect(limited.statusCode, limited.body).toBe(429);
    expect(limited.json().error.code).toBe('PAYMENT_LINK_RATE_LIMITED');
  } finally {
    limiter.mockRestore();
  }

  await f.admin.pool.query('update payment_gateway_credentials set status=$1 where id=$2', [
    'needs_attention',
    credentialId,
  ]);
  const disabledAccount = await app.inject({ url: quoteUrl(code) });
  expect(disabledAccount.statusCode, disabledAccount.body).toBe(404);
  expect(disabledAccount.json()).toEqual(absent.json());
  await f.admin.pool.query('update payment_gateway_credentials set status=$1 where id=$2', [
    'connected',
    credentialId,
  ]);

  await f.admin.pool.query('update payment_intents set expires_at=$1 where id=$2', [
    new Date('2000-01-01T00:00:00Z'),
    link.id,
  ]);
  const expired = await app.inject({ url: quoteUrl(code) });
  expect(expired.statusCode, expired.body).toBe(404);
  expect(expired.json()).toEqual(absent.json());
  await f.admin.pool.query('update payment_intents set expires_at=$1 where id=$2', [
    link.expiresAt,
    link.id,
  ]);

  await success(a, 'POST', `/orders/${orderId}/payment-links/${link.id}/void`, 204);
  const voided = await app.inject({ url: quoteUrl(code) });
  expect(voided.statusCode, voided.body).toBe(404);
  expect(voided.json()).toEqual(absent.json());
});

async function customerNagadLink(shop: Shop, mode: 'live' | 'sandbox' = 'live') {
  const orderId = await order(shop);
  const credentialId = await paymentCredential(shop);
  const sealed = app
    .get(EnvelopeEncryption)
    .encrypt(
      { owner: 'store', storeId: shop.id, purpose: 'payment-gateway-credentials' },
      Buffer.from('fake Nagad merchant credentials'),
    );
  await f.admin.pool.query(
    'update payment_gateway_credentials set ciphertext=$1, key_version=$2, mode=$3 where id=$4 and store_id=$5',
    [sealed.ciphertext, sealed.keyVersion, mode, credentialId, shop.id],
  );
  const created = (
    await success(shop, 'POST', `/orders/${orderId}/payment-links`, 201, {
      gateway: 'nagad',
      credentialId,
      kind: 'advance',
      amountPoisha: 3000,
    })
  ).json();
  return { id: created.id, code: new URL(created.url).pathname.split('/').at(-1)! };
}

for (const path of ['p', 'pay']) {
  fixture(`GET /l/${path}/:code`, async () => {
    const shop = await f.shop();
    const link = await customerNagadLink(shop);
    const open = await app.inject({ url: `/l/${path}/${link.code}?status=Success` });
    expect(open.statusCode, open.body).toBe(200);
    expect(open.headers['cache-control']).toBe('no-store');
    expect(open.headers['referrer-policy']).toBe('no-referrer');
    expect(open.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(open.body).toContain('নগদে পেমেন্ট করুন');
    expect(open.body).toContain('৳30');
    expect(open.body).not.toContain('পেমেন্ট সম্পন্ন হয়েছে');
    expect(open.body).not.toContain(link.id);
    const closed = await app.inject({ url: `/l/${path}/${randomUUID()}` });
    expect(closed.statusCode, closed.body).toBe(404);
    expect(closed.body).toContain('এই পেমেন্ট লিংক এখন ব্যবহার করা যাচ্ছে না');
  });

  fixture(`POST /l/${path}/:code`, async () => {
    const shop = await f.shop();
    const sandbox = path === 'p';
    const link = await customerNagadLink(shop, sandbox ? 'sandbox' : 'live');
    const url = `/l/${path}/${link.code}`;
    const nagad = app
      .get<ReturnType<typeof buildPaymentDrivers>>(PAYMENT_DRIVERS)
      .find(({ gateway }) => gateway === 'nagad')!;
    const bot = app.get<{ verify(token: string, ip: string): Promise<boolean> }>(
      CUSTOMER_PAYMENT_BOT_CHECK,
    );
    const check = vi.spyOn(bot, 'verify').mockImplementation(async (token) => token === 'checked');
    const redirectUrl = 'https://nagad.example.test/checkout';
    const start = vi.spyOn(nagad, 'createPayment').mockResolvedValue({
      redirectUrl,
      gatewayPaymentId: `fake-${link.code}`,
    });
    const headers = { origin: new URL(loadEnv().SHORT_LINK_BASE_URL).origin };
    const post = (payload: object) => app.inject({ method: 'POST', url, headers, payload });
    try {
      const invalid = await post({ botCheckToken: 'wrong' });
      expect(invalid.statusCode, invalid.body).toBe(403);
      expect((await post({ botCheckToken: 'checked', amountPoisha: 1 })).statusCode).toBe(400);
      expect(start).not.toHaveBeenCalled();
      const first = await post({ botCheckToken: 'checked' });
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json()).toEqual({ redirectUrl });
      expect(start).toHaveBeenCalledWith(
        expect.objectContaining({ amountPoisha: 3000 }),
        expect.objectContaining({ flow: 'shop' }),
      );
      const returned = await app.inject({ url: `${url}?return=1&status=Success` });
      expect(returned.statusCode, returned.body).toBe(200);
      expect(returned.body).toContain('পেমেন্ট যাচাই করা হচ্ছে');
      expect(returned.body).not.toContain('পেমেন্ট সম্পন্ন হয়েছে');
      const resumed = await post({ botCheckToken: 'checked' });
      expect(resumed.statusCode, resumed.body).toBe(200);
      expect(resumed.json()).toEqual({ redirectUrl });
      expect(start).toHaveBeenCalledTimes(1);
      const [input] = start.mock.calls[0]!;
      await app.get(PaymentsService).applyStatus(
        shop.id,
        link.id,
        {
          status: 'paid',
          amountPoisha: 3000,
          currency: 'BDT',
          merchantReference: input.orderReference,
          transactionId: `verification-${link.code}`,
        },
        new Date(),
      );
      const verified = await app.inject({ url: `${url}?return=1` });
      expect(verified.statusCode, verified.body).toBe(200);
      expect(verified.body).toContain(
        sandbox ? 'পরীক্ষামূলক পেমেন্ট সম্পন্ন হয়েছে' : 'দোকান আপনার পেমেন্ট পেয়েছে।',
      );
      if (sandbox) expect(verified.body).not.toContain('দোকান আপনার পেমেন্ট পেয়েছে।');
    } finally {
      start.mockRestore();
      check.mockRestore();
    }
  });
}

fixture('GET /orders/:orderId/payment-links', async () => {
  const { a, b } = await pair();
  const id = await order(a);
  const credentialId = await paymentCredential(a);
  await success(a, 'POST', `/orders/${id}/payment-links`, 201, {
    gateway: 'nagad',
    credentialId,
    kind: 'full',
  });
  const own = await success(a, 'GET', `/orders/${id}/payment-links`, 200);
  expect(own.json()).toMatchObject([{ amountPoisha: 9000, kind: 'full' }]);
  expect((await success(b, 'GET', `/orders/${id}/payment-links`, 200)).json()).toEqual([]);
});

const legacyReconciliationUrl = (id: string) => `/orders/${id}/payment-links/legacy-reconciliation`;
const originalOrderAdvance = {
  manualAdvancePaidPoisha: 1500,
  evidenceReference: 'SHOP-RECEIPT-18',
};

async function orderWithLegacyNagad(shop: Shop, paid: boolean) {
  const id = await order(shop);
  const credentialId = await paymentCredential(shop);
  const { id: intentId } = (
    await success(shop, 'POST', `/orders/${id}/payment-links`, 201, {
      gateway: 'nagad',
      credentialId,
      kind: 'advance',
      amountPoisha: 3000,
    })
  ).json() as { id: string };
  await f.admin.pool.query('update orders set manual_advance_paid_poisha=null where id=$1', [id]);
  await f.admin.pool.query(
    `update payment_intents set status=$2, gateway_payment_id=$3,
      verified_amount_poisha=case when $4::boolean then amount_poisha end,
      gateway_transaction_id=case when $4::boolean then $5::text end,
      succeeded_at=case when $4::boolean then now() end where id=$1`,
    [intentId, paid ? 'succeeded' : 'pending', `gw-${intentId}`, paid, `trx-${intentId}`],
  );
  return id;
}

fixture('GET /orders/:orderId/payment-links/legacy-reconciliation', async () => {
  const { a, b } = await pair();
  const own = await orderWithLegacyNagad(a, false);
  const result = await success(a, 'GET', legacyReconciliationUrl(own), 200);
  expect(result.json()).toEqual({ status: 'waiting_for_gateway', unresolvedPayments: 1 });
  await hidden(b, 'GET', legacyReconciliationUrl, own);
  await f.admin.pool.query("update memberships set built_in_role='support_agent' where id=$1", [
    a.membership,
  ]);
  expect((await f.request(a.member, 'GET', legacyReconciliationUrl(own))).statusCode).toBe(403);
});

fixture('POST /orders/:orderId/payment-links/legacy-reconciliation', async () => {
  const { a, b } = await pair();
  const own = await orderWithLegacyNagad(a, true);
  await hidden(b, 'POST', legacyReconciliationUrl, own, () => originalOrderAdvance);
  await f.admin.pool.query("update memberships set built_in_role='support_agent' where id=$1", [
    a.membership,
  ]);
  expect(
    (await f.request(a.member, 'POST', legacyReconciliationUrl(own), originalOrderAdvance))
      .statusCode,
  ).toBe(403);
  await success(a, 'POST', legacyReconciliationUrl(own), 400, {
    ...originalOrderAdvance,
    gatewayAdvancePoisha: 6000,
  });
  const result = await success(a, 'POST', legacyReconciliationUrl(own), 200, originalOrderAdvance);
  expect(result.json()).toEqual({
    status: 'reconciled',
    advancePaidPoisha: 4500,
    codAmountPoisha: 4500,
  });
  expect(await f.row('orders', own)).toMatchObject({ manual_advance_paid_poisha: 1500 });
});

fixture('POST /orders/:orderId/payment-links/legacy-reconciliation/recheck', async () => {
  const { a, b } = await pair();
  const own = await orderWithLegacyNagad(a, false);
  const url = (id: string) => `${legacyReconciliationUrl(id)}/recheck`;
  await hidden(b, 'POST', url, own);
  await f.admin.pool.query("update memberships set built_in_role='support_agent' where id=$1", [
    a.membership,
  ]);
  expect((await f.request(a.member, 'POST', url(own))).statusCode).toBe(403);
  const first = await success(a, 'POST', url(own), 200);
  expect(first.json()).toEqual({ scheduledPayments: 0 });
  await f.admin.pool.query(
    `update payment_intents set status='expired',next_check_at=null,
      updated_at=now()-interval '5 minutes' where store_id=$1 and order_id=$2`,
    [a.id, own],
  );
  const second = await success(a, 'POST', url(own), 200);
  expect(second.json()).toEqual({ scheduledPayments: 1 });
  expect(await f.row('orders', own)).toMatchObject({ manual_advance_paid_poisha: null });
});

fixture('POST /orders/:orderId/payment-links/:intentId/void', async () => {
  const { a, b } = await pair();
  const foreign = await order(a);
  const own = await order(b);
  const foreignCredential = await paymentCredential(a);
  const ownCredential = await paymentCredential(b);
  const make = async (shop: Shop, orderId: string, credentialId: string) =>
    (
      await success(shop, 'POST', `/orders/${orderId}/payment-links`, 201, {
        gateway: 'nagad',
        credentialId,
        kind: 'full',
      })
    ).json().id as string;
  const foreignLink = await make(a, foreign, foreignCredential);
  const ownLink = await make(b, own, ownCredential);
  await success(b, 'POST', `/orders/${own}/payment-links/${ownLink}/void`, 204);
  expect((await success(b, 'GET', `/orders/${own}/payment-links`, 200)).json()[0].isVoided).toBe(
    true,
  );
  await hidden(b, 'POST', (value) => `/orders/${foreign}/payment-links/${value}/void`, foreignLink);
  expect(
    (await success(a, 'GET', `/orders/${foreign}/payment-links`, 200)).json()[0].isVoided,
  ).toBe(false);
});

fixture('POST /orders/:orderId/payment-links/:intentId/refunds', async () => {
  const { a, b } = await pair();
  const orderId = await order(a);
  const credentialId = await paymentCredential(a);
  const link = (
    await success(a, 'POST', `/orders/${orderId}/payment-links`, 201, {
      gateway: 'nagad',
      credentialId,
      kind: 'full',
    })
  ).json() as { id: string; amountPoisha: number };
  await f.admin.pool.query(
    "update payment_intents set status='succeeded', verified_amount_poisha=amount_poisha, gateway_transaction_id=$2 where id=$1",
    [link.id, `fake-nagad-${link.id}`],
  );
  const url = (id: string) => `/orders/${orderId}/payment-links/${id}/refunds`;
  const input = {
    amountPoisha: 3000,
    idempotencyKey: randomUUID(),
    reason: 'Returned in the Nagad panel',
    gatewayReference: 'refund-42',
  };
  await f.admin.pool.query("update memberships set built_in_role='support_agent' where id=$1", [
    a.membership,
  ]);
  const readOnlyLinks = await f.request(a.member, 'GET', `/orders/${orderId}/payment-links`);
  expect(readOnlyLinks.statusCode).toBe(200);
  expect(readOnlyLinks.json()).toMatchObject([{ refundablePoisha: 0, gatewayTransactionId: null }]);
  await hidden(b, 'POST', url, link.id, () => input);
  expect((await f.request(a.member, 'POST', url(link.id), input)).statusCode).toBe(403);
  await success(a, 'POST', url(link.id), 400, { ...input, approvedWithTwoFactor: true });
  expect((await success(a, 'POST', url(link.id), 201, input)).json()).toMatchObject({
    status: 'recorded_manually',
    amountPoisha: 3000,
  });
  expect(await f.row('orders', orderId)).toMatchObject({ cod_amount_poisha: 3000 });
  expect((await success(a, 'GET', `/orders/${orderId}/payment-links`, 200)).json()).toMatchObject([
    {
      id: link.id,
      refundablePoisha: link.amountPoisha - 3000,
      gatewayTransactionId: `fake-nagad-${link.id}`,
    },
  ]);
});

fixture('POST /orders/:orderId/stage', async () => {
  const { a, b } = await pair();
  const foreignId = await order(a);
  const ownId = await order(b);
  const url = (id: string) => `/orders/${id}/stage`;
  const change = { to: 'to_pack' };
  const before = await f.row('orders', foreignId);
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'POST', url(ownId), change)).statusCode).toBe(403);
  expect((await success(b, 'POST', url(ownId), 200, change)).json()).toMatchObject({
    stage: 'to_pack',
    timeline: [{ from: 'to_confirm', to: 'to_pack', actorUserId: b.owner.id }],
  });
  await hidden(b, 'POST', url, foreignId, () => change);
  expect(await f.row('orders', foreignId)).toEqual(before);
});

fixture('GET /contacts/:contactId', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  expect((await success(a, 'GET', `/contacts/${id}`, 200)).json().id).toBe(id);
  await hidden(b, 'GET', (value) => `/contacts/${value}`, id);
});
fixture('PATCH /contacts/:contactId/blocked', async () => {
  const { a, b } = await pair();
  const foreign = await contact(a);
  const own = await contact(b);
  const removed = await contact(b);
  const url = (id: string) => `/contacts/${id}/blocked`;
  const blocking = { isBlocked: true };
  await success(b, 'DELETE', `/contacts/${removed}`, 204);
  expect((await f.request(b.member, 'PATCH', url(own), blocking)).statusCode).toBe(403);
  await hidden(b, 'PATCH', url, foreign, () => blocking);
  await success(b, 'PATCH', url(own), 400, { ...blocking, storeId: a.id });
  await success(b, 'PATCH', url(own), 400, { isBlocked: 'true' });
  await success(b, 'PATCH', url(removed), 404, blocking);
  expect((await success(b, 'GET', `/contacts/${own}`, 200)).json().isBlocked).toBe(false);

  await Promise.all([
    success(b, 'PATCH', url(own), 204, blocking),
    success(b, 'PATCH', url(own), 204, blocking),
  ]);
  expect((await success(b, 'GET', `/contacts/${own}`, 200)).json().isBlocked).toBe(true);
  expect((await success(a, 'GET', `/contacts/${foreign}`, 200)).json().isBlocked).toBe(false);
  await success(b, 'PATCH', url(own), 204, { isBlocked: false });
  expect((await success(b, 'GET', `/contacts/${own}`, 200)).json().isBlocked).toBe(false);

  const audit = await f.admin.pool.query(
    `select action, actor_user_id, "before", "after" from audit_log
     where store_id=$1 and entity_id=$2 and action in ('contacts.blocked', 'contacts.unblocked')
     order by action`,
    [b.id, own],
  );
  expect(audit.rows).toEqual([
    {
      action: 'contacts.blocked',
      actor_user_id: b.owner.id,
      before: { state: 'unblocked' },
      after: { state: 'blocked' },
    },
    {
      action: 'contacts.unblocked',
      actor_user_id: b.owner.id,
      before: { state: 'blocked' },
      after: { state: 'unblocked' },
    },
  ]);
});

fixture('GET /contacts/follow-ups', async () => {
  const { a, b } = await pair();
  const own = await contact(a);
  const foreign = await contact(b);
  const date = new Date();
  await queueTask(a, own, 'Today', date);
  await queueTask(a, own, 'Also today', date);
  await queueTask(a, own, 'Overdue', new Date(date.getTime() - 86_400_000));
  await queueTask(a, own, 'Unscheduled', null);
  await queueTask(b, foreign, 'Other shop', date);

  const route = '/contacts/follow-ups';
  const first = (await success(a, 'GET', `${route}?bucket=today&limit=1`, 200)).json();
  expect(first.items).toHaveLength(1);
  expect(first.nextCursor).toEqual(expect.any(String));
  const next = new URLSearchParams({ bucket: 'today', cursor: first.nextCursor });
  const second = (await success(a, 'GET', `${route}?${next}`, 200)).json();
  expect(second.items).toHaveLength(1);
  expect(second.items[0].id).not.toBe(first.items[0].id);
  expect(second.items[0].contactId).toBe(own);
  expect((await success(a, 'GET', `${route}?bucket=overdue`, 200)).json().items).toMatchObject([
    { title: 'Overdue', contactId: own },
  ]);
  expect((await success(a, 'GET', `${route}?bucket=upcoming`, 200)).json().items).toMatchObject([
    { title: 'Unscheduled', contactId: own, dueAt: null },
  ]);
  expect((await success(b, 'GET', route, 200)).json().items).toMatchObject([
    { title: 'Other shop', contactId: foreign },
  ]);
});

async function queueTask(shop: Shop, contactId: string, title: string, dueAt: Date | null) {
  await f.admin.pool.query(
    'insert into tasks(id,store_id,contact_id,assignee_user_id,title,due_at) values(gen_random_uuid(),$1,$2,$3,$4,$5)',
    [shop.id, contactId, shop.owner.id, title, dueAt],
  );
}

fixture('POST /contacts/voice-drafts', async () => {
  const { a, b } = await pair();
  const path = '/contacts/voice-drafts';
  const payload = { audio: 'GkXfow==', contentType: 'audio/webm', attemptId: randomUUID() };
  const usage = app.get(UsageService);
  const ai = app.get(AiService);
  const allowance = vi.spyOn(usage, 'hasAllowance').mockResolvedValue(true);
  const consumed = vi.spyOn(usage, 'isConsumed').mockResolvedValue(false);
  const transcribe = vi.spyOn(ai, 'transcribe').mockImplementation(async (storeId) => ({
    kind: 'output',
    text: storeId === a.id ? 'নাম রিনা' : 'Name Karim',
  }));
  const extract = vi.spyOn(ai, 'run').mockResolvedValue({ kind: 'failure', code: 'LLM_TIMEOUT' });
  try {
    expect((await f.request(a.member, 'POST', path, payload)).statusCode).toBe(403);
    expect((await f.request(b.owner, 'POST', path, { ...payload, storeId: a.id })).statusCode).toBe(
      400,
    );
    const mismatched = await f.request(a.owner, 'POST', path, {
      ...payload,
      contentType: 'audio/wav',
    });
    expect(mismatched.statusCode).toBe(400);
    expect(mismatched.json().error.code).toBe('CONTACT_VOICE_TYPE');
    expect(transcribe).not.toHaveBeenCalled();
    expect((await success(a, 'POST', path, 200, payload)).json()).toEqual({
      transcript: 'নাম রিনা',
      fields: {},
    });
    expect((await success(b, 'POST', path, 200, payload)).json()).toEqual({
      transcript: 'Name Karim',
      fields: {},
    });
    const contacts = await f.admin.pool.query('select id from contacts where store_id in ($1,$2)', [
      a.id,
      b.id,
    ]);
    expect(contacts.rows).toEqual([]);
    allowance.mockResolvedValue(false);
    expect((await f.request(b.owner, 'POST', path, payload)).statusCode).toBe(409);
  } finally {
    extract.mockRestore();
    transcribe.mockRestore();
    consumed.mockRestore();
    allowance.mockRestore();
  }
});

fixture('POST /contacts', async () => {
  const { a, b } = await pair(),
    id = await contact(a),
    before = await f.row('contacts', id);
  const own = await contact(b);
  expect((await f.row('contacts', own)).store_id).toBe(b.id);
  expect(await f.row('contacts', id)).toEqual(before);
});
fixture('GET /contacts', async () => {
  const { a, b } = await pair(),
    aId = await contact(a),
    bId = await contact(b);
  for (const [shop, own, foreign] of [
    [a, aId, bId],
    [b, bId, aId],
  ] as const) {
    const ids = (await success(shop, 'GET', '/contacts', 200))
      .json()
      .items.map((item: { id: string }) => item.id);
    expect(ids).toEqual([own]);
    expect(ids).not.toContain(foreign);
  }
});
fixture('GET /contacts/counts', async () => {
  const { a, b } = await pair();
  await contact(a);
  await contact(a);
  await contact(b);
  for (const [shop, expected] of [
    [a, 2],
    [b, 1],
  ] as const)
    expect((await success(shop, 'GET', '/contacts/counts', 200)).json().all).toBe(expected);
});
fixture('GET /contacts/tags', async () => {
  const { a, b } = await pair();
  await success(a, 'POST', '/contacts', 201, { name: 'own-a', phone: phone(), tags: ['only-a'] });
  await success(b, 'POST', '/contacts', 201, { name: 'own-b', phone: phone(), tags: ['only-b'] });
  expect((await success(a, 'GET', '/contacts/tags', 200)).json()).toEqual(['only-a']);
  expect((await success(b, 'GET', '/contacts/tags', 200)).json()).toEqual(['only-b']);
});
fixture('GET /contacts/export', async () => {
  const { a, b } = await pair();
  const phones = { a: phone(), b: phone() };
  await success(a, 'POST', '/contacts', 201, { name: 'own-a', phone: phones.a });
  await success(b, 'POST', '/contacts', 201, { name: 'own-b', phone: phones.b });
  for (const [shop, own, foreign] of [
    [a, 'own-a', 'own-b'],
    [b, 'own-b', 'own-a'],
  ] as const) {
    const result = await success(shop, 'GET', '/contacts/export', 200);
    expect(result.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(result.headers['content-disposition']).toMatch(
      /^attachment; filename="dakly-customers-\d{4}-\d{2}-\d{2}\.xlsx"$/,
    );
    const { readSheet } = await import('read-excel-file/node');
    const rows = await readSheet(result.rawPayload);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.[0]).toBe(own);
    expect(JSON.stringify(rows)).not.toContain(foreign);
    const { rows: audit } = await f.admin.pool.query(
      "select count(*)::int as count from audit_log where store_id = $1 and action = 'contacts.exported'",
      [shop.id],
    );
    expect(audit[0].count).toBe(1);
  }
  expect((await f.request(b.member, 'GET', '/contacts/export')).statusCode).toBe(403);
  expect((await f.request(a.owner, 'GET', '/contacts/export?limit=5')).statusCode).toBe(400);
});
fixture('POST /contacts/bulk-tags', async () => {
  const { a, b } = await pair(),
    own = await contact(a),
    foreign = await contact(b),
    before = await f.row('contacts', foreign);
  const result = await success(a, 'POST', '/contacts/bulk-tags', 200, {
    contactIds: [own, foreign],
    tag: 'eid',
  });
  expect(result.json()).toEqual({ changedIds: [own], unchanged: 1 });
  expect((await f.row('contacts', own)).tags).toEqual(['eid']);
  expect(await f.row('contacts', foreign)).toEqual(before);
});
fixture('POST /contacts/bulk-tags/remove', async () => {
  const { a, b } = await pair(),
    own = await contact(a),
    foreign = await contact(b);
  await f.admin.pool.query("update contacts set tags = array['eid'] where id = any($1::uuid[])", [
    [own, foreign],
  ]);
  const result = await success(a, 'POST', '/contacts/bulk-tags/remove', 200, {
    contactIds: [own, foreign],
    tag: 'eid',
  });
  expect(result.json()).toEqual({ changedIds: [own], unchanged: 1 });
  expect((await f.row('contacts', own)).tags).toEqual([]);
  expect((await f.row('contacts', foreign)).tags).toEqual(['eid']);
});
fixture('POST /contacts/export-selected', async () => {
  const { a, b } = await pair();
  const own = await contact(a);
  const foreign = await contact(b);
  const { readSheet } = await import('read-excel-file/node');
  const result = await success(a, 'POST', '/contacts/export-selected', 200, {
    contactIds: [own, foreign],
  });
  expect(result.headers['x-row-count']).toBe('1');
  expect(await readSheet(result.rawPayload)).toHaveLength(2);
  expect(
    (await f.request(b.member, 'POST', '/contacts/export-selected', { contactIds: [foreign] }))
      .statusCode,
  ).toBe(403);
});
async function matchSuggestion(shop: Shop) {
  const [contactId, matchedContactId] = [await contact(shop), await contact(shop)];
  const id = randomUUID();
  await f.admin.pool.query(
    `insert into contact_match_suggestions (id,store_id,contact_id,matched_contact_id,reason,phone)
     values($1,$2,$3,$4,'same_phone',$5)`,
    [id, shop.id, contactId, matchedContactId, phone()],
  );
  return { id, contactId };
}
fixture('GET /contact-match-suggestions', async () => {
  const { a, b } = await pair(),
    own = await matchSuggestion(b),
    foreign = await matchSuggestion(a);
  const read = async (shop: Shop, contactId: string) =>
    (await success(shop, 'GET', `/contact-match-suggestions?contactId=${contactId}`, 200)).json();
  expect(await read(b, own.contactId)).toMatchObject([{ id: own.id, reason: 'same_phone' }]);
  expect(await read(b, foreign.contactId)).toEqual([]);
});
fixture('POST /contact-match-suggestions/:suggestionId/dismiss', async () => {
  const { a, b } = await pair(),
    own = await matchSuggestion(b),
    foreign = await matchSuggestion(a);
  const before = await f.row('contact_match_suggestions', foreign.id);
  await hidden(b, 'POST', (id) => `/contact-match-suggestions/${id}/dismiss`, foreign.id);
  expect(await f.row('contact_match_suggestions', foreign.id)).toEqual(before);
  await success(b, 'POST', `/contact-match-suggestions/${own.id}/dismiss`, 204);
  expect(await f.row('contact_match_suggestions', own.id)).toMatchObject({
    status: 'dismissed',
    decided_by_user_id: b.owner.id,
  });
});
async function merged(shop: Shop) {
  const [first, second] = [await contact(shop), await contact(shop)];
  const result = await success(shop, 'POST', '/contact-merges', 200, {
    contactId: first,
    otherContactId: second,
    operationKey: randomUUID(),
  });
  return { first, second, mergeId: result.json().id as string };
}
fixture('POST /contact-merges', async () => {
  const { a, b } = await pair(),
    foreign = await contact(a),
    own = await contact(b);
  const before = await f.row('contacts', foreign);
  const merge = (other: string) =>
    f.request(b.owner, 'POST', '/contact-merges', {
      contactId: own,
      otherContactId: other,
      operationKey: randomUUID(),
    });
  const refused = await merge(foreign);
  const missing = await merge(randomUUID());
  expect(refused.statusCode, refused.body).toBe(404);
  expect(refused.json()).toEqual(missing.json());
  expect(await f.row('contacts', foreign)).toEqual(before);
  const done = await merged(b);
  expect((await f.row('contacts', done.second)).deleted_at).not.toBeNull();
});
fixture('GET /contact-merges', async () => {
  const { a, b } = await pair(),
    foreign = await merged(a),
    own = await merged(b);
  const read = async (contactId: string) =>
    (await success(b, 'GET', `/contact-merges?contactId=${contactId}`, 200)).json();
  expect(await read(own.first)).toMatchObject([{ id: own.mergeId }]);
  expect(await read(foreign.first)).toEqual([]);
});
fixture('POST /contact-merges/:mergeId/undo', async () => {
  const { a, b } = await pair(),
    foreign = await merged(a),
    own = await merged(b);
  const before = await f.row('contact_merges', foreign.mergeId);
  await hidden(b, 'POST', (id) => `/contact-merges/${id}/undo`, foreign.mergeId);
  expect(await f.row('contact_merges', foreign.mergeId)).toEqual(before);
  await success(b, 'POST', `/contact-merges/${own.mergeId}/undo`, 200);
  expect((await f.row('contacts', own.second)).deleted_at).toBeNull();
});
for (const method of ['PATCH', 'DELETE'] as const)
  fixture(`${method} /contacts/:contactId`, async () => {
    const positive = await f.shop(),
      { a, b } = await pair();
    const positiveId = await contact(positive),
      foreignId = await contact(a);
    const payload = method === 'PATCH' ? { name: 'করিম', tags: ['ঈদ'] } : undefined;
    await success(
      positive,
      method,
      `/contacts/${positiveId}`,
      method === 'DELETE' ? 204 : 200,
      payload,
    );
    const changed = await f.row('contacts', positiveId);
    if (method === 'DELETE') expect(changed.deleted_at).not.toBeNull();
    else expect(changed).toMatchObject({ name: 'করিম', tags: ['ঈদ'] });
    const before = await f.row('contacts', foreignId);
    await hidden(
      b,
      method,
      (id) => `/contacts/${id}`,
      foreignId,
      () => payload ?? {},
    );
    expect(await f.row('contacts', foreignId)).toEqual(before);
  });
fixture('POST /contacts/:contactId/erase', async () => {
  const { a, b } = await pair(),
    id = await contact(a),
    own = await contact(b);
  await hidden(b, 'POST', (value) => `/contacts/${value}/erase`, id);
  expect((await f.row('contacts', id)).store_id).toBe(a.id);
  await success(b, 'POST', `/contacts/${own}/erase`, 204);
  const { rows } = await f.admin.pool.query('select 1 from contacts where id = $1', [own]);
  expect(rows).toHaveLength(0);
  expect((await f.row('contacts', id)).store_id).toBe(a.id);
});
async function product(shop: Shop) {
  const result = await success(shop, 'POST', '/products', 201, {
    name: 'পাঞ্জাবি',
    pricePoisha: 125000,
  });
  expect(result.json().variants).toHaveLength(1);
  return result.json().id as string;
}
fixture('POST /products', async () => {
  const { a, b } = await pair(),
    id = await product(a);
  const before = await f.row('products', id),
    own = await product(b);
  expect((await f.row('products', own)).store_id).toBe(b.id);
  expect(await f.row('products', id)).toEqual(before);
  expect((await f.request(b.member, 'POST', '/products', { name: 'Forbidden' })).statusCode).toBe(
    403,
  );
});
fixture('GET /products', async () => {
  const { a, b } = await pair(),
    aId = await product(a),
    bId = await product(b);
  for (const [shop, id] of [
    [a, aId],
    [b, bId],
  ] as const)
    expect(
      (await success(shop, 'GET', '/products', 200))
        .json()
        .items.map((row: { id: string }) => row.id),
    ).toEqual([id]);

  const first = await orderVariant(a);
  const second = await orderVariant(a);
  const extraVariant = randomUUID();
  await f.admin.pool.query(
    `insert into product_variants(id,store_id,product_id,title,position)
     select $1,store_id,product_id,'Red',1 from product_variants where store_id=$2 and id=$3`,
    [extraVariant, a.id, first],
  );
  const orderId = await order(a);
  for (const [variantId, quantity] of [
    [first, 2],
    [extraVariant, 1],
    [second, 3],
  ] as const)
    await f.admin.pool.query(
      `insert into order_items(id,store_id,order_id,variant_id,product_name,variant_title,quantity,
        unit_price_poisha,is_stock_tracked) values ($1,$2,$3,$4,'Panjabi','Default',$5,125000,false)`,
      [randomUUID(), a.id, orderId, variantId, quantity],
    );

  const path = '/products?sort=best_selling&limit=1';
  expect((await f.request(a.owner, 'GET', `${path}&cursor=${aId}`)).statusCode).toBe(400);
  for (const cursor of [
    `2_0000-11-26T00:00:00Z_${aId}`,
    `-1_2026-11-26T00:00:00Z_${aId}`,
    `9223372036854775808_2026-11-26T00:00:00Z_${aId}`,
  ])
    expect((await f.request(a.owner, 'GET', `${path}&cursor=${cursor}`)).statusCode).toBe(400);
  const pageOne = (await success(a, 'GET', path, 200)).json();
  expect(pageOne.nextCursor).toMatch(/^3_/);
  expect(
    pageOne.items.map(({ variants }: { variants: { id: string }[] }) => variants[0]?.id),
  ).toEqual([second]);
  const next = (cursor: string) =>
    success(a, 'GET', `${path}&cursor=${encodeURIComponent(cursor)}`, 200);
  expect(
    (await f.request(a.owner, 'GET', `/products?cursor=${encodeURIComponent(pageOne.nextCursor)}`))
      .statusCode,
  ).toBe(400);
  await f.admin.pool.query("update products set status='archived' where store_id=$1 and id=$2", [
    a.id,
    pageOne.items[0].id,
  ]);
  const pageTwo = (await next(pageOne.nextCursor)).json();
  expect(pageTwo.nextCursor).toMatch(/^3_/);
  expect(
    pageTwo.items.map(({ variants }: { variants: { id: string }[] }) => variants[0]?.id),
  ).toEqual([first]);
  const pageThree = (await next(pageTwo.nextCursor)).json();
  expect(pageThree.items.map(({ id }: { id: string }) => id)).toEqual([aId]);
  expect(pageThree.nextCursor).toBeNull();
});
async function productCategory(shop: Shop, name: string) {
  return (await success(shop, 'POST', '/products/categories', 201, { name })).json().id as string;
}
async function productBrand(shop: Shop, name: string) {
  return (await success(shop, 'POST', '/products/brands', 201, { name })).json().id as string;
}
fixture('GET /products/tags', async () => {
  const { a, b } = await pair();
  for (const [shop, tag] of [
    [a, 'Eid'],
    [b, 'Winter'],
  ] as const)
    await success(shop, 'POST', '/products', 201, {
      name: 'Panjabi',
      pricePoisha: 1000,
      tags: [tag],
    });
  const names = async (shop: Shop) =>
    (await success(shop, 'GET', '/products/tags', 200))
      .json()
      .items.map((row: { name: string }) => row.name);
  expect(await names(a)).toEqual(['Eid']);
  expect(await names(b)).toEqual(['Winter']);
});
fixture('GET /products/collections', async () => {
  const { a, b } = await pair();
  for (const [shop, collection] of [
    [a, 'Eid 2026'],
    [b, 'Winter'],
  ] as const)
    await success(shop, 'POST', '/products', 201, {
      name: 'Panjabi',
      pricePoisha: 1000,
      collections: [collection],
    });
  const names = async (shop: Shop) =>
    (await success(shop, 'GET', '/products/collections', 200))
      .json()
      .items.map((row: { name: string }) => row.name);
  expect(await names(a)).toEqual(['Eid 2026']);
  expect(await names(b)).toEqual(['Winter']);
});
fixture('GET /products/categories', async () => {
  const { a, b } = await pair();
  await productCategory(a, 'Clothing');
  await productCategory(b, 'Accessories');
  const names = async (shop: Shop) =>
    (await success(shop, 'GET', '/products/categories', 200))
      .json()
      .items.map((row: { name: string }) => row.name);
  expect(await names(a)).toEqual(['Clothing']);
  expect(await names(b)).toEqual(['Accessories']);
});
fixture('POST /products/categories', async () => {
  const { a, b } = await pair();
  const foreign = await productCategory(a, 'Clothing');
  // The same name is free in another shop, but a parent of another shop is not found.
  const own = await productCategory(b, 'Clothing');
  expect((await f.row('product_categories', own)).store_id).toBe(b.id);
  await success(b, 'POST', '/products/categories', 404, { name: 'Shirts', parentId: foreign });
  await success(b, 'POST', '/products/categories', 409, { name: 'clothing' });
});
fixture('PATCH /products/categories/:categoryId', async () => {
  const { a, b } = await pair();
  const foreign = await productCategory(a, 'Clothing');
  const own = await productCategory(b, 'Shoes');
  await hidden(
    b,
    'PATCH',
    (id) => `/products/categories/${id}`,
    foreign,
    () => ({ name: 'Mine' }),
  );
  await success(b, 'PATCH', `/products/categories/${own}`, 200, { name: 'Sandals' });
  expect(await f.row('product_categories', own)).toMatchObject({ name: 'Sandals' });
  expect(await f.row('product_categories', foreign)).toMatchObject({ name: 'Clothing' });
});
fixture('DELETE /products/categories/:categoryId', async () => {
  const { a, b } = await pair();
  const foreign = await productCategory(a, 'Clothing');
  const own = await productCategory(b, 'Shoes');
  await hidden(b, 'DELETE', (id) => `/products/categories/${id}`, foreign);
  await success(b, 'DELETE', `/products/categories/${own}`, 204);
  expect(await f.row('product_categories', own)).toBeUndefined();
  expect(await f.row('product_categories', foreign)).toMatchObject({ name: 'Clothing' });
});
fixture('GET /products/brands', async () => {
  const { a, b } = await pair();
  await productBrand(a, 'Aarong');
  await productBrand(b, 'Yellow');
  const names = async (shop: Shop) =>
    (await success(shop, 'GET', '/products/brands', 200))
      .json()
      .items.map((row: { name: string }) => row.name);
  expect(await names(a)).toEqual(['Aarong']);
  expect(await names(b)).toEqual(['Yellow']);
});
fixture('POST /products/brands', async () => {
  const { a, b } = await pair();
  await productBrand(a, 'Aarong');
  const own = await productBrand(b, 'Aarong');
  expect((await f.row('product_brands', own)).store_id).toBe(b.id);
  await success(b, 'POST', '/products/brands', 409, { name: 'AARONG' });
});
fixture('PATCH /products/brands/:brandId', async () => {
  const { a, b } = await pair();
  const foreign = await productBrand(a, 'Aarong');
  const own = await productBrand(b, 'Yellow');
  await hidden(
    b,
    'PATCH',
    (id) => `/products/brands/${id}`,
    foreign,
    () => ({ name: 'Mine' }),
  );
  await success(b, 'PATCH', `/products/brands/${own}`, 200, { name: 'Ecstasy' });
  expect(await f.row('product_brands', foreign)).toMatchObject({ name: 'Aarong' });
});
fixture('DELETE /products/brands/:brandId', async () => {
  const { a, b } = await pair();
  const foreign = await productBrand(a, 'Aarong');
  const own = await productBrand(b, 'Yellow');
  await hidden(b, 'DELETE', (id) => `/products/brands/${id}`, foreign);
  await success(b, 'DELETE', `/products/brands/${own}`, 204);
  expect(await f.row('product_brands', own)).toBeUndefined();
  expect(await f.row('product_brands', foreign)).toMatchObject({ name: 'Aarong' });
});
fixture('GET /products/export', async () => {
  const { a, b } = await pair();
  await success(a, 'POST', '/products', 201, { name: 'পাঞ্জাবি', pricePoisha: 125000 });
  await success(b, 'POST', '/products', 201, { name: 'ঘড়ি', pricePoisha: 50000 });
  const own = (await success(a, 'GET', '/products/export?format=csv', 200)).payload;
  expect(own).toContain('পাঞ্জাবি');
  expect(own).not.toContain('ঘড়ি');
  expect((await f.request(a.owner, 'GET', '/products/export?format=pdf')).statusCode).toBe(400);
});
fixture('GET /products/:productId', async () => {
  const { a, b } = await pair(),
    id = await product(a);
  expect((await success(a, 'GET', `/products/${id}`, 200)).json().id).toBe(id);
  await hidden(b, 'GET', (value) => `/products/${value}`, id);
});
for (const method of ['PATCH', 'DELETE'] as const)
  fixture(`${method} /products/:productId`, async () => {
    const { a, b } = await pair(),
      foreignId = await product(a),
      own = await product(b);
    const before = await f.row('products', foreignId);
    const payload = method === 'PATCH' ? { name: 'লাল পাঞ্জাবি', status: 'hidden' } : undefined;
    await success(b, method, `/products/${own}`, method === 'PATCH' ? 200 : 204, payload);
    expect(await f.row('products', own)).toMatchObject(
      method === 'PATCH' ? { name: 'লাল পাঞ্জাবি', status: 'hidden' } : { status: 'archived' },
    );
    await hidden(
      b,
      method,
      (id) => `/products/${id}`,
      foreignId,
      () => payload ?? {},
    );
    expect(await f.row('products', foreignId)).toEqual(before);
  });
fixture('POST /products/:productId/duplicate', async () => {
  const { a, b } = await pair(),
    foreignId = await product(a),
    own = await product(b);
  const before = await f.row('products', foreignId);
  const copy = (await success(b, 'POST', `/products/${own}/duplicate`, 201, {})).json();
  expect(copy).toMatchObject({ status: 'hidden' });
  expect(copy.id).not.toBe(own);
  await hidden(
    b,
    'POST',
    (id) => `/products/${id}/duplicate`,
    foreignId,
    () => ({}),
  );
  expect(await f.row('products', foreignId)).toEqual(before);
});
fixture('POST /products/bulk-edits', async () => {
  const { a, b } = await pair(),
    foreignId = await product(a),
    own = await product(b);
  const before = await f.row('products', foreignId);
  await success(b, 'POST', '/products/bulk-edits', 201, {
    rows: [{ productId: own, pricePoisha: 150000 }],
  });
  expect(await f.row('products', own)).toMatchObject({ price_poisha: 150000 });
  const foreign = await f.request(b.owner, 'POST', '/products/bulk-edits', {
    rows: [{ productId: foreignId, pricePoisha: 1 }],
  });
  const absent = await f.request(b.owner, 'POST', '/products/bulk-edits', {
    rows: [{ productId: randomUUID(), pricePoisha: 1 }],
  });
  expect(foreign.statusCode, foreign.body).toBe(409);
  expect(foreign.json()).toEqual(absent.json());
  expect(await f.row('products', foreignId)).toEqual(before);
});
fixture('GET /products/bulk-edits', async () => {
  const { a, b } = await pair(),
    aId = await product(a);
  await success(a, 'POST', '/products/bulk-edits', 201, {
    rows: [{ productId: aId, status: 'hidden' }],
  });
  expect((await success(a, 'GET', '/products/bulk-edits', 200)).json().items).toHaveLength(1);
  expect((await success(b, 'GET', '/products/bulk-edits', 200)).json().items).toHaveLength(0);
});
fixture('POST /products/bulk-edits/:id/undo', async () => {
  const { a, b } = await pair(),
    id = await product(a);
  const edit = (
    await success(a, 'POST', '/products/bulk-edits', 201, {
      rows: [{ productId: id, pricePoisha: 150000 }],
    })
  ).json();
  await hidden(b, 'POST', (value) => `/products/bulk-edits/${value}/undo`, edit.id);
  expect(await f.row('products', id)).toMatchObject({ price_poisha: 150000 });
  await success(a, 'POST', `/products/bulk-edits/${edit.id}/undo`, 201);
  expect(await f.row('products', id)).toMatchObject({ price_poisha: 125000 });
});
fixture('POST /variants/:variantId/stock-adjustments', async () => {
  const { a, b } = await pair();
  const created = (
    await success(a, 'POST', '/products', 201, { name: 'Stock fixture', pricePoisha: 10000 })
  ).json();
  const variantId = created.variants[0].id as string;
  await success(a, 'POST', `/variants/${variantId}/stock-adjustments`, 204, {
    quantity: 4,
    reason: 'Counted four units',
  });
  expect(await f.row('product_variants', variantId)).toMatchObject({ on_hand: 4, reserved: 0 });
  const stock = await f.admin.pool.query(
    'select kind,quantity,reason,actor_user_id from stock_movements where variant_id=$1',
    [variantId],
  );
  expect(stock.rows).toEqual([
    { kind: 'adjust', quantity: 4, reason: 'Counted four units', actor_user_id: a.owner.id },
  ]);
  expect((await success(a, 'GET', `/products/${created.id}`, 200)).json().readiness).not.toContain(
    'running_low',
  );
  const settings = (await success(a, 'GET', '/store', 200)).json();
  expect(settings.stock).toEqual({ lowStockThreshold: 3 });
  const saved = (
    await success(a, 'PATCH', '/store', 200, {
      stock: { lowStockThreshold: 5 },
      sending: settings.sending,
    })
  ).json();
  expect(saved.stock).toEqual({ lowStockThreshold: 5 });
  expect(saved.sending).toEqual(settings.sending);
  expect(
    (await success(a, 'PATCH', '/store', 200, { sending: settings.sending })).json().stock,
  ).toEqual({ lowStockThreshold: 5 });
  expect((await success(a, 'GET', `/products/${created.id}`, 200)).json().readiness).toContain(
    'running_low',
  );
  expect(
    (await success(a, 'GET', '/products?readiness=running_low', 200))
      .json()
      .items.map((item: { id: string }) => item.id),
  ).toEqual([created.id]);
  const before = await f.row('product_variants', variantId);
  await hidden(
    b,
    'POST',
    (id) => `/variants/${id}/stock-adjustments`,
    variantId,
    () => ({ quantity: 1, reason: 'Foreign stock' }),
  );
  expect(await f.row('product_variants', variantId)).toEqual(before);
  expect(
    (
      await f.request(a.member, 'POST', `/variants/${variantId}/stock-adjustments`, {
        quantity: 1,
        reason: 'Forbidden',
      })
    ).statusCode,
  ).toBe(403);
});
async function waitingRequest(shop: Shop) {
  const created = (
    await success(shop, 'POST', '/products', 201, { name: 'Restock fixture', pricePoisha: 10000 })
  ).json();
  const variantId = created.variants[0].id as string;
  const contactId = await contact(shop);
  const request = (
    await success(shop, 'POST', `/variants/${variantId}/restock-requests`, 201, { contactId })
  ).json();
  return { productId: created.id as string, variantId, contactId, id: request.id as string };
}
fixture('POST /variants/:variantId/restock-requests', async () => {
  const { a, b } = await pair(),
    { variantId, contactId, id } = await waitingRequest(a);
  expect((await f.row('restock_requests', id)).store_id).toBe(a.id);
  const again = await success(a, 'POST', `/variants/${variantId}/restock-requests`, 201, {
    contactId,
  });
  expect(again.json().id).toBe(id);
  await hidden(
    b,
    'POST',
    (value) => `/variants/${value}/restock-requests`,
    variantId,
    () => ({ contactId: randomUUID() }),
  );
});
fixture('GET /restock-requests', async () => {
  const { a, b } = await pair(),
    { id } = await waitingRequest(a);
  const own = (await success(a, 'GET', '/restock-requests', 200)).json();
  expect(own.items.map((item: { id: string }) => item.id)).toEqual([id]);
  expect((await success(b, 'GET', '/restock-requests', 200)).json().items).toEqual([]);
});
fixture('GET /products/:productId/restock-waiting', async () => {
  const { a, b } = await pair(),
    { productId, variantId } = await waitingRequest(a);
  expect(
    (await success(a, 'GET', `/products/${productId}/restock-waiting`, 200)).json().items,
  ).toEqual([{ variantId, waiting: 1 }]);
  expect(
    (await success(b, 'GET', `/products/${productId}/restock-waiting`, 200)).json().items,
  ).toEqual([]);
});
fixture('DELETE /restock-requests/:id', async () => {
  const { a, b } = await pair(),
    { id } = await waitingRequest(a);
  await hidden(b, 'DELETE', (value) => `/restock-requests/${value}`, id);
  expect((await f.row('restock_requests', id)).status).toBe('waiting');
  await success(a, 'DELETE', `/restock-requests/${id}`, 204);
  expect((await f.row('restock_requests', id)).status).toBe('cancelled');
  expect((await f.request(a.member, 'DELETE', `/restock-requests/${id}`)).statusCode).toBe(403);
});
fixture('POST /variants/:variantId/restock-notifications', async () => {
  const { a, b } = await pair(),
    { variantId, id } = await waitingRequest(a);
  await success(a, 'POST', `/variants/${variantId}/restock-notifications`, 409);
  await f.admin.pool.query('update product_variants set on_hand=3 where id=$1', [variantId]);
  // The contact has no chat, so nobody is messaged and the request keeps waiting.
  expect(
    (await success(a, 'POST', `/variants/${variantId}/restock-notifications`, 200)).json(),
  ).toEqual({ queued: 0, waiting: 1 });
  expect((await f.row('restock_requests', id)).status).toBe('waiting');
  await hidden(b, 'POST', (value) => `/variants/${value}/restock-notifications`, variantId);
  expect(
    (await f.request(a.member, 'POST', `/variants/${variantId}/restock-notifications`)).statusCode,
  ).toBe(403);
});
async function deliveryZone(shop: Shop) {
  const result = await success(shop, 'POST', '/delivery-zones', 201, {
    name: 'Outside Dhaka',
    chargePoisha: 12000,
    isDefault: true,
  });
  return result.json().id as string;
}
fixture('POST /delivery-zones', async () => {
  const { a, b } = await pair(),
    id = await deliveryZone(a),
    before = await f.row('delivery_zones', id);
  const own = await deliveryZone(b);
  expect((await f.row('delivery_zones', own)).store_id).toBe(b.id);
  expect(await f.row('delivery_zones', id)).toEqual(before);
  expect(
    (await f.request(b.member, 'POST', '/delivery-zones', { name: 'Forbidden', chargePoisha: 1 }))
      .statusCode,
  ).toBe(403);
});
fixture('POST /delivery-zones/initialize-defaults', async () => {
  const { a, b } = await pair(),
    id = await deliveryZone(a),
    before = await f.row('delivery_zones', id);
  const result = await success(b, 'POST', '/delivery-zones/initialize-defaults', 201);
  expect(result.json().items).toHaveLength(3);
  expect(result.json().items).toContainEqual(
    expect.objectContaining({
      name: 'Dhaka suburbs',
      chargePoisha: 10000,
      bdAreaIds: [303, 309, 30260072],
    }),
  );
  for (const zone of result.json().items)
    expect((await f.row('delivery_zones', zone.id)).store_id).toBe(b.id);
  expect(await f.row('delivery_zones', id)).toEqual(before);
});
fixture('GET /delivery-zones/charge', async () => {
  const { a, b } = await pair();
  await deliveryZone(a);
  await success(b, 'POST', '/delivery-zones', 201, {
    name: 'Standard delivery',
    chargePoisha: 6000,
    isDefault: true,
  });
  const path = '/delivery-zones/charge?areaId=301';
  expect((await success(a, 'GET', path, 200)).json().chargePoisha).toBe(12000);
  expect((await success(b, 'GET', path, 200)).json().chargePoisha).toBe(6000);
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'GET', path)).statusCode).toBe(403);
});
fixture('GET /delivery-zones', async () => {
  const { a, b } = await pair(),
    aId = await deliveryZone(a),
    bId = await deliveryZone(b);
  for (const [shop, id] of [
    [a, aId],
    [b, bId],
  ] as const)
    expect(
      (await success(shop, 'GET', '/delivery-zones', 200))
        .json()
        .items.map((zone: { id: string }) => zone.id),
    ).toEqual([id]);
});
for (const method of ['PATCH', 'DELETE'] as const)
  fixture(`${method} /delivery-zones/:deliveryZoneId`, async () => {
    const { a, b } = await pair(),
      foreignId = await deliveryZone(a);
    await deliveryZone(b);
    const own = (
      await success(b, 'POST', '/delivery-zones', 201, { name: 'City', chargePoisha: 6000 })
    ).json().id as string;
    const payload = method === 'PATCH' ? { chargePoisha: 6500 } : undefined;
    await success(b, method, `/delivery-zones/${own}`, method === 'PATCH' ? 200 : 204, payload);
    expect(await f.row('delivery_zones', own)).toEqual(
      method === 'PATCH' ? expect.objectContaining({ charge_poisha: 6500 }) : undefined,
    );
    const before = await f.row('delivery_zones', foreignId);
    await hidden(
      b,
      method,
      (id) => `/delivery-zones/${id}`,
      foreignId,
      () => payload ?? {},
    );
    expect(await f.row('delivery_zones', foreignId)).toEqual(before);
  });
const metaAppSecret = 'shared-meta-test-app-secret';
const metaStart = '/channel-connections/meta/start';
const metaAccounts = '/channel-connections/meta/accounts';

async function metaGrant(shop: Shop, actor = shop.owner) {
  const result = await f.request(actor, 'POST', metaStart);
  expect(result.statusCode, result.body).toBe(201);
  const { authorizationUrl } = result.json();
  const url = new URL(authorizationUrl);
  return { state: url.searchParams.get('state'), code: url.searchParams.get('code') };
}

async function secondShopSession(shop: Shop) {
  const { token } = await app.get(SessionsService).create(shop.owner.id, { isRemembered: false });
  const cookie = `${SESSION_COOKIE}=${token}`;
  expect(
    (await f.request(cookie, 'POST', '/me/active-store', { storeId: shop.id })).statusCode,
  ).toBe(204);
  return cookie;
}

async function metaCacheKey(shop: Shop, actor: Actor, kind: 'state' | 'selection', key: string) {
  const session = await app
    .get(SessionsService)
    .resolve(actor.cookie.slice(SESSION_COOKIE.length + 1));
  expect(session).toBeDefined();
  const hash = createHash('sha256').update(key).digest('hex');
  return `meta-auth:${shop.id}:${actor.id}:${session!.id}:${kind}:${hash}`;
}

async function expectMetaCredentialEncrypted(shop: Shop, selectionId: string, actor = shop.owner) {
  const key = await metaCacheKey(shop, actor, 'selection', selectionId);
  const redis = app.get(ValkeyClient).connection;
  const packed = await redis.get(key);
  expect(packed).toBeTruthy();
  expect(packed).not.toContain('fake-meta-user-credential');
  const ttl = await redis.ttl(key);
  expect(ttl).toBeGreaterThan(0);
  expect(ttl).toBeLessThanOrEqual(600);
  const { keyVersion, ciphertext } = JSON.parse(packed!);
  const plaintext = app
    .get(EnvelopeEncryption)
    .decrypt(
      { owner: 'store', storeId: shop.id, purpose: 'meta-selection-token' },
      { keyVersion, ciphertext: Buffer.from(ciphertext, 'base64') },
    );
  expect(plaintext.toString()).toBe('fake-meta-user-credential');
  plaintext.fill(0);
  await redis.del(key);
}

fixture('POST /channel-connections/meta/start', async () => {
  const { a, b } = await pair();
  const foreign = await metaGrant(a);
  const own = await metaGrant(b);
  expect(foreign.state).toMatch(/^[a-zA-Z0-9_-]{43}$/);
  expect(own.state).toMatch(/^[a-zA-Z0-9_-]{43}$/);
  expect(own.state).not.toBe(foreign.state);
  const redis = app.get(ValkeyClient).connection;
  const key = await metaCacheKey(b, b.owner, 'state', own.state!);
  expect(await redis.get(key)).toBe('1');
  const ttl = await redis.ttl(key);
  expect(ttl).toBeGreaterThan(0);
  expect(ttl).toBeLessThanOrEqual(600);
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'POST', metaStart)).statusCode).toBe(403);
  await f.admin.pool.query("update memberships set built_in_role='admin' where id=$1", [
    b.membership,
  ]);
  const adminGrant = await metaGrant(b, b.member);
  const adminAccounts = await f.request(b.member, 'POST', metaAccounts, adminGrant);
  expect(adminAccounts.statusCode).toBe(201);
  await expectMetaCredentialEncrypted(b, adminAccounts.json().selectionId, b.member);
  const expired = await metaGrant(b);
  await redis.expire(await metaCacheKey(b, b.owner, 'state', expired.state!), 0);
  expect((await f.request(b.owner, 'POST', metaAccounts, expired)).statusCode).toBe(404);
  const aAccounts = await success(a, 'POST', metaAccounts, 201, foreign);
  await expectMetaCredentialEncrypted(a, aAccounts.json().selectionId);
  const bAccounts = await success(b, 'POST', metaAccounts, 201, own);
  await expectMetaCredentialEncrypted(b, bAccounts.json().selectionId);
  expect(await redis.get(key)).toBeNull();
});

async function denyMetaStateOutsideItsShop(
  a: Shop,
  b: Shop,
  input: Awaited<ReturnType<typeof metaGrant>>,
) {
  await f.admin.pool.query(
    "insert into memberships(id,store_id,user_id,built_in_role,status) values($1,$2,$3,'admin','active')",
    [randomUUID(), b.id, a.owner.id],
  );
  const selectB = await f.request(a.owner, 'POST', '/me/active-store', { storeId: b.id });
  expect(selectB.statusCode).toBe(204);
  const foreign = await f.request(a.owner, 'POST', metaAccounts, input);
  expect(foreign.statusCode).toBe(404);
  const selectA = await f.request(a.owner, 'POST', '/me/active-store', { storeId: a.id });
  expect(selectA.statusCode).toBe(204);
  return foreign.json();
}

async function denyCustomMetaRole(shop: Shop, input: Awaited<ReturnType<typeof metaGrant>>) {
  const role = await success(shop, 'POST', '/roles', 201, {
    name: 'দোকানের সেটিংস',
    permissions: {
      areas: { storeSettings: 'edit' },
      seeFullPhone: false,
      exportLists: false,
      refund: false,
    },
  });
  await f.admin.pool.query('update memberships set built_in_role=null,role_id=$2 where id=$1', [
    shop.membership,
    role.json().id,
  ]);
  for (const [url, body] of [
    [metaStart, undefined],
    [metaAccounts, input],
  ] as const) {
    const denied = await f.request(shop.member, 'POST', url, body);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe('META_LOGIN_ROLE_REQUIRED');
  }
}

fixture('POST /channel-connections/meta/accounts', async () => {
  const { a, b } = await pair();
  const foreign = await metaGrant(a);
  const own = await metaGrant(b);
  const wrongStore = await f.request(b.owner, 'POST', metaAccounts, foreign);
  const missing = await f.request(b.owner, 'POST', metaAccounts, { ...own, state: 'a'.repeat(43) });
  expect([wrongStore.statusCode, missing.statusCode]).toEqual([404, 404]);
  expect(wrongStore.json()).toEqual(missing.json());
  expect(await denyMetaStateOutsideItsShop(a, b, foreign)).toEqual(missing.json());
  const wrongSession = await f.request(await secondShopSession(b), 'POST', metaAccounts, own);
  expect(wrongSession.statusCode).toBe(404);
  expect(wrongSession.json()).toEqual(missing.json());
  await denyCustomMetaRole(b, own);
  await f.admin.pool.query(
    "update memberships set built_in_role='admin',role_id=null where id=$1",
    [b.membership],
  );
  const wrongUser = await f.request(b.member, 'POST', metaAccounts, own);
  expect(wrongUser.statusCode).toBe(404);
  expect(wrongUser.json()).toEqual(missing.json());

  const redemptions = await Promise.all([
    f.request(b.owner, 'POST', metaAccounts, own),
    f.request(b.owner, 'POST', metaAccounts, own),
  ]);
  expect(redemptions.map(({ statusCode }) => statusCode).sort()).toEqual([201, 404]);
  const authorized = redemptions.find(({ statusCode }) => statusCode === 201)!;
  expect(authorized.json()).toEqual({
    selectionId: expect.stringMatching(/^[a-zA-Z0-9_-]{43}$/),
    pages: [
      { id: '1001001', name: 'রিনার দোকান', instagram: { id: '1002001', name: 'rinas_shop' } },
      { id: '1001002', name: 'করিমের দোকান', instagram: null },
    ],
  });
  await expectMetaCredentialEncrypted(b, authorized.json().selectionId);
  expect((await f.request(b.owner, 'POST', metaAccounts, own)).statusCode).toBe(404);
  const aAccounts = await success(a, 'POST', metaAccounts, 201, foreign);
  await expectMetaCredentialEncrypted(a, aAccounts.json().selectionId);

  const rejectedCode = 'rejected-test-authorization-code';
  const invalid = await metaGrant(b);
  const rejected = await f.request(b.owner, 'POST', metaAccounts, {
    ...invalid,
    code: rejectedCode,
  });
  expect(rejected.statusCode).toBe(400);
  expect(rejected.json().error.code).toBe('META_LOGIN_REJECTED');
  expect(logs.contents()).toContain('Request completed');
  const sensitive = [
    own.state!,
    own.code!,
    rejectedCode,
    'fake-meta-user-credential',
    'fake-rina-page-credential',
    'fake-karim-page-credential',
  ];
  for (const value of sensitive) {
    expect(authorized.body).not.toContain(value);
    expect(rejected.body).not.toContain(value);
    expect(logs.contents()).not.toContain(value);
  }
});

fixture('GET /areas', async () => {
  const { a, b } = await pair();
  const own = (await success(a, 'GET', '/areas?parentId=3', 200)).json();
  expect(own.items).toContainEqual(
    expect.objectContaining({ id: 301, nameBn: 'ঢাকা', kind: 'district' }),
  );
  expect((await success(b, 'GET', '/areas?parentId=3', 200)).json()).toEqual(own);
  expect((await f.request(b.member, 'GET', '/areas?parentId=3')).statusCode).toBe(200);
  const upazilas = (await success(a, 'GET', '/areas?parentId=301', 200)).json();
  expect(upazilas.items).toContainEqual({
    id: 30260072,
    kind: 'upazila',
    parentId: 301,
    name: 'Savar',
    nameBn: 'সাভার',
  });
});
fixture('GET /areas/districts', async () => {
  const { a, b } = await pair();
  const own = (await success(a, 'GET', '/areas/districts', 200)).json();
  expect(own.items).toContainEqual(expect.objectContaining({ id: 301, kind: 'district' }));
  expect((await success(b, 'GET', '/areas/districts', 200)).json()).toEqual(own);
});

fixture('GET /areas/search', async () => {
  const { a, b } = await pair();
  const own = (await success(a, 'GET', '/areas/search?search=Savar', 200)).json();
  expect(own.items).toContainEqual(
    expect.objectContaining({ id: 30260072, districtName: expect.any(String) }),
  );
  expect((await success(b, 'GET', '/areas/search?search=Savar', 200)).json()).toEqual(own);
});

async function placeOrder(shop: Shop, variantId: string) {
  await deliveryZone(shop);
  await f.admin.pool.query('insert into store_counters(store_id) values ($1)', [shop.id]);
  const created = await f.request(
    shop.owner,
    'POST',
    '/orders',
    {
      buyer: { name: 'Rahim' },
      recipient: { name: 'রিনা', phone: phone(), address: 'ধানমন্ডি', areaId: 301 },
      items: [{ variantId, quantity: 1 }],
    },
    { 'idempotency-key': randomUUID() },
  );
  expect(created.statusCode, created.body).toBe(201);
}

fixture('GET /orders/catalogue/recent', async () => {
  const { a, b } = await pair();
  await placeOrder(a, await orderVariant(a));
  expect((await success(b, 'GET', '/orders/catalogue/recent', 200)).json()).toEqual([]);
  const own = await orderVariant(b);
  await placeOrder(b, own);
  const recent = (await success(b, 'GET', '/orders/catalogue/recent', 200)).json();
  expect(recent.map(({ variants }: { variants: { id: string }[] }) => variants[0]!.id)).toEqual([
    own,
  ]);
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'GET', '/orders/catalogue/recent')).statusCode).toBe(403);
});

fixture('GET /orders/customer-lookup', async () => {
  const { a, b } = await pair();
  const foreignPhone = phone();
  const ownPhone = phone();
  const foreign = (
    await success(a, 'POST', '/contacts', 201, { name: 'Foreign', phone: foreignPhone })
  ).json();
  const own = (await success(b, 'POST', '/contacts', 201, { name: 'Own', phone: ownPhone })).json();
  const lookup = (query: string) => success(b, 'GET', `/orders/customer-lookup?${query}`, 200);
  expect((await lookup(`phone=${foreignPhone}`)).json()).toEqual({ customer: null, openOrders: 0 });
  expect((await lookup(`phone=${ownPhone}`)).json()).toMatchObject({
    customer: { contactId: own.id, name: 'Own', phone: ownPhone },
  });
  const url = (contactId: string) => `/orders/customer-lookup?contactId=${contactId}`;
  const denied = await f.request(b.owner, 'GET', url(foreign.id));
  const absent = await f.request(b.owner, 'GET', url(randomUUID()));
  expect(denied.statusCode).toBe(404);
  expect(denied.json()).toEqual(absent.json());
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'GET', url(own.id))).statusCode).toBe(403);
});

fixture('POST /orders/fill-from-chat', async () => {
  const { a, b } = await pair();
  const url = '/orders/fill-from-chat';
  const text = 'Rahim 01712345678 Road 5 Savar';
  const driver = app.get<{ respond(request: { model: string }): Promise<object> }>(LLM_DRIVER);
  const respond = vi.spyOn(driver, 'respond').mockResolvedValue({
    kind: 'output',
    output: { name: 'Rahim', phone: '01712345678', address: 'Road 5', area: 'Savar' },
    model: 'fake',
    responseId: randomUUID(),
    usage: { inputTokens: 5, cachedInputTokens: 0, outputTokens: 5 },
  });
  for (const shop of [a, b])
    expect((await success(shop, 'POST', url, 200, { text })).json()).toMatchObject({
      name: 'Rahim',
      phone: '01712345678',
      area: { id: 30260072 },
    });
  respond.mockRestore();
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'POST', url, { text })).statusCode).toBe(403);
});
async function knowledgeItem(shop: Shop, answer: string) {
  return (await success(shop, 'POST', '/knowledge-items', 201, { kind: 'policy', answer })).json()
    .id as string;
}
fixture('POST /knowledge-items', async () => {
  const { a, b } = await pair();
  const foreign = await knowledgeItem(a, 'ঢাকায় ৬০ টাকা।');
  const before = await f.row('knowledge_items', foreign);
  const own = await knowledgeItem(b, 'ঢাকার বাইরে ১২০ টাকা।');
  expect((await f.row('knowledge_items', own)).store_id).toBe(b.id);
  expect(await f.row('knowledge_items', foreign)).toEqual(before);
  expect(
    (
      await f.request(b.member, 'POST', '/knowledge-items', {
        kind: 'policy',
        answer: 'বন্ধের সময় রাত আটটা।',
      })
    ).statusCode,
  ).toBe(403);
});
fixture('POST /knowledge-items/csv', async () => {
  const { a, b } = await pair();
  const url = '/knowledge-items/csv';
  const foreign = await knowledgeItem(a, 'ঢাকায় ৬০ টাকা।');
  const before = await f.row('knowledge_items', foreign);
  const csv = '\uFEFFtitle,question,answer\nডেলিভারি,ঢাকায় চার্জ কত?,ঢাকায় ৬০ টাকা।\n,,উত্তর\n';
  expect((await success(b, 'POST', url, 201, { csv })).json()).toMatchObject({
    createdCount: 1,
    errors: [{ row: 3, column: 'question' }],
  });
  const own = await f.admin.pool.query<{ store_id: string; title: string }>(
    "select store_id, title from knowledge_items where question='ঢাকায় চার্জ কত?'",
  );
  expect(own.rows).toEqual([{ store_id: b.id, title: 'ডেলিভারি' }]);
  expect(await f.row('knowledge_items', foreign)).toEqual(before);
  expect((await f.request(b.member, 'POST', url, { csv })).statusCode).toBe(403);
});
fixture('POST /knowledge-items/uploads', async () => {
  const { a, b } = await pair();
  const url = '/knowledge-items/uploads';
  const metadata = { fileName: 'Return policy.txt', contentType: 'text/plain', sizeBytes: 40 };
  const foreign = (await success(a, 'POST', url, 201, metadata)).json();
  const before = await f.row('files', foreign.fileId);

  expect((await f.request(b.member, 'POST', url, metadata)).statusCode).toBe(403);
  await f.admin.pool.query(
    "update memberships set built_in_role = 'admin' where store_id = $1 and user_id = $2",
    [b.id, b.member.id],
  );
  const res = await f.request(b.member, 'POST', url, metadata);
  expect(res.statusCode, res.body).toBe(201);
  const { fileId, uploadUrl } = res.json();
  const objectKey = `stores/${b.id}/knowledge/${fileId}`;
  expect(new URL(uploadUrl).pathname).toContain(objectKey);
  expect(await f.row('files', fileId)).toMatchObject({
    store_id: b.id,
    object_key: objectKey,
    purpose: 'knowledge_file',
    file_name: 'Return policy.txt',
    status: 'pending',
  });
  await success(b, 'POST', '/knowledge-items', 201, { kind: 'file', fileId });
  await hidden(
    b,
    'POST',
    () => '/knowledge-items',
    foreign.fileId,
    (id) => ({
      kind: 'file',
      fileId: id,
    }),
  );
  expect(await f.row('files', foreign.fileId)).toEqual(before);
});
fixture('POST /knowledge-items/polish', async () => {
  const { b } = await pair();
  const url = '/knowledge-items/polish';
  const draft = { question: 'ঢাকায় ডেলিভারি কত?', answer: 'ঢাকায় ডেলিভারি ৬০ টাকা' };
  expect((await f.request(b.member, 'POST', url, draft)).statusCode).toBe(403);
  await success(b, 'POST', url, 400, { answer: '   ' });
  // Without content credits a polish is refused before any model call.
  await success(b, 'POST', url, 409, draft);
  const plan = await f.admin.pool.query<{ limits: object }>(
    'select limits from plans where id=$1',
    [f.plan],
  );
  await allowContentCredits();
  const driver = app.get<{ respond(request: { model: string }): Promise<object> }>(LLM_DRIVER);
  const respond = vi.spyOn(driver, 'respond').mockResolvedValueOnce({
    kind: 'output',
    output: { answer: 'ঢাকায় ডেলিভারি চার্জ ৬০ টাকা।' },
    model: 'fake',
    responseId: randomUUID(),
    usage: { inputTokens: 5, cachedInputTokens: 0, outputTokens: 5 },
  });
  try {
    expect((await success(b, 'POST', url, 200, draft)).json()).toEqual({
      answer: 'ঢাকায় ডেলিভারি চার্জ ৬০ টাকা।',
    });
    const charged = await f.admin.pool.query<{ reference: string }>(
      "select reference from usage_events where store_id=$1 and unit='ai_content'",
      [b.id],
    );
    expect(charged.rows.map(({ reference }) => reference)).toEqual([
      expect.stringMatching(/^polish:/),
    ]);
  } finally {
    // The plan is shared by every route test; later ones expect it without content credits.
    await f.admin.pool.query('update plans set limits=$2 where id=$1', [
      f.plan,
      plan.rows[0]!.limits,
    ]);
    respond.mockRestore();
  }
});
fixture('POST /knowledge-items/keywords', async () => {
  const { b } = await pair();
  const url = '/knowledge-items/keywords';
  expect(
    (await f.request(b.member, 'POST', url, { question: 'Showroom kothay?' })).statusCode,
  ).toBe(403);
  await success(b, 'POST', url, 400, {});
  const driver = app.get<{ respond(request: { model: string }): Promise<object> }>(LLM_DRIVER);
  const respond = vi.spyOn(driver, 'respond').mockResolvedValueOnce({
    kind: 'output',
    output: { keywords: ['Showroom', 'শোরুম', 'dokan kothay', 'Showroom'] },
    model: 'fake',
    responseId: randomUUID(),
    usage: { inputTokens: 5, cachedInputTokens: 0, outputTokens: 5 },
  });
  try {
    expect((await success(b, 'POST', url, 200, { question: 'Showroom kothay?' })).json()).toEqual({
      keywords: ['showroom', 'শোরুম', 'dokan kothay'],
    });
  } finally {
    respond.mockRestore();
  }
});
fixture('GET /knowledge-items', async () => {
  const { a, b } = await pair();
  const first = await knowledgeItem(a, 'ঢাকায় ৬০ টাকা।');
  const second = await knowledgeItem(b, 'ঢাকার বাইরে ১২০ টাকা।');
  expect((await success(a, 'GET', '/knowledge-items', 200)).json().items).toMatchObject([
    { id: first },
  ]);
  expect((await success(b, 'GET', '/knowledge-items', 200)).json().items).toMatchObject([
    { id: second },
  ]);
});
fixture('GET /knowledge-items/:knowledgeItemId', async () => {
  const { a, b } = await pair();
  const id = await knowledgeItem(a, 'ঢাকায় ৬০ টাকা।');
  expect((await success(a, 'GET', `/knowledge-items/${id}`, 200)).json().answer).toBe(
    'ঢাকায় ৬০ টাকা।',
  );
  await hidden(b, 'GET', (value) => `/knowledge-items/${value}`, id);
});
for (const method of ['PATCH', 'DELETE'] as const)
  fixture(`${method} /knowledge-items/:knowledgeItemId`, async () => {
    const { a, b } = await pair();
    const foreign = await knowledgeItem(a, 'ঢাকায় ৬০ টাকা।');
    const own = await knowledgeItem(b, 'ঢাকার বাইরে ১২০ টাকা।');
    const before = await f.row('knowledge_items', foreign);
    const url = (id: string) => `/knowledge-items/${id}`;
    const body = method === 'PATCH' ? { answer: 'ঢাকার বাইরে ১৫০ টাকা।' } : undefined;
    const response = await success(b, method, url(own), method === 'PATCH' ? 200 : 204, body);
    if (body) expect(response.json()).toMatchObject(body);
    else expect(await f.row('knowledge_items', own)).toBeUndefined();
    await hidden(b, method, url, foreign, body ? () => body : undefined);
    expect(await f.row('knowledge_items', foreign)).toEqual(before);
  });
async function unansweredQuestion(shop: Shop, question: string) {
  const { rows } = await f.admin.pool.query<{ id: string }>(
    `insert into ai_unanswered_questions
       (id, store_id, question, embedding, embedding_model, cause, first_asked_at, last_asked_at)
     values (gen_random_uuid(), $1, $2, array_fill(0.5::real, array[512])::vector, 'test-model',
       'no_match', now(), now()) returning id`,
    [shop.id, question],
  );
  return rows[0]!.id;
}
fixture('GET /ai-unanswered-questions', async () => {
  const { a, b } = await pair();
  const first = await unansweredQuestion(a, 'return nen?');
  const second = await unansweredQuestion(b, 'warranty ache?');
  expect((await success(a, 'GET', '/ai-unanswered-questions', 200)).json().items).toMatchObject([
    { id: first },
  ]);
  expect((await success(b, 'GET', '/ai-unanswered-questions', 200)).json().items).toMatchObject([
    { id: second },
  ]);
});
fixture('POST /ai-unanswered-questions/:id/answer', async () => {
  const { a, b } = await pair();
  const foreign = await unansweredQuestion(a, 'return nen?');
  const own = await unansweredQuestion(b, 'warranty ache?');
  const before = await f.row('ai_unanswered_questions', foreign);
  const url = (id: string) => `/ai-unanswered-questions/${id}/answer`;
  const body = { answer: '৭ দিনের ওয়ারেন্টি।', keywords: ['warranty'] };
  const taught = (await success(b, 'POST', url(own), 200, body)).json();
  expect(taught).toMatchObject({ question: 'warranty ache?', answer: body.answer });
  await hidden(b, 'POST', url, foreign, () => body);
  expect(await f.row('ai_unanswered_questions', foreign)).toEqual(before);
});
fixture('POST /ai-unanswered-questions/:id/dismiss', async () => {
  const { a, b } = await pair();
  const foreign = await unansweredQuestion(a, 'return nen?');
  const own = await unansweredQuestion(b, 'warranty ache?');
  const before = await f.row('ai_unanswered_questions', foreign);
  const url = (id: string) => `/ai-unanswered-questions/${id}/dismiss`;
  await success(b, 'POST', url(own), 204);
  await hidden(b, 'POST', url, foreign);
  expect(await f.row('ai_unanswered_questions', foreign)).toEqual(before);
});
async function agentSettings(shop: Shop) {
  return (
    await f.admin.pool.query(
      'select to_jsonb(t) as row from ai_agent_settings t where store_id = $1',
      [shop.id],
    )
  ).rows[0]?.row;
}
const testQuestions = [
  { question: 'price koto?', expectedAnswer: '১২০০ টাকা' },
  { question: 'delivery koto?', expectedAnswer: 'ঢাকায় ৬০ টাকা' },
  { question: 'M size ache?', expectedAnswer: 'হ্যাঁ, আছে' },
];
const settingsBody = (version: number, replyLanguage: 'bn' | 'en') => ({
  version,
  isAutoReplyOn: true,
  replyLanguage,
  abilities: {
    answerQuestions: true,
    showProducts: true,
    takeOrders: false,
    confirmOrders: true,
    courierUpdates: true,
    askForReview: true,
    answerComments: true,
    followUp: 'hot',
    suggestAddOns: false,
    productCardStyle: 'buttons',
  },
  handoverRules: {
    damagedOrWrong: true,
    refundsAndExchanges: true,
    specialRequests: false,
    discounts: true,
  },
  returnToAiMinutes: 60,
  extraRules: null,
});
fixture('PUT /ai-agent/settings', async () => {
  const { a, b } = await pair();
  const url = '/ai-agent/settings';
  await success(a, 'PUT', url, 200, settingsBody(0, 'bn'));
  const before = await agentSettings(a);
  expect((await f.request(b.member, 'PUT', url, settingsBody(0, 'en'))).statusCode).toBe(403);
  await success(b, 'PUT', url, 200, settingsBody(0, 'en'));
  expect(await agentSettings(a)).toEqual(before);
  expect((await agentSettings(b)).reply_language).toBe('en');
});
fixture('GET /ai-agent/settings', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/ai-agent/settings', 200, settingsBody(0, 'bn'));
  expect((await success(a, 'GET', '/ai-agent/settings', 200)).json().replyLanguage).toBe('bn');
  expect((await success(b, 'GET', '/ai-agent/settings', 200)).json()).toMatchObject({
    version: 0,
    isAutoReplyOn: false,
  });
});
fixture('GET /ai-agent/settings/usage', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b])
    expect((await success(shop, 'GET', '/ai-agent/settings/usage', 200)).json()).toMatchObject({
      allowance: expect.any(Number),
      remaining: expect.any(Number),
    });
});
fixture('GET /ai-agent/knowledge-summary', async () => {
  const { a, b } = await pair();
  await orderVariant(a);
  await deliveryZone(a);
  const extraRules = 'No exchange on sale items.';
  await success(a, 'PUT', '/ai-agent/settings', 200, { ...settingsBody(0, 'bn'), extraRules });
  expect((await success(a, 'GET', '/ai-agent/knowledge-summary', 200)).json()).toEqual({
    productsCount: 1,
    storeRulesCount: 2,
  });
  expect((await success(b, 'GET', '/ai-agent/knowledge-summary', 200)).json()).toEqual({
    productsCount: 0,
    storeRulesCount: 0,
  });
});
fixture('PUT /ai-agent/test-questions', async () => {
  const { a, b } = await pair();
  const url = '/ai-agent/test-questions';
  await success(a, 'PUT', url, 200, { questions: testQuestions });
  const before = await agentSettings(a);
  expect((await f.request(b.member, 'PUT', url, { questions: testQuestions })).statusCode).toBe(
    403,
  );
  await success(b, 'PUT', url, 200, { questions: testQuestions.slice(0, 1) });
  expect(await agentSettings(a)).toEqual(before);
  expect((await agentSettings(b)).test_questions).toHaveLength(1);
});
fixture('GET /ai-agent/test-questions', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/ai-agent/test-questions', 200, { questions: testQuestions });
  expect((await success(a, 'GET', '/ai-agent/test-questions', 200)).json().questions).toEqual(
    testQuestions,
  );
  expect((await success(b, 'GET', '/ai-agent/test-questions', 200)).json().questions).toEqual([]);
});
fixture('PUT /ai-agent/testers', async () => {
  const { a, b } = await pair();
  const foreign = await contact(a);
  const own = await contact(b);
  await hidden(
    b,
    'PUT',
    () => '/ai-agent/testers',
    foreign,
    (id) => ({ contactIds: [id] }),
  );
  expect(await agentSettings(b)).toBeUndefined();
  expect(
    (await f.request(b.member, 'PUT', '/ai-agent/testers', { contactIds: [own] })).statusCode,
  ).toBe(403);
  await success(b, 'PUT', '/ai-agent/testers', 200, { contactIds: [own] });
  expect((await agentSettings(b)).testers).toEqual([own]);
  expect(await agentSettings(a)).toBeUndefined();
});
fixture('GET /ai-agent/testers', async () => {
  const { a, b } = await pair();
  const own = await contact(a);
  await success(a, 'PUT', '/ai-agent/testers', 200, { contactIds: [own] });
  expect((await success(a, 'GET', '/ai-agent/testers', 200)).json().contactIds).toEqual([own]);
  expect((await success(b, 'GET', '/ai-agent/testers', 200)).json().contactIds).toEqual([]);
});
fixture('POST /ai-agent/test', async () => {
  const { a, b } = await pair();
  const url = '/ai-agent/test';
  expect((await f.request(b.member, 'POST', url, { question: 'price koto?' })).statusCode).toBe(
    403,
  );
  const driver = app.get<{ respond(request: { model: string }): Promise<object> }>(LLM_DRIVER);
  const usage = { inputTokens: 5, cachedInputTokens: 0, outputTokens: 5 };
  const respond = vi
    .spyOn(driver, 'respond')
    .mockResolvedValueOnce({
      kind: 'output',
      output: {
        intent: 'greeting',
        language: 'banglish',
        sentiment: 'neutral',
        asksForPerson: false,
        confidence: 'high',
        handover: null,
        laterProduct: null,
      },
      model: 'fake',
      responseId: randomUUID(),
      usage,
    })
    .mockResolvedValueOnce({
      kind: 'output',
      output: { reply: 'Ji bolun' },
      model: 'fake',
      responseId: randomUUID(),
      usage,
    });
  expect((await success(a, 'POST', url, 200, { question: 'hello' })).json()).toEqual({
    kind: 'reply',
    text: 'Ji bolun',
    source: { kind: 'general' },
  });
  respond.mockRestore();
  for (const shop of [a, b])
    expect(
      await f.admin.pool.query('select 1 from messages where store_id = $1', [shop.id]),
    ).toMatchObject({
      rowCount: 0,
    });
});
fixture('POST /ai-agent/channel-connections/:channelConnectionId/go-live', async () => {
  const { a, b } = await pair();
  const foreign = await seedChannel(a);
  const before = await f.row('channel_connections', foreign);
  await hidden(b, 'POST', (id) => `/ai-agent/channel-connections/${id}/go-live`, foreign);
  expect(await f.row('channel_connections', foreign)).toEqual(before);
  const own = await seedChannel(b);
  expect(
    (await f.request(b.member, 'POST', `/ai-agent/channel-connections/${own}/go-live`)).statusCode,
  ).toBe(403);
});
fixture('POST /contacts/:contactId/consents', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  const answer = { channel: 'sms', status: 'granted', note: 'দোকানে এসে রাজি হয়েছেন' };
  const own = await success(a, 'POST', `/contacts/${id}/consents`, 201, answer);
  expect(own.json()).toMatchObject({ contactId: id, status: 'granted', source: 'manual' });
  await hidden(
    b,
    'POST',
    (value) => `/contacts/${value}/consents`,
    id,
    () => ({ ...answer, status: 'withdrawn' }),
  );
  const rows = await f.admin.pool.query(
    'select id, store_id, status from consents where contact_id=$1',
    [id],
  );
  expect(rows.rows).toEqual([{ id: own.json().id, store_id: a.id, status: 'granted' }]);
});
for (const part of [
  'summary',
  'orders',
  'activity',
  'campaigns',
  'notes',
  'marketing-preferences',
]) {
  fixture(`GET /contacts/:contactId/${part}`, async () => {
    const { a, b } = await pair(),
      id = await contact(a);
    await success(a, 'GET', `/contacts/${id}/${part}`, 200);
    await hidden(b, 'GET', (value) => `/contacts/${value}/${part}`, id);
  });
}
fixture('GET /contacts/:contactId/follow-ups', async () => {
  const { a, b } = await pair();
  const id = await contact(a);
  const url = (value: string) => `/contacts/${value}/follow-ups`;
  const created = await success(a, 'POST', url(id), 201, followUpInput(a.owner.id));
  const page = (await success(a, 'GET', url(id), 200)).json();
  expect(page.items).toEqual([created.json()]);
  await hidden(b, 'GET', url, id);
});

fixture('POST /contacts/:contactId/follow-ups', async () => {
  const { a, b } = await pair();
  const id = await contact(a);
  const url = (value: string) => `/contacts/${value}/follow-ups`;
  const input = followUpInput(a.owner.id);
  expect((await success(a, 'POST', url(id), 201, input)).json()).toMatchObject({
    ...input,
    status: 'open',
  });
  await hidden(b, 'POST', url, id, () => followUpInput(b.owner.id));
  expect((await f.request(a.owner, 'POST', url(id), followUpInput(b.owner.id))).statusCode).toBe(
    400,
  );
  expect(
    (await f.request(a.owner, 'POST', url(id), { ...input, dueAt: '2020-01-01T00:00:00.000Z' }))
      .statusCode,
  ).toBe(400);
});

fixture('PATCH /contacts/:contactId/follow-ups/:followUpId', async () => {
  const { a, b } = await pair();
  const id = await contact(a);
  const path = `/contacts/${id}/follow-ups`;
  const created = (await success(a, 'POST', path, 201, followUpInput(a.owner.id))).json();
  const own = `${path}/${created.id}`;
  expect((await f.request(a.member, 'POST', path, followUpInput(a.member.id))).statusCode).toBe(
    403,
  );
  expect((await f.request(a.member, 'PATCH', own, { action: 'complete' })).statusCode).toBe(403);
  await success(a, 'PATCH', own, 200, { action: 'assign', assigneeUserId: a.member.id });
  expect(
    (await f.request(a.member, 'PATCH', own, { action: 'assign', assigneeUserId: null }))
      .statusCode,
  ).toBe(403);
  const otherContact = await contact(b);
  await hidden(
    b,
    'PATCH',
    (value) => `/contacts/${otherContact}/follow-ups/${value}`,
    created.id,
    () => ({
      action: 'complete',
    }),
  );
  const dueAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const snoozed = await f.request(a.member, 'PATCH', own, { action: 'snooze', dueAt });
  expect(snoozed.statusCode, snoozed.body).toBe(200);
  expect(snoozed.json().dueAt).toBe(dueAt);
  const unassigned = await success(a, 'PATCH', own, 200, {
    action: 'assign',
    assigneeUserId: null,
  });
  expect(unassigned.json().assigneeUserId).toBeNull();
  const completed = await success(a, 'PATCH', own, 200, { action: 'complete' });
  expect(completed.json()).toMatchObject({ status: 'done', doneAt: expect.any(String) });
  expect((await f.request(a.owner, 'PATCH', own, { action: 'snooze', dueAt })).statusCode).toBe(
    409,
  );
});

fixture('GET /contacts/follow-up-assignees', async () => {
  const { a, b } = await pair();
  const users = (await success(a, 'GET', '/contacts/follow-up-assignees', 200)).json();
  expect(users).toContainEqual({ userId: a.owner.id, name: expect.any(String) });
  expect(users.map((entry: { userId: string }) => entry.userId)).not.toContain(b.owner.id);
});

function followUpInput(assigneeUserId: string) {
  return {
    title: 'শুক্রবারে কল করুন',
    dueAt: new Date(Date.now() + 86_400_000).toISOString(),
    assigneeUserId,
  };
}

fixture('POST /contacts/:contactId/notes', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  const own = await success(a, 'POST', `/contacts/${id}/notes`, 201, { body: 'শুক্রবারে ডেলিভারি' });
  await hidden(
    b,
    'POST',
    (value) => `/contacts/${value}/notes`,
    id,
    () => ({ body: 'অন্যের নোট' }),
  );
  const rows = await f.admin.pool.query(
    'select id, store_id from contact_notes where contact_id=$1',
    [id],
  );
  expect(rows.rows).toEqual([{ id: own.json().id, store_id: a.id }]);
});
fixture('GET /contacts/:contactId/addresses', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  await success(a, 'GET', `/contacts/${id}/addresses`, 200);
  await hidden(b, 'GET', (value) => `/contacts/${value}/addresses`, id);
});
const address = { label: 'Home', addressLine: 'বাড়ি ১২, মিরপুর', district: 'Dhaka', bdAreaId: null };
fixture('POST /contacts/:contactId/addresses', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  const own = await success(a, 'POST', `/contacts/${id}/addresses`, 201, address);
  expect(own.json()).toMatchObject({ label: 'Home', isDefault: true });
  await hidden(
    b,
    'POST',
    (value) => `/contacts/${value}/addresses`,
    id,
    () => address,
  );
  const rows = await f.admin.pool.query(
    'select store_id from contact_addresses where contact_id=$1',
    [id],
  );
  expect(rows.rows).toEqual([{ store_id: a.id }]);
});
fixture('PATCH /contacts/:contactId/addresses/:addressId', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  const saved = (await success(a, 'POST', `/contacts/${id}/addresses`, 201, address)).json().id;
  await success(a, 'PATCH', `/contacts/${id}/addresses/${saved}`, 200, { label: 'Office' });
  await hidden(
    b,
    'PATCH',
    (value) => `/contacts/${value}/addresses/${saved}`,
    id,
    () => ({ label: 'x' }),
  );
  const rows = await f.admin.pool.query('select label from contact_addresses where id=$1', [saved]);
  expect(rows.rows).toEqual([{ label: 'Office' }]);
});
fixture('DELETE /contacts/:contactId/addresses/:addressId', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  const saved = (await success(a, 'POST', `/contacts/${id}/addresses`, 201, address)).json().id;
  await hidden(b, 'DELETE', (value) => `/contacts/${value}/addresses/${saved}`, id);
  await success(a, 'DELETE', `/contacts/${id}/addresses/${saved}`, 204);
  const rows = await f.admin.pool.query('select 1 from contact_addresses where id=$1', [saved]);
  expect(rows.rows).toEqual([]);
});
fixture('PUT /contacts/:contactId/marketing-preferences/:channel', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  const own = await success(a, 'PUT', `/contacts/${id}/marketing-preferences/sms`, 200, {
    subscribed: true,
  });
  expect(own.json()[1]).toMatchObject({ channel: 'sms', status: 'granted' });
  await hidden(
    b,
    'PUT',
    (value) => `/contacts/${value}/marketing-preferences/sms`,
    id,
    () => ({ subscribed: false }),
  );
  const rows = await f.admin.pool.query('select status from consents where contact_id=$1', [id]);
  expect(rows.rows).toEqual([{ status: 'granted' }]);
});
const khataBytes = Buffer.from('%PDF-1.7\n%%EOF\n');
const khataPage = { contentType: 'application/pdf', sizeBytes: khataBytes.length };
async function newKhataPage(shop: Shop) {
  const created = await success(shop, 'POST', '/khata-scans/pages', 201, khataPage);
  expect(created.json().uploadUrl).toContain(`/khata/${shop.id}/`);
  return created.json().pageId as string;
}
async function allowKhataPages(quantity = 10) {
  await f.admin.pool.query('update plans set limits=limits || $2::jsonb where id=$1', [
    f.plan,
    JSON.stringify({ ai_credits: quantity * 5 }),
  ]);
}
fixture('POST /khata-scans/pages', async () => {
  const { a, b } = await pair(),
    id = await newKhataPage(a),
    before = await f.row('khata_pages', id);
  const own = await newKhataPage(b);
  expect((await f.row('khata_pages', own)).store_id).toBe(b.id);
  expect(await f.row('khata_pages', id)).toEqual(before);
  expect((await f.request(a.member, 'POST', '/khata-scans/pages', khataPage)).statusCode).toBe(403);
});
fixture('POST /khata-scans/pages/:pageId/read', async () => {
  const { a, b } = await pair(),
    own = await newKhataPage(a),
    foreign = await newKhataPage(a);
  await allowKhataPages();
  const storage = app.get<ReturnType<typeof createFileStorageDriver>>(FILE_STORAGE_DRIVER);
  const metadata = vi.spyOn(storage, 'getObjectMetadata').mockResolvedValue(khataPage);
  const read = vi
    .spyOn(storage, 'readBytes')
    .mockResolvedValue({ kind: 'found', bytes: khataBytes });
  const write = vi.spyOn(storage, 'writeBytes').mockResolvedValue();
  try {
    const queued = await success(a, 'POST', `/khata-scans/pages/${own}/read`, 202);
    expect(queued.json()).toMatchObject({ id: own, status: 'reading' });
    const before = await f.row('khata_pages', foreign);
    await hidden(b, 'POST', (id) => `/khata-scans/pages/${id}/read`, foreign);
    expect(await f.row('khata_pages', foreign)).toEqual(before);
  } finally {
    await f.admin.pool.query("update plans set limits=limits - 'ai_credits' where id=$1", [f.plan]);
    metadata.mockRestore();
    read.mockRestore();
    write.mockRestore();
  }
});
fixture('GET /khata-scans/pages/:pageId', async () => {
  const { a, b } = await pair(),
    id = await newKhataPage(a);
  expect((await success(a, 'GET', `/khata-scans/pages/${id}`, 200)).json()).toMatchObject({
    id,
    status: 'uploaded',
    rows: [],
  });
  await hidden(b, 'GET', (value) => `/khata-scans/pages/${value}`, id);
});
async function readKhataPage(shop: Shop) {
  const id = await newKhataPage(shop);
  const rowId = randomUUID();
  await f.admin.pool.query("update khata_pages set status='read' where id=$1", [id]);
  await f.admin.pool.query(
    "insert into khata_rows(id,store_id,page_id,row_number,name,phone,amount_poisha,kind,confidence) values($1,$2,$3,1,'Rahim','01712345678',5000,'baki',90)",
    [rowId, shop.id, id],
  );
  return { id, decisions: { rows: [{ rowId, action: 'import' }] } };
}
fixture('POST /khata-scans/pages/:pageId/import', async () => {
  const { a, b } = await pair(),
    own = await readKhataPage(a),
    foreign = await readKhataPage(a);
  const imported = await success(
    a,
    'POST',
    `/khata-scans/pages/${own.id}/import`,
    201,
    own.decisions,
  );
  expect(imported.json()).toMatchObject({ pageId: own.id, status: 'done', rowsImported: 1 });
  const before = await f.row('khata_pages', foreign.id);
  await hidden(
    b,
    'POST',
    (id) => `/khata-scans/pages/${id}/import`,
    foreign.id,
    () => foreign.decisions,
  );
  expect(await f.row('khata_pages', foreign.id)).toEqual(before);
  const denied = await f.request(
    a.member,
    'POST',
    `/khata-scans/pages/${foreign.id}/import`,
    foreign.decisions,
  );
  expect(denied.statusCode).toBe(403);
});
fixture('POST /khata-scans/imports/:importId/undo', async () => {
  const { a, b } = await pair(),
    page = await readKhataPage(a);
  const imported = await success(
    a,
    'POST',
    `/khata-scans/pages/${page.id}/import`,
    201,
    page.decisions,
  );
  const importId = imported.json().id as string;
  await hidden(b, 'POST', (id) => `/khata-scans/imports/${id}/undo`, importId);
  expect((await f.row('khata_imports', importId)).status).toBe('done');
  expect(
    (await f.request(a.member, 'POST', `/khata-scans/imports/${importId}/undo`)).statusCode,
  ).toBe(403);
  const undone = await success(a, 'POST', `/khata-scans/imports/${importId}/undo`, 200);
  expect(undone.json()).toMatchObject({ id: importId, status: 'undone' });
});
fixture('GET /khata-scans/imports', async () => {
  const { a, b } = await pair(),
    page = await readKhataPage(a);
  const imported = await success(
    a,
    'POST',
    `/khata-scans/pages/${page.id}/import`,
    201,
    page.decisions,
  );
  const own = await success(a, 'GET', '/khata-scans/imports', 200);
  expect(own.json().map((item: { id: string }) => item.id)).toEqual([imported.json().id]);
  const foreign = await success(b, 'GET', '/khata-scans/imports', 200);
  expect(foreign.json()).toEqual([]);
  expect((await f.request(a.member, 'GET', '/khata-scans/imports')).statusCode).toBe(403);
});
async function dueEntries(shop: Shop, contactId: string) {
  await success(shop, 'POST', `/due-book/customers/${contactId}/baki`, 201, {
    amountPoisha: 95000,
  });
  return success(shop, 'POST', `/due-book/customers/${contactId}/payments`, 201, {
    amountPoisha: 20000,
    method: 'cash',
  });
}
async function dueEntryId(shop: Shop, contactId: string) {
  const result = await success(shop, 'POST', `/due-book/customers/${contactId}/baki`, 201, {
    amountPoisha: 1000,
  });
  return result.json().entry.id as string;
}
async function dueMessageId(shop: Shop, contactId: string) {
  const id = randomUUID();
  await f.admin.pool.query(
    "insert into due_messages(id,store_id,contact_id,kind,body) values($1,$2,$3,'reminder','নমুনা')",
    [id, shop.id, contactId],
  );
  return id;
}
fixture('GET /due-book/summary', async () => {
  const { a, b } = await pair();
  await dueEntries(a, await contact(a));
  await success(b, 'POST', `/due-book/customers/${await contact(b)}/baki`, 201, {
    amountPoisha: 5000,
  });
  expect((await success(a, 'GET', '/due-book/summary', 200)).json()).toMatchObject({
    totalOwedPoisha: 75000,
    customersOwing: 1,
    collectedLast7DaysPoisha: 20000,
  });
  expect((await success(b, 'GET', '/due-book/summary', 200)).json()).toMatchObject({
    totalOwedPoisha: 5000,
    customersOwing: 1,
    collectedLast7DaysPoisha: 0,
  });
  expect((await f.request(a.member, 'GET', '/due-book/summary')).statusCode).toBe(403);
});
fixture('GET /due-book/customers', async () => {
  const { a, b } = await pair(),
    aId = await contact(a),
    bId = await contact(b);
  await dueEntries(a, aId);
  await dueEntries(b, bId);
  for (const [shop, own, foreign] of [
    [a, aId, bId],
    [b, bId, aId],
  ] as const) {
    const ids = (await success(shop, 'GET', '/due-book/customers', 200))
      .json()
      .items.map((item: { contactId: string }) => item.contactId);
    expect(ids).toEqual([own]);
    expect(ids).not.toContain(foreign);
  }
  expect((await f.request(a.member, 'GET', '/due-book/customers')).statusCode).toBe(403);
});
fixture('GET /due-book/customers/:contactId', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  await dueEntries(a, id);
  expect((await success(a, 'GET', `/due-book/customers/${id}`, 200)).json()).toMatchObject({
    contactId: id,
    balancePoisha: 75000,
  });
  await hidden(b, 'GET', (value) => `/due-book/customers/${value}`, id);
});
fixture('GET /due-book/customers/:contactId/entries', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  await dueEntries(a, id);
  const own = await success(a, 'GET', `/due-book/customers/${id}/entries`, 200);
  expect(own.json().items.map((item: { kind: string }) => item.kind)).toEqual(['payment', 'baki']);
  await hidden(b, 'GET', (value) => `/due-book/customers/${value}/entries`, id);
});
fixture('POST /due-book/customers/:contactId/baki', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  const input = { amountPoisha: 95000, note: 'দুটি শাড়ি' };
  const own = await success(a, 'POST', `/due-book/customers/${id}/baki`, 201, input);
  expect(own.json().balance).toMatchObject({ contactId: id, balancePoisha: 95000 });
  await hidden(
    b,
    'POST',
    (value) => `/due-book/customers/${value}/baki`,
    id,
    () => input,
  );
  const rows = await f.admin.pool.query('select store_id from due_entries where contact_id=$1', [
    id,
  ]);
  expect(rows.rows).toEqual([{ store_id: a.id }]);
  expect(
    (await f.request(a.member, 'POST', `/due-book/customers/${id}/baki`, input)).statusCode,
  ).toBe(403);
  const body = { ...input, storeId: b.id };
  expect(
    (await f.request(a.owner, 'POST', `/due-book/customers/${id}/baki`, body)).statusCode,
  ).toBe(400);
});
fixture('POST /due-book/customers/:contactId/payments', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  await success(a, 'POST', `/due-book/customers/${id}/baki`, 201, { amountPoisha: 95000 });
  const input = { amountPoisha: 50000, method: 'bkash' };
  const own = await success(a, 'POST', `/due-book/customers/${id}/payments`, 201, input);
  expect(own.json().balance.balancePoisha).toBe(45000);
  await hidden(
    b,
    'POST',
    (value) => `/due-book/customers/${value}/payments`,
    id,
    () => input,
  );
  const rows = await f.admin.pool.query('select kind from due_entries where contact_id=$1', [id]);
  expect(rows.rows).toHaveLength(2);
});
fixture('POST /due-book/customers/:contactId/write-offs', async () => {
  const { a, b } = await pair(),
    id = await contact(a);
  await success(a, 'POST', `/due-book/customers/${id}/baki`, 201, { amountPoisha: 95000 });
  const input = { amountPoisha: 25000, reason: 'দোকান বন্ধ করে চলে গেছেন' };
  const own = await success(a, 'POST', `/due-book/customers/${id}/write-offs`, 201, input);
  expect(own.json().balance.balancePoisha).toBe(70000);
  await hidden(
    b,
    'POST',
    (value) => `/due-book/customers/${value}/write-offs`,
    id,
    () => input,
  );
  const rows = await f.admin.pool.query('select kind from due_entries where contact_id=$1', [id]);
  expect(rows.rows).toHaveLength(2);
});
// Reminders go out only from 9 am to 8 pm Dhaka time, so these two routes run at noon there.
async function atNoonInDhaka(work: () => Promise<void>) {
  const clock = vi
    .spyOn(app.get(Clock), 'now')
    .mockReturnValue(new Date(Date.now() - (Date.now() % 86_400_000) + 6 * 3_600_000));
  try {
    await work();
  } finally {
    clock.mockRestore();
  }
}
async function overdueCustomer(shop: Shop) {
  const id = await contact(shop);
  await success(shop, 'POST', `/due-book/customers/${id}/baki`, 201, {
    amountPoisha: 95000,
    occurredAt: new Date(Date.now() - 40 * 86_400_000).toISOString(),
  });
  return id;
}
smsFixture('POST /due-book/customers/:contactId/reminders', () =>
  atNoonInDhaka(async () => {
    const { a, b } = await pair(),
      id = await overdueCustomer(a);
    const own = await success(a, 'POST', `/due-book/customers/${id}/reminders`, 201);
    expect(own.json().messageId).toEqual(expect.any(String));
    const again = await f.request(a.owner, 'POST', `/due-book/customers/${id}/reminders`);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('DUE_REMINDER_TOO_SOON');
    await hidden(b, 'POST', (value) => `/due-book/customers/${value}/reminders`, id);
    expect(
      (await f.request(a.member, 'POST', `/due-book/customers/${id}/reminders`)).statusCode,
    ).toBe(403);
    const rows = await f.admin.pool.query('select store_id from due_messages where contact_id=$1', [
      id,
    ]);
    expect(rows.rows).toEqual([{ store_id: a.id }]);
  }),
);
smsFixture('POST /due-book/reminders/overdue', () =>
  atNoonInDhaka(async () => {
    const { a, b } = await pair(),
      aId = await overdueCustomer(a),
      bId = await overdueCustomer(b);
    const result = await success(a, 'POST', '/due-book/reminders/overdue', 201);
    expect(result.json()).toMatchObject({ queued: 1, skippedRecentlyReminded: 0 });
    const rows = await f.admin.pool.query(
      'select contact_id from due_messages where contact_id=any($1::uuid[])',
      [[aId, bId]],
    );
    expect(rows.rows).toEqual([{ contact_id: aId }]);
    expect((await f.request(a.member, 'POST', '/due-book/reminders/overdue')).statusCode).toBe(403);
  }),
);
async function customerImport(shop: Shop) {
  const result = await success(shop, 'POST', '/imports', 201, { sizeBytes: 120 });
  expect(result.json().uploadUrl).toContain(`/imports/${shop.id}/`);
  return result.json().importId as string;
}
const startImport = { mapping: { phone: 0 }, duplicateMode: 'update', consentEvidence: {} };
fixture('POST /imports', async () => {
  const { a, b } = await pair(),
    id = await customerImport(a),
    before = await f.row('imports', id);
  const own = await customerImport(b);
  expect((await f.row('imports', own)).store_id).toBe(b.id);
  expect(await f.row('imports', id)).toEqual(before);
});
fixture('POST /imports/:importId/start', async () => {
  const { a, b } = await pair(),
    own = await customerImport(a),
    foreign = await customerImport(a);
  const started = await success(a, 'POST', `/imports/${own}/start`, 202, startImport);
  expect(started.json()).toMatchObject({ id: own, status: 'importing' });
  const before = await f.row('imports', foreign);
  await hidden(
    b,
    'POST',
    (id) => `/imports/${id}/start`,
    foreign,
    () => startImport,
  );
  expect(await f.row('imports', foreign)).toEqual(before);
});
fixture('POST /imports/:importId/undo', async () => {
  const { a, b } = await pair(),
    id = await customerImport(a);
  await f.admin.pool.query("update imports set status='done', finished_at=now() where id=$1", [id]);
  const before = await f.row('imports', id);
  await hidden(b, 'POST', (value) => `/imports/${value}/undo`, id);
  expect(await f.row('imports', id)).toEqual(before);
  const undone = await success(a, 'POST', `/imports/${id}/undo`, 202);
  expect(undone.json()).toMatchObject({ id, status: 'undone' });
});
fixture('GET /imports/:importId', async () => {
  const { a, b } = await pair(),
    id = await customerImport(a);
  expect((await success(a, 'GET', `/imports/${id}`, 200)).json()).toMatchObject({
    id,
    status: 'uploaded',
  });
  await hidden(b, 'GET', (value) => `/imports/${value}`, id);
});
const posMapping = { mapping: { reference: 0, soldAt: 1, total: 2, phone: 3 } };

async function posImport(shop: Shop) {
  const body = new TextEncoder().encode('Ref,Date,Total,Phone\nR-1,2026-11-01,225.50,01712345678');
  const issued = (
    await success(shop, 'POST', '/pos-imports', 201, { sizeBytes: body.byteLength })
  ).json();
  expect(
    (
      await fetch(issued.uploadUrl, {
        method: 'PUT',
        body,
        headers: { 'Content-Type': 'text/csv' },
      })
    ).status,
  ).toBe(200);
  return issued.importId as string;
}

fixture('POST /pos-imports', async () => {
  const { a, b } = await pair();
  const id = await posImport(a);
  expect(await f.row('imports', id)).toMatchObject({ store_id: a.id, kind: 'pos_csv' });
  expect((await f.request(b.member, 'POST', '/pos-imports', { sizeBytes: 120 })).statusCode).toBe(
    403,
  );
});

fixture('POST /pos-imports/:importId/preview', async () => {
  const { a, b } = await pair();
  const id = await posImport(a);
  const url = (value: string) => `/pos-imports/${value}/preview`;
  expect((await success(a, 'POST', url(id), 200, posMapping)).json()).toMatchObject({
    counts: { new: 1 },
  });
  await hidden(b, 'POST', url, id, () => posMapping);
  await hidden(a, 'POST', url, await customerImport(a), () => posMapping);
});

fixture('POST /pos-imports/:importId/start', async () => {
  const { a, b } = await pair();
  const id = await posImport(a);
  const url = (value: string) => `/pos-imports/${value}/start`;
  await hidden(b, 'POST', url, id, () => posMapping);
  expect((await success(a, 'POST', url(id), 202, posMapping)).json()).toMatchObject({
    id,
    status: 'importing',
  });
});

fixture('GET /pos-imports/:importId', async () => {
  const { a, b } = await pair();
  const id = await posImport(a);
  const url = (value: string) => `/pos-imports/${value}`;
  expect((await success(a, 'GET', url(id), 200)).json()).toMatchObject({ id, status: 'uploaded' });
  await hidden(b, 'GET', url, id);
});

async function productImport(shop: Shop) {
  const result = await success(shop, 'POST', '/product-imports', 201, { sizeBytes: 120 });
  expect(result.json().uploadUrl).toContain(`/imports/${shop.id}/`);
  return result.json().importId as string;
}
const startProductImport = {
  mapping: { name: 0, price: 1 },
  duplicateMode: 'update',
};
fixture('POST /product-imports', async () => {
  const { a, b } = await pair(),
    id = await productImport(a),
    before = await f.row('imports', id);
  const own = await productImport(b);
  expect((await f.row('imports', own)).store_id).toBe(b.id);
  expect(await f.row('imports', id)).toEqual(before);
});
fixture('POST /product-imports/:importId/start', async () => {
  const { a, b } = await pair(),
    own = await productImport(a),
    foreign = await productImport(a),
    customers = await customerImport(a);
  const started = await success(
    a,
    'POST',
    `/product-imports/${own}/start`,
    202,
    startProductImport,
  );
  expect(started.json()).toMatchObject({ id: own, status: 'importing' });
  const before = await f.row('imports', foreign);
  // Another store's import and this store's customer import are both out of reach.
  for (const id of [foreign, customers])
    await hidden(
      id === foreign ? b : a,
      'POST',
      (value) => `/product-imports/${value}/start`,
      id,
      () => startProductImport,
    );
  expect(await f.row('imports', foreign)).toEqual(before);
});
fixture('POST /product-imports/:importId/dry-run', async () => {
  const { a, b } = await pair(),
    foreign = await productImport(a),
    customers = await customerImport(a);
  // Another store's import and this store's customer import are both out of reach.
  for (const id of [foreign, customers])
    await hidden(
      id === foreign ? b : a,
      'POST',
      (value) => `/product-imports/${value}/dry-run`,
      id,
      () => startProductImport,
    );
});
fixture('GET /product-imports/:importId', async () => {
  const { a, b } = await pair(),
    id = await productImport(a);
  expect((await success(a, 'GET', `/product-imports/${id}`, 200)).json()).toMatchObject({
    id,
    status: 'uploaded',
  });
  await hidden(b, 'GET', (value) => `/product-imports/${value}`, id);
  await hidden(a, 'GET', (value) => `/product-imports/${value}`, await customerImport(a));
});
const dhaka = {
  match: 'all',
  conditions: [{ field: 'district', operator: 'is_any_of', values: ['ঢাকা'] }],
};
async function segment(shop: Shop) {
  const input = { name: `ঢাকা ${randomUUID()}`, rules: dhaka };
  return (await success(shop, 'POST', '/segments', 201, input)).json().id as string;
}
async function dhakaContact(shop: Shop) {
  const id = await contact(shop);
  await f.admin.pool.query("update contacts set district='ঢাকা' where id=$1", [id]);
}
fixture('GET /segments', async () => {
  const { a, b } = await pair(),
    aId = await segment(a),
    bId = await segment(b);
  const ids = (await success(b, 'GET', '/segments', 200))
    .json()
    .items.map((item: { id: string }) => item.id);
  expect(ids).toEqual([bId]);
  expect((await success(a, 'GET', '/segments', 200)).json().items[0].id).toBe(aId);
});
fixture('POST /segments', async () => {
  const { a, b } = await pair(),
    id = await segment(a),
    before = await f.row('segments', id);
  const own = await segment(b);
  expect((await f.row('segments', own)).store_id).toBe(b.id);
  expect(await f.row('segments', id)).toEqual(before);
});
async function handPickedSegment(shop: Shop, contactIds: string[]) {
  const input = { name: `বাছাই ${randomUUID()}`, contactIds };
  return (await success(shop, 'POST', '/segments/hand-picked', 201, input)).json().id as string;
}
fixture('POST /segments/hand-picked', async () => {
  const { a, b } = await pair(),
    own = await contact(a),
    foreign = await contact(b);
  const id = await handPickedSegment(a, [own, foreign]);
  const members = await success(a, 'POST', '/segments/preview', 200, {
    rules: (await f.row('segments', id)).rules,
  });
  expect(members.json().count).toBe(1);
  expect((await f.row('segments', id)).store_id).toBe(a.id);
  const oneOff = await success(a, 'POST', '/segments/hand-picked', 201, { contactIds: [own] });
  const listed = async (shop: Shop, query = '') =>
    (await success(shop, 'GET', `/segments${query}`, 200))
      .json()
      .items.map((item: { id: string }) => item.id);
  expect(await listed(a)).not.toContain(oneOff.json().id);
  expect(await listed(a, `?include=${oneOff.json().id}`)).toContain(oneOff.json().id);
  expect(await listed(b, `?include=${oneOff.json().id}`)).not.toContain(oneOff.json().id);
});
fixture('POST /segments/:segmentId/customers', async () => {
  const { a, b } = await pair(),
    ownContact = await contact(a),
    other = await contact(a),
    id = await handPickedSegment(a, [ownContact]),
    before = await f.row('segments', id);
  await hidden(
    b,
    'POST',
    (value) => `/segments/${value}/customers`,
    id,
    () => ({
      contactIds: [other],
    }),
  );
  expect(await f.row('segments', id)).toEqual(before);
  const added = await success(a, 'POST', `/segments/${id}/customers`, 200, {
    contactIds: [other, await contact(b)],
  });
  expect(added.json().changedIds).toEqual([other]);
});
fixture('POST /segments/:segmentId/customers/remove', async () => {
  const { a, b } = await pair(),
    first = await contact(a),
    second = await contact(a),
    id = await handPickedSegment(a, [first, second]),
    before = await f.row('segments', id);
  await hidden(
    b,
    'POST',
    (value) => `/segments/${value}/customers/remove`,
    id,
    () => ({
      contactIds: [second],
    }),
  );
  expect(await f.row('segments', id)).toEqual(before);
  const removed = await success(a, 'POST', `/segments/${id}/customers/remove`, 200, {
    contactIds: [second],
  });
  expect(removed.json().changedIds).toEqual([second]);
});
fixture('GET /customer-insights', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b]) {
    const own = (await success(shop, 'GET', '/customer-insights?source=all', 200)).json();
    expect(own).toMatchObject({ ordersInPeriod: 0, ready: false, insights: [] });
  }
  await success(a, 'GET', '/customer-insights?source=bogus', 400);
});
fixture('POST /customer-insights/:insightId/campaign-audience', async () => {
  const { a, b } = await pair();
  const buyer = await contact(a);
  const unrelated = await contact(a);
  const insightId = randomUUID();
  await f.admin.pool.query(
    `insert into orders (id,store_id,number,buyer_contact_id,source,created_by_type,recipient_name,
       recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,cod_amount_poisha)
     select gen_random_uuid(),$1,number,$2,'manual','user','রিনা',$3,'ধানমন্ডি','Dhaka',9000,9000
     from generate_series(1,100) number`,
    [a.id, buyer, a.owner.phone],
  );
  await f.admin.pool.query(
    `insert into orders (id,store_id,number,buyer_contact_id,source,created_by_type,recipient_name,
       recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,cod_amount_poisha)
     values(gen_random_uuid(),$1,101,$2,'manual','user','করিম',$3,'চট্টগ্রাম','Chattogram',9000,9000)`,
    [a.id, unrelated, a.owner.phone],
  );
  await f.admin.pool.query(
    `insert into customer_insights(id,store_id,kind,source,period_start,period_end,figures,built_at)
      values($1,$2,'places','store',current_date-89,current_date,$3,now())`,
    [
      insightId,
      a.id,
      {
        kind: 'places',
        districts: [{ district: 'Dhaka', orders: 100, customers: 1, percentRepeat: 100 }],
      },
    ],
  );
  const url = (id: string) => `/customer-insights/${id}/campaign-audience`;
  expect((await f.request(a.member, 'POST', url(insightId))).statusCode).toBe(403);
  await hidden(b, 'POST', url, insightId);
  const { segmentId } = (await success(a, 'POST', url(insightId), 201)).json();
  expect(await f.row('segments', segmentId)).toMatchObject({
    store_id: a.id,
    one_off: true,
    rules: {
      match: 'all',
      conditions: [{ field: 'contact', operator: 'is_any_of', values: [buyer] }],
    },
  });
  await success(a, 'POST', `/customer-insights/${insightId}/hide`, 204);
  await hidden(a, 'POST', url, insightId);
});

fixture('POST /customer-insights/:insightId/hide', async () => {
  const { a, b } = await pair();
  const insightId = randomUUID();
  await f.admin.pool.query(
    `insert into customer_insights(id,store_id,kind,source,period_start,period_end,figures,built_at)
     values($1,$2,'loyalty_steps','all','2026-09-01','2026-11-29','{}',now())`,
    [insightId, a.id],
  );
  await hidden(b, 'POST', (value) => `/customer-insights/${value}/hide`, insightId);
  await success(a, 'POST', `/customer-insights/${insightId}/hide`, 204);
  const rows = await f.admin.pool.query(
    'select hidden_at is not null as hidden from customer_insights where id=$1',
    [insightId],
  );
  expect(rows.rows).toEqual([{ hidden: true }]);
});
fixture('POST /segments/suggest-rules', async () => {
  const { a, b } = await pair();
  const driver = app.get<{ respond(request: { model: string }): Promise<object> }>(LLM_DRIVER);
  const respond = vi.spyOn(driver, 'respond').mockResolvedValue({
    kind: 'output',
    output: {
      match: 'all',
      conditions: [
        { field: 'district', operator: 'is_any_of', values: ['ঢাকা'] },
        { field: 'total_spent', operator: 'at_least', amountTaka: 5000 },
      ],
      unusedParts: [],
    },
    model: 'fake',
    responseId: randomUUID(),
    usage: { inputTokens: 5, cachedInputTokens: 0, outputTokens: 5 },
  });
  const sentence = 'ঢাকার যারা ৫০০০ টাকার বেশি কিনেছে';
  for (const shop of [a, b])
    expect(
      (await success(shop, 'POST', '/segments/suggest-rules', 200, { sentence })).json().rules,
    ).toEqual({
      match: 'all',
      conditions: [
        { field: 'district', operator: 'is_any_of', values: ['Dhaka'] },
        { field: 'total_spent', operator: 'at_least', amountPoisha: 500_000 },
      ],
    });
  respond.mockRestore();
  await success(a, 'POST', '/segments/suggest-rules', 400, { sentence, storeId: b.id });
});
fixture('POST /segments/preview', async () => {
  const { a, b } = await pair();
  await dhakaContact(a);
  await dhakaContact(a);
  await dhakaContact(b);
  const count = async (shop: Shop) =>
    (await success(shop, 'POST', '/segments/preview', 200, { rules: dhaka })).json().count;
  expect(await count(a)).toBe(2);
  expect(await count(b)).toBe(1);
});
fixture('GET /segments/counts', async () => {
  const { a, b } = await pair();
  await segment(a);
  await segment(a);
  await segment(b);
  expect((await success(a, 'GET', '/segments/counts', 200)).json()).toEqual({
    all: 2,
    active: 2,
    archived: 0,
  });
  expect((await success(b, 'GET', '/segments/counts', 200)).json()).toEqual({
    all: 1,
    active: 1,
    archived: 0,
  });
});
for (const action of ['archive', 'unarchive'] as const)
  fixture(`POST /segments/:segmentId/${action}`, async () => {
    const { a, b } = await pair(),
      own = await segment(b),
      foreign = await segment(a);
    if (action === 'unarchive') await success(b, 'POST', `/segments/${own}/archive`, 200);
    await success(b, 'POST', `/segments/${own}/${action}`, 200);
    expect((await f.row('segments', own)).archived_at === null).toBe(action === 'unarchive');
    const before = await f.row('segments', foreign);
    await hidden(
      b,
      'POST',
      (id) => `/segments/${id}/${action}`,
      foreign,
      () => ({}),
    );
    expect(await f.row('segments', foreign)).toEqual(before);
  });
for (const method of ['PATCH', 'DELETE'] as const)
  fixture(`${method} /segments/:segmentId`, async () => {
    const { a, b } = await pair(),
      own = await segment(b),
      foreign = await segment(a);
    const payload = method === 'PATCH' ? { name: 'নতুন নাম' } : undefined;
    await success(b, method, `/segments/${own}`, method === 'DELETE' ? 204 : 200, payload);
    const changed = await f.row('segments', own);
    if (method === 'DELETE') expect(changed).toBeUndefined();
    else expect(changed).toMatchObject({ name: 'নতুন নাম' });
    const before = await f.row('segments', foreign);
    await hidden(
      b,
      method,
      (id) => `/segments/${id}`,
      foreign,
      () => payload ?? {},
    );
    expect(await f.row('segments', foreign)).toEqual(before);
  });
const welcome = {
  trigger: { key: 'consent_given', filters: [] },
  reEntry: { rule: 'once' },
  workflowFilters: [],
  goal: { kind: 'placed_order' },
  exitConditions: [],
  firstStepKey: 'welcome',
  steps: {
    welcome: {
      kind: 'send',
      category: 'marketing',
      channels: ['sms'],
      message: { text: 'আমাদের সাথে থাকার জন্য ধন্যবাদ!', buttons: [] },
      ifNotReachable: 'skip',
      reviewBeforeSending: false,
      next: 'end',
    },
    end: { kind: 'exit' },
  },
};
async function automation(shop: Shop) {
  const input = { name: `স্বাগতম ${randomUUID()}`, graph: welcome };
  return (await success(shop, 'POST', '/automations', 201, input)).json().id as string;
}
function publishAutomation(shop: Shop, id: string) {
  return withSmsAvailable(() => success(shop, 'POST', `/automations/${id}/publish`, 200));
}
async function publishedAutomation(shop: Shop) {
  const id = await automation(shop);
  const versionId = (await publishAutomation(shop, id)).json().publishedVersionId as string;
  return { id, versionId };
}
fixture('GET /automations', async () => {
  const { a, b } = await pair(),
    aId = await automation(a),
    bId = await automation(b);
  const ids = (await success(b, 'GET', '/automations', 200))
    .json()
    .items.map((item: { id: string }) => item.id);
  expect(ids).toEqual([bId]);
  expect((await success(a, 'GET', '/automations', 200)).json().items[0]).toMatchObject({
    id: aId,
    enteredLast30Days: 0,
    attributedRevenuePoisha: '0',
    trigger: 'consent_given',
    channels: ['sms'],
  });
});
fixture('POST /automations', async () => {
  const { a, b } = await pair(),
    id = await automation(a),
    before = await f.row('automations', id);
  const response = await success(b, 'POST', '/automations', 201, {
    name: 'Birthday template',
    templateKey: 'birthday',
  });
  expect(response.json()).toMatchObject({
    templateKey: 'birthday',
    graph: { trigger: { key: 'birthday' }, firstStepKey: 'morning' },
  });
  expect((await f.row('automations', response.json().id)).store_id).toBe(b.id);
  expect(await f.row('automations', id)).toEqual(before);
});
fixture('GET /automations/:automationId', async () => {
  const { a, b } = await pair(),
    { id, versionId } = await publishedAutomation(a);
  const contactId = randomUUID();
  await f.admin.pool.query(
    "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা','manual','customer')",
    [contactId, a.id],
  );
  await f.admin.pool.query(
    `insert into automation_runs(id,store_id,automation_id,version_id,contact_id,trigger_key,current_step_key,status,wake_at)
     values($5,$1,$2,$3,$4,'waiting','welcome','waiting',now()+interval '1 day'),
           ($6,$1,$2,$3,$4,'finished','end','done',null)`,
    [a.id, id, versionId, contactId, randomUUID(), randomUUID()],
  );
  const own = (await success(a, 'GET', `/automations/${id}`, 200)).json();
  expect(own.versions.map((version: { id: string }) => version.id)).toEqual([versionId]);
  expect(own.activeRuns).toBe(1);
  await hidden(b, 'GET', (value) => `/automations/${value}`, id);
});
fixture('GET /automations/:automationId/step-stats', async () => {
  const { a, b } = await pair();
  const url = (id: string) => `/automations/${id}/step-stats`;
  const seed = async (shop: Shop, outcomes: ('sent' | 'lower_priority')[]) => {
    const { id, versionId } = await publishedAutomation(shop);
    const contactId = randomUUID();
    await f.admin.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা','manual','customer')",
      [contactId, shop.id],
    );
    for (const outcome of outcomes) {
      const runId = randomUUID();
      await f.admin.pool.query(
        `insert into automation_runs(id,store_id,automation_id,version_id,contact_id,trigger_key,current_step_key,status)
         values($1,$2,$3,$4,$5,$6,'end','done')`,
        [runId, shop.id, id, versionId, contactId, outcome],
      );
      await f.admin.pool.query(
        `insert into automation_run_steps(id,store_id,run_id,contact_id,step_key,kind,outcome,sent_at,tapped_at)
         values(gen_random_uuid(),$1,$2,$3,'welcome','send',$4,
           case when $4 = 'sent' then now() end, case when $4 = 'sent' then now() end)`,
        [shop.id, runId, contactId, outcome],
      );
    }
    return id;
  };
  const aId = await seed(a, ['sent', 'lower_priority']);
  const bId = await seed(b, ['sent']);
  const sent = {
    sent: 1,
    delivered: 0,
    read: 0,
    tapped: 1,
    orders: 0,
    revenuePoisha: 0,
  };
  expect((await success(a, 'GET', url(aId), 200)).json()).toEqual({
    steps: { welcome: { ...sent, reached: 2, skipped: 1 } },
    splits: {},
  });
  expect((await success(b, 'GET', url(bId), 200)).json()).toEqual({
    steps: { welcome: { ...sent, reached: 1, skipped: 0 } },
    splits: {},
  });
  await hidden(b, 'GET', url, aId);
  await hidden(a, 'GET', url, bId);
});
async function heldRun(shop: Shop) {
  const { id, versionId } = await publishedAutomation(shop);
  const contactId = randomUUID();
  const runId = randomUUID();
  await f.admin.pool.query(
    "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা','manual','customer')",
    [contactId, shop.id],
  );
  await f.admin.pool.query(
    `insert into automation_runs(id,store_id,automation_id,version_id,contact_id,trigger_key,current_step_key,status,held_for_review_at)
     values($1,$2,$3,$4,$5,'consent-1','welcome','waiting',now())`,
    [runId, shop.id, id, versionId, contactId],
  );
  return { id, runId };
}
fixture('GET /automations/:automationId/review', async () => {
  const { a, b } = await pair();
  const own = await heldRun(b);
  await heldRun(a);
  const listed = (await success(b, 'GET', `/automations/${own.id}/review`, 200)).json();
  expect(listed.total).toBe(1);
  expect(listed.items.map((item: { runId: string }) => item.runId)).toEqual([own.runId]);
  await hidden(b, 'GET', (value) => `/automations/${value}/review`, (await heldRun(a)).id);
});
fixture('POST /automations/:automationId/review/send', async () => {
  const { a, b } = await pair();
  const own = await heldRun(b),
    foreign = await heldRun(a);
  const sent = await success(b, 'POST', `/automations/${own.id}/review/send`, 200, {});
  expect(sent.json()).toEqual({ count: 1 });
  expect(await f.row('automation_runs', own.runId)).toMatchObject({
    held_for_review_at: null,
    review_approved_step_key: 'welcome',
  });
  const before = await f.row('automation_runs', foreign.runId);
  await hidden(
    b,
    'POST',
    (id) => `/automations/${id}/review/send`,
    foreign.id,
    () => ({}),
  );
  expect(await f.row('automation_runs', foreign.runId)).toEqual(before);
});
fixture('POST /automations/:automationId/review/cancel', async () => {
  const { a, b } = await pair();
  const own = await heldRun(b),
    foreign = await heldRun(a);
  const cancelled = await success(b, 'POST', `/automations/${own.id}/review/cancel`, 200, {});
  expect(cancelled.json()).toEqual({ count: 1 });
  expect(await f.row('automation_runs', own.runId)).toMatchObject({
    status: 'exited',
    exit_reason: 'review_cancelled',
  });
  const before = await f.row('automation_runs', foreign.runId);
  await hidden(
    b,
    'POST',
    (id) => `/automations/${id}/review/cancel`,
    foreign.id,
    () => ({}),
  );
  expect(await f.row('automation_runs', foreign.runId)).toEqual(before);
});
fixture('GET /automations/:automationId/trigger-preview', async () => {
  const { a, b } = await pair();
  const addGrants = async (shop: Shop) => {
    const contactId = randomUUID();
    const eventIds = Array.from({ length: 12 }, () => randomUUID());
    const now = Date.now();
    for (const [index, id] of eventIds.entries()) {
      await f.admin.pool.query(
        `insert into outbox_events(id,store_id,type,payload,occurred_at)
         values($1,$2,'consent.changed',$3,$4)`,
        [
          id,
          shop.id,
          { contactId, channel: 'sms', status: 'granted', source: 'manual' },
          new Date(now - index * 1000),
        ],
      );
    }
    await f.admin.pool.query(
      `insert into outbox_events(id,store_id,type,payload,occurred_at)
       values($1,$2,'consent.changed',$3,$4)`,
      [
        randomUUID(),
        shop.id,
        { contactId, channel: 'sms', status: 'granted', source: 'import' },
        new Date(now),
      ],
    );
    return eventIds.slice(0, 10);
  };
  const [aId, bId, aEvents, bEvents] = await Promise.all([
    automation(a),
    automation(b),
    addGrants(a),
    addGrants(b),
  ]);
  const path = (id: string) => `/automations/${id}/trigger-preview`;
  for (const [shop, id, ids] of [
    [a, aId, aEvents],
    [b, bId, bEvents],
  ] as const) {
    const response = await success(shop, 'GET', path(id), 200);
    expect(response.json().items.map((item: { id: string }) => item.id)).toEqual(ids);
    expect(response.json().lastSevenDays).toEqual({ people: 1, atLeast: false });
  }
  await hidden(b, 'GET', path, aId);
});
// Each action runs on a workflow in the status it starts from.
for (const [method, action, status, start, expected] of [
  ['PATCH', '', 200, 'draft', { name: 'নতুন নাম' }],
  ['POST', '/publish', 200, 'draft', { status: 'active' }],
  ['POST', '/pause', 200, 'active', { status: 'paused' }],
  ['POST', '/enable', 200, 'paused', { status: 'active' }],
  ['POST', '/archive', 204, 'active', { status: 'archived' }],
] as const)
  fixture(`${method} /automations/:automationId${action}`, async () => {
    const { a, b } = await pair();
    const prepare = async (shop: Shop) => {
      const id = start === 'draft' ? await automation(shop) : (await publishedAutomation(shop)).id;
      if (start === 'paused') await success(shop, 'POST', `/automations/${id}/pause`, 200);
      return id;
    };
    const own = await prepare(b),
      foreign = await prepare(a);
    const payload = method === 'PATCH' ? { name: 'নতুন নাম' } : undefined;
    if (action === '/publish') await publishAutomation(b, own);
    else await success(b, method, `/automations/${own}${action}`, status, payload);
    expect(await f.row('automations', own)).toMatchObject(expected);
    const before = await f.row('automations', foreign);
    await hidden(
      b,
      method,
      (id) => `/automations/${id}${action}`,
      foreign,
      () => payload ?? {},
    );
    expect(await f.row('automations', foreign)).toEqual(before);
  });
fixture('POST /automations/:automationId/versions/:versionId/stop', async () => {
  const { a, b } = await pair();
  const stopOld = async (shop: Shop) => {
    const { id, versionId } = await publishedAutomation(shop);
    await publishAutomation(shop, id);
    return { id, versionId };
  };
  const own = await stopOld(b),
    foreign = await stopOld(a);
  await success(b, 'POST', `/automations/${own.id}/versions/${own.versionId}/stop`, 204);
  expect(await f.row('automation_versions', own.versionId)).toMatchObject({ is_stopped: true });
  await hidden(
    b,
    'POST',
    (id) => `/automations/${id}/versions/${foreign.versionId}/stop`,
    foreign.id,
  );
  await hidden(b, 'POST', (id) => `/automations/${own.id}/versions/${id}/stop`, foreign.versionId);
  expect(await f.row('automation_versions', foreign.versionId)).toMatchObject({
    is_stopped: false,
  });
});
const smsCampaignInput = { name: 'ঈদের অফার', channel: 'sms', content: { text: 'ঈদে ২০% ছাড়' } };
async function campaign(
  shop: Shop,
  input: typeof smsCampaignInput & { includeSegmentIds?: string[] } = smsCampaignInput,
) {
  const response = await withSmsAvailable(() => success(shop, 'POST', '/campaigns', 201, input));
  return response.json().id as string;
}
fixture('GET /campaigns', async () => {
  const { a, b } = await pair(),
    aId = await campaign(a),
    bId = await campaign(b);
  const ids = (await success(b, 'GET', '/campaigns', 200))
    .json()
    .items.map((item: { id: string }) => item.id);
  expect(ids).toEqual([bId]);
  expect((await success(a, 'GET', '/campaigns', 200)).json().items[0].id).toBe(aId);
});
fixture('GET /campaigns/status-counts', async () => {
  const { a, b } = await pair();
  await campaign(a);
  await campaign(a);
  await campaign(b);
  expect((await success(a, 'GET', '/campaigns/status-counts', 200)).json()).toMatchObject({
    all: 2,
    draft: 2,
  });
  expect((await success(b, 'GET', '/campaigns/status-counts', 200)).json()).toMatchObject({
    all: 1,
    draft: 1,
  });
});
fixture('POST /campaigns', async () => {
  const { a, b } = await pair(),
    id = await campaign(a),
    before = await f.row('campaigns', id);
  const own = await campaign(b);
  expect((await f.row('campaigns', own)).store_id).toBe(b.id);
  expect(await f.row('campaigns', id)).toEqual(before);
});
fixture('GET /campaigns/:campaignId', async () => {
  const { a, b } = await pair(),
    id = await campaign(a);
  const own = (await success(a, 'GET', `/campaigns/${id}`, 200)).json();
  expect(own.id).toBe(id);
  expect(own).toMatchObject({
    startedAt: null,
    finishedAt: null,
    counts: { recipients: 0, sent: 0, tapped: 0, countedAt: null },
  });
  await hidden(b, 'GET', (value) => `/campaigns/${value}`, id);
});
for (const method of ['PATCH', 'DELETE'] as const)
  fixture(`${method} /campaigns/:campaignId`, async () => {
    const { a, b } = await pair(),
      own = await campaign(b),
      foreign = await campaign(a);
    const payload = method === 'PATCH' ? { name: 'শীতের অফার' } : undefined;
    await success(b, method, `/campaigns/${own}`, method === 'DELETE' ? 204 : 200, payload);
    const changed = await f.row('campaigns', own);
    if (method === 'DELETE') expect(changed).toBeUndefined();
    else expect(changed).toMatchObject({ name: 'শীতের অফার' });
    const before = await f.row('campaigns', foreign);
    await hidden(
      b,
      method,
      (id) => `/campaigns/${id}`,
      foreign,
      () => payload ?? {},
    );
    expect(await f.row('campaigns', foreign)).toEqual(before);
  });
// A draft to one consented Dhaka customer, with the credits to send it.
// Approval answers at once and a job freezes the audience; this runs the job to its end.
function approveCampaign(shop: Shop, id: string) {
  return withSmsAvailable(async () => {
    const response = await success(shop, 'POST', `/campaigns/${id}/approve`, 200);
    const { rows } = await f.admin.pool.query('select approved_at from campaigns where id=$1', [
      id,
    ]);
    const key = { id, approvedAt: rows[0].approved_at as Date };
    while (await app.get(CampaignApprovalService).build(shop.id, key));
    return response;
  });
}

async function approvableCampaign(shop: Shop) {
  const contactId = await contact(shop);
  await f.admin.pool.query("update contacts set district='ঢাকা' where id=$1", [contactId]);
  const answer = { channel: 'sms', status: 'granted', note: 'দোকানে এসে রাজি হয়েছেন' };
  await success(shop, 'POST', `/contacts/${contactId}/consents`, 201, answer);
  await smsCredits(shop, 5);
  return campaign(shop, { ...smsCampaignInput, includeSegmentIds: [await segment(shop)] });
}
fixture('GET /campaigns/recommended-time', async () => {
  const { a, b } = await pair();
  const campaign = randomUUID();
  await f.admin.pool.query(
    "insert into campaigns(id,store_id,name,channel,content,started_at) values($1,$2,'অফার','sms','{}',now())",
    [campaign, a.id],
  );
  // Thirty delivered messages are the least history that gives a suggestion.
  await f.admin.pool.query(
    "insert into contacts(id,store_id,name,source,kind) select gen_random_uuid(),$1,'গ্রাহক','manual','customer' from generate_series(1,30)",
    [a.id],
  );
  await f.admin.pool.query(
    `insert into campaign_recipients(id,store_id,campaign_id,contact_id,status,delivered_at)
     select gen_random_uuid(),$1,$2,id,'sent',now() from contacts where store_id=$1`,
    [a.id, campaign],
  );
  const own = (await success(a, 'GET', '/campaigns/recommended-time?channel=sms', 200)).json();
  expect(own).toMatchObject({ basis: 'delivered' });
  expect(typeof own.scheduledFor).toBe('string');
  expect((await success(b, 'GET', '/campaigns/recommended-time?channel=sms', 200)).json()).toEqual({
    scheduledFor: null,
    basis: null,
  });
});
fixture('GET /campaigns/channel-reach', async () => {
  const { a, b } = await pair();
  const answer = { channel: 'sms', status: 'granted', note: 'দোকানে এসে রাজি হয়েছেন' };
  for (const [shop, people] of [
    [a, 2],
    [b, 1],
  ] as const)
    for (let index = 0; index < people; index++)
      await success(shop, 'POST', `/contacts/${await contact(shop)}/consents`, 201, answer);
  for (const [shop, expected] of [
    [a, 2],
    [b, 1],
  ] as const)
    expect((await success(shop, 'GET', '/campaigns/channel-reach', 200)).json()).toEqual({
      whatsapp: 0,
      sms: expected,
      messenger: 0,
      instagram: 0,
    });
});
fixture('GET /campaigns/whatsapp-templates', async () => {
  const { b } = await pair();
  expect((await success(b, 'GET', '/campaigns/whatsapp-templates', 200)).json()).toEqual({
    items: [],
  });
});
fixture('GET /campaigns/:campaignId/estimate', async () => {
  const { a, b } = await pair(),
    id = await approvableCampaign(a);
  const estimate = await withSmsAvailable(() =>
    success(a, 'GET', `/campaigns/${id}/estimate`, 200),
  );
  expect(estimate.json()).toMatchObject({ audienceCount: 1, recipientsCount: 1, smsCredits: 1 });
  await hidden(b, 'GET', (value) => `/campaigns/${value}/estimate`, id);
});
fixture('POST /campaigns/:campaignId/test-send', async () => {
  const { a, b } = await pair(),
    id = await approvableCampaign(a);
  await withSmsAvailable(() => success(a, 'POST', `/campaigns/${id}/test-send`, 204));
  expect(f.sms.at(-1)).toMatchObject({ to: a.owner.phone });
  expect(f.sms.at(-1)?.text).toMatch(/^Test: ঈদে ২০% ছাড়/);
  const sent = f.sms.length;
  await hidden(b, 'POST', (value) => `/campaigns/${value}/test-send`, id);
  expect(f.sms).toHaveLength(sent);
  // A test is not a campaign message: no recipient row and no credits charged.
  const { rows } = await f.admin.pool.query(
    'select count(*)::int as recipients from campaign_recipients where campaign_id=$1',
    [id],
  );
  expect(rows[0].recipients).toBe(0);
  const messenger = await sentCampaign(b, 1, 'messenger');
  await f.admin.pool.query("update campaigns set status='draft' where id=$1", [messenger]);
  const refused = await success(b, 'POST', `/campaigns/${messenger}/test-send`, 409);
  expect(refused.json().error.code).toBe('CAMPAIGN_TEST_SMS_ONLY');
});
fixture('POST /campaigns/:campaignId/duplicate', async () => {
  const { a, b } = await pair(),
    id = await approvableCampaign(a);
  const copy = (
    await withSmsAvailable(() => success(a, 'POST', `/campaigns/${id}/duplicate`, 201))
  ).json();
  expect(copy).toMatchObject({ status: 'draft', name: 'Copy of ঈদের অফার' });
  expect((await f.row('campaigns', copy.id)).store_id).toBe(a.id);
  await hidden(b, 'POST', (value) => `/campaigns/${value}/duplicate`, id);
});
// A sent Messenger campaign: SMS has no read receipts, so only Messenger can be resent.
async function sentCampaign(shop: Shop, finishedHoursAgo: number, channel: 'sms' | 'messenger') {
  const id = await approvableCampaign(shop);
  const page = randomUUID();
  await f.admin.pool.query(
    "insert into channel_connections(id,store_id,kind,external_account_id,display_name) values($1::uuid,$2,'facebook_page',$1::text,'Page')",
    [page, shop.id],
  );
  await f.admin.pool.query(
    `update campaigns set status='sent', approved_at=now(), channel=$3,
       channel_connection_id=case when $3 = 'messenger' then $4::uuid end,
       finished_at=now() - $2 * interval '1 hour'
     where id=$1`,
    [id, finishedHoursAgo, channel, page],
  );
  return id;
}
fixture('POST /campaigns/:campaignId/resend', async () => {
  const { a, b } = await pair(),
    id = await sentCampaign(a, 49, 'messenger');
  const draft = (await success(a, 'POST', `/campaigns/${id}/resend`, 201)).json();
  expect(draft).toMatchObject({
    status: 'draft',
    source: { campaignId: id, outcome: 'resend_unread' },
  });
  expect((await f.row('campaigns', draft.id)).store_id).toBe(a.id);
  await hidden(b, 'POST', (value) => `/campaigns/${value}/resend`, id);
  const sms = await sentCampaign(b, 49, 'sms');
  const refused = await success(b, 'POST', `/campaigns/${sms}/resend`, 409);
  expect(refused.json().error.code).toBe('CAMPAIGN_RESEND_NEEDS_READS');
});
fixture('POST /campaigns/:campaignId/follow-up', async () => {
  const { a, b } = await pair(),
    id = await sentCampaign(a, 1, 'sms');
  const draft = (
    await withSmsAvailable(() => success(a, 'POST', `/campaigns/${id}/follow-up`, 201))
  ).json();
  expect(draft).toMatchObject({ source: { campaignId: id, outcome: 'follow_up_unordered' } });
  expect((await f.row('campaigns', draft.id)).store_id).toBe(a.id);
  await hidden(b, 'POST', (value) => `/campaigns/${value}/follow-up`, id);
});
fixture('GET /campaigns/:campaignId/results', async () => {
  const { a, b } = await pair(),
    id = await approvableCampaign(a);
  const results = (await success(a, 'GET', `/campaigns/${id}/results`, 200)).json();
  expect(results).toMatchObject({ costPoisha: '0', returnPerTaka: null, failureReasons: [] });
  await hidden(b, 'GET', (value) => `/campaigns/${value}/results`, id);
});
fixture('GET /campaigns/:campaignId/customers', async () => {
  const { a, b } = await pair(),
    id = await approvableCampaign(a);
  const customers = await success(a, 'GET', `/campaigns/${id}/customers?outcome=failed`, 200);
  expect(customers.json()).toEqual({ items: [], nextCursor: null });
  await hidden(b, 'GET', (value) => `/campaigns/${value}/customers?outcome=failed`, id);
});
fixture('POST /campaigns/:campaignId/approve', async () => {
  const { a, b } = await pair(),
    own = await approvableCampaign(b),
    foreign = await approvableCampaign(a);
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  const marketer = await f.request(b.member, 'POST', `/campaigns/${own}/approve`);
  expect(marketer.statusCode).toBe(403);
  expect(marketer.json().error.code).toBe('CAMPAIGN_APPROVAL_DENIED');
  expect((await approveCampaign(b, own)).json().status).toBe('approving');
  expect((await f.row('campaigns', own)).status).toBe('sending');
  const before = await f.row('campaigns', foreign);
  await hidden(b, 'POST', (id) => `/campaigns/${id}/approve`, foreign);
  expect(await f.row('campaigns', foreign)).toEqual(before);
  const recipients = await f.admin.pool.query(
    'select store_id from campaign_recipients where campaign_id=any($1::uuid[])',
    [[own, foreign]],
  );
  expect(recipients.rows).toEqual([{ store_id: b.id }]);
});
// An approved campaign in the given state: scheduled for tomorrow, sending, or paused by hand.
async function campaignIn(shop: Shop, status: 'scheduled' | 'sending' | 'paused') {
  const id = await approvableCampaign(shop);
  if (status === 'scheduled')
    await success(shop, 'PATCH', `/campaigns/${id}`, 200, {
      scheduledFor: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    });
  await approveCampaign(shop, id);
  if (status === 'paused') await success(shop, 'POST', `/campaigns/${id}/pause`, 200);
  return id;
}
for (const [action, from, to] of [
  ['unschedule', 'scheduled', 'draft'],
  ['cancel', 'scheduled', 'cancelled'],
  ['pause', 'sending', 'paused'],
  ['resume', 'paused', 'sending'],
] as const)
  fixture(`POST /campaigns/:campaignId/${action}`, async () => {
    const { a, b } = await pair(),
      own = await campaignIn(b, from),
      foreign = await campaignIn(a, from);
    expect((await success(b, 'POST', `/campaigns/${own}/${action}`, 200)).json().status).toBe(to);
    const before = await f.row('campaigns', foreign);
    await hidden(b, 'POST', (id) => `/campaigns/${id}/${action}`, foreign);
    expect(await f.row('campaigns', foreign)).toEqual(before);
  });
for (const [path, table, create] of [
  ['roles', 'roles', role],
  ['members', 'memberships', async (shop: Shop) => shop.membership],
] as const) {
  fixture(`GET /${path}`, async () => {
    const { a, b } = await pair(),
      aId = await create(a),
      bId = await create(b);
    const own = (await success(a, 'GET', `/${path}`, 200)).json().items;
    expect(own.map((item: { id: string }) => item.id)).toContain(aId);
    const other = (await success(b, 'GET', `/${path}`, 200)).json().items;
    expect(other.map((item: { id: string }) => item.id)).toContain(bId);
    expect(other.map((item: { id: string }) => item.id)).not.toContain(aId);
    if (path === 'members')
      expect(other.map((item: { id: string }) => item.id)).not.toContain(a.ownerMembership);
  });
  for (const method of ['PATCH', 'DELETE'] as const)
    fixture(`${method} /${path}/:${path === 'roles' ? 'roleId' : 'membershipId'}`, async () => {
      const positive = await f.shop(),
        { a, b } = await pair();
      const positiveId = await create(positive),
        foreignId = await create(a);
      const change = path === 'roles' ? { name: 'নতুন নাম' } : { builtInRole: 'marketer' };
      const payload = method === 'PATCH' ? change : undefined;
      await success(
        positive,
        method,
        `/${path}/${positiveId}`,
        method === 'DELETE' ? 204 : 200,
        payload,
      );
      const changed = await f.row(table, positiveId);
      if (path === 'roles' && method === 'DELETE') expect(changed).toBeUndefined();
      else {
        const changedFields =
          path === 'roles' ? { name: 'নতুন নাম' } : { built_in_role: 'marketer' };
        expect(changed).toMatchObject(method === 'DELETE' ? { status: 'removed' } : changedFields);
      }
      const before = await f.row(table, foreignId);
      await hidden(
        b,
        method,
        (id) => `/${path}/${id}`,
        foreignId,
        () => payload ?? {},
      );
      expect(await f.row(table, foreignId)).toEqual(before);
    });
}
fixture('POST /roles', async () => {
  const { a, b } = await pair(),
    id = await role(a),
    before = await f.row('roles', id),
    own = await role(b);
  expect((await f.row('roles', own)).store_id).toBe(b.id);
  expect(await f.row('roles', id)).toEqual(before);
});
smsFixture('POST /members/invites', async () => {
  const { a, b } = await pair(),
    roleA = await role(a),
    before = await f.row('roles', roleA);
  const input = { phone: phone(), roleId: roleA };
  const invited = await success(a, 'POST', '/members/invites', 201, input);
  expect(invited.json()).toMatchObject({ roleId: roleA, status: 'invited' });
  await hidden(
    b,
    'POST',
    () => '/members/invites',
    roleA,
    (roleId) => ({ ...input, roleId }),
  );
  expect(await f.row('roles', roleA)).toEqual(before);
  expect((await success(b, 'GET', '/members', 200)).json().items).toHaveLength(2);
});
smsFixture('POST /members/invites/:membershipId/resend', async () => {
  const { a, b } = await pair();
  const id = randomUUID();
  await f.admin.pool.query(
    "insert into memberships(id,store_id,built_in_role,status,invite_phone,invite_token_hash,invite_expires_at) values($1,$2,'support_agent','invited',$3,$4,now()+interval '1 day')",
    [id, a.id, phone(), randomBytes(32)],
  );
  const beforeResend = await f.row('memberships', id);
  await success(a, 'POST', `/members/invites/${id}/resend`, 200, {});
  const before = await f.row('memberships', id);
  expect(before.invite_token_hash).not.toEqual(beforeResend.invite_token_hash);
  await hidden(
    b,
    'POST',
    (value) => `/members/invites/${value}/resend`,
    id,
    () => ({}),
  );
  expect(await f.row('memberships', id)).toEqual(before);
});
fixture('GET /store', async () => {
  const { a, b } = await pair();
  expect((await success(a, 'GET', '/store', 200)).json().id).toBe(a.id);
  expect((await success(b, 'GET', '/store', 200)).json().id).toBe(b.id);
});
fixture('GET /store/closure', async () => {
  const { a, b } = await pair();
  await success(a, 'POST', '/store/closure', 201, { storeName: `দোকান ${a.id}` });
  expect((await success(a, 'GET', '/store/closure', 200)).json().status).toBe('closing');
  expect((await success(b, 'GET', '/store/closure', 200)).json()).toEqual({
    status: 'active',
    deleteAfter: null,
  });
});
fixture('POST /store/closure', async () => {
  const { a, b } = await pair();
  // The other shop's name never closes this shop.
  const wrong = await f.request(a.owner, 'POST', '/store/closure', { storeName: `দোকান ${b.id}` });
  expect(wrong.statusCode, wrong.body).toBe(422);
  await success(a, 'POST', '/store/closure', 201, { storeName: `দোকান ${a.id}` });
  expect((await success(b, 'GET', '/store/closure', 200)).json().status).toBe('active');
});
fixture('GET /data-requests', async () => {
  const { a, b } = await pair();
  const created = await success(a, 'POST', '/data-requests', 201, { kind: 'store_export' });
  const own = (await success(a, 'GET', '/data-requests', 200)).json().requests;
  expect(own.map((request: { id: string }) => request.id)).toEqual([created.json().id]);
  expect((await success(b, 'GET', '/data-requests', 200)).json().requests).toEqual([]);
});
fixture('POST /data-requests', async () => {
  const { a, b } = await pair();
  // The other shop's customer cannot be named in a request.
  const stranger = await f.request(a.owner, 'POST', '/data-requests', {
    kind: 'contact_delete',
    contactId: randomUUID(),
  });
  expect(stranger.statusCode, stranger.body).toBe(404);
  await success(a, 'POST', '/data-requests', 201, { kind: 'store_delete' });
  await success(b, 'POST', '/data-requests', 201, { kind: 'store_delete' });
});
fixture('GET /store/product-card-buttons', async () => {
  const { a, b } = await pair();
  const changed = {
    order: { enabled: true, label: 'Buy this' },
    sizes: { enabled: false, label: 'See sizes' },
    human: { enabled: true, label: 'Talk to a person' },
  };
  await success(a, 'PATCH', '/store', 200, { productCardButtons: changed });
  expect((await success(a, 'GET', '/store/product-card-buttons', 200)).json()).toEqual(changed);
  expect((await success(b, 'GET', '/store/product-card-buttons', 200)).json().order.label).toBe(
    'Order now',
  );
  const role = (
    await success(b, 'POST', '/roles', 201, {
      name: 'Order desk',
      permissions: { ...permissions, areas: { orders: 'edit' } },
    })
  ).json();
  await success(b, 'PATCH', `/members/${b.membership}`, 200, { roleId: role.id });
  expect((await f.request(b.member, 'GET', '/store/product-card-buttons')).statusCode).toBe(403);
});
fixture('GET /store/attribution', async () => {
  const { a, b } = await pair();
  await success(a, 'PATCH', '/store/attribution', 200, { windowDays: 3 });
  expect((await success(a, 'GET', '/store/attribution', 200)).json()).toMatchObject({
    windowDays: 3,
    rebuilding: true,
  });
  expect((await success(b, 'GET', '/store/attribution', 200)).json()).toMatchObject({
    windowDays: 7,
    rebuilding: false,
  });
});
fixture('PATCH /store/attribution', async () => {
  const { a, b } = await pair();
  await success(a, 'PATCH', '/store/attribution', 200, { windowDays: 1 });
  await success(a, 'PATCH', '/store/attribution', 200, { windowDays: 1 });
  const audit = await f.admin.pool.query(
    `select "before", "after" from audit_log
     where store_id=$1 and action='attribution.window_changed'`,
    [a.id],
  );
  expect(audit.rows).toEqual([{ before: { state: '7' }, after: { state: '1' } }]);
  const events = await f.admin.pool.query(
    "select id from outbox_events where store_id=$1 and type='attribution.window_changed'",
    [a.id],
  );
  expect(events.rowCount).toBe(1);
  const before = await f.row('stores', a.id);
  await success(b, 'PATCH', '/store/attribution', 200, { windowDays: 3 });
  expect(await f.row('stores', a.id)).toEqual(before);
  expect(
    (await f.request(b.member, 'PATCH', '/store/attribution', { windowDays: 1 })).statusCode,
  ).toBe(403);
  await f.admin.pool.query(
    "update memberships set built_in_role='admin',role_id=null where id=$1",
    [b.membership],
  );
  const denied = await f.request(b.member, 'PATCH', '/store/attribution', { windowDays: 1 });
  expect(denied.statusCode).toBe(403);
  expect(denied.json().error.code).toBe('STORE_ATTRIBUTION_SETTING_DENIED');
  await success(b, 'PATCH', '/store/attribution', 400, { windowDays: 4 });
  await success(b, 'PATCH', '/store/attribution', 400, { windowDays: 7, storeId: a.id });
});
const shopSending = {
  quietHours: { startHour: 22, endHour: 8 },
  frequencyCap: { perChannelPerDay: 2, perSevenDays: 5 },
  onlyOwnersAndAdminsApprove: false,
  sms: { quietHoursOn: true, dailyLimit: { on: true, perDay: 2000 } },
  whatsapp: { quietHoursOn: true, dailyLimit: { on: true, perDay: 1000 } },
};
for (const [path, payload, expected] of [
  [
    '/store',
    { name: 'রিনার দোকান', sending: shopSending },
    { name: 'রিনার দোকান', sending: shopSending },
  ],
  ['/store/extensions', { extensions: ['chats'] }, { extensions: ['chats'] }],
] as const)
  fixture(`PATCH ${path}`, async () => {
    const { a, b } = await pair();
    expect((await success(a, 'PATCH', path, 200, payload)).json()).toMatchObject({
      id: a.id,
      ...expected,
    });
    const before = await f.row('stores', a.id);
    expect((await success(b, 'PATCH', path, 200, payload)).json()).toMatchObject({
      id: b.id,
      ...expected,
    });
    expect(await f.row('stores', a.id)).toEqual(before);
  });
for (const route of ['POST /store/ownership-transfer/code', 'POST /store/ownership-transfer'])
  smsFixture(route, async () => {
    const { a, b } = await pair();
    if (route.endsWith('/code'))
      await success(a, 'POST', '/store/ownership-transfer/code', 204, {
        membershipId: a.membership,
      });
    else expect(await f.transfer(a)).toBeTruthy();
    await success(b, 'POST', '/store/ownership-transfer/code', 204, { membershipId: b.membership });
    const code = f.code(b.owner);
    const before = await f.row('memberships', a.membership);
    await hidden(
      b,
      'POST',
      () => route.slice(5),
      a.membership,
      (membershipId) => (route.endsWith('/code') ? { membershipId } : { membershipId, code }),
    );
    expect(await f.row('memberships', a.membership)).toEqual(before);
    expect((await success(b, 'GET', '/store/ownership-transfer', 200)).json()).toEqual({
      transfer: null,
    });
  });
smsFixture('GET /store/ownership-transfer', async () => {
  const { a, b } = await pair(),
    aId = await f.transfer(a),
    bId = await f.transfer(b);
  expect((await success(a, 'GET', '/store/ownership-transfer', 200)).json().transfer.id).toBe(aId);
  expect((await success(b, 'GET', '/store/ownership-transfer', 200)).json().transfer.id).toBe(bId);
});
for (const accept of [false, true])
  smsFixture(
    accept
      ? 'POST /store/ownership-transfer/accept'
      : 'DELETE /store/ownership-transfer/:transferId',
    async () => {
      const positive = await f.shop(),
        { a, b } = await pair();
      const positiveId = await f.transfer(positive),
        id = await f.transfer(a);
      const url = (value: string) =>
        accept ? '/store/ownership-transfer/accept' : `/store/ownership-transfer/${value}`;
      const payload = (value: string) => (accept ? { transferId: value } : {});
      const method = accept ? 'POST' : 'DELETE';
      const result = await f.request(
        accept ? positive.member : positive.owner,
        method,
        url(positiveId),
        payload(positiveId),
      );
      expect(result.statusCode, result.body).toBe(accept ? 200 : 204);
      expect(await f.row('ownership_transfers', positiveId)).toMatchObject({
        status: accept ? 'accepted' : 'cancelled',
      });
      const before = await f.row('ownership_transfers', id),
        memberBefore = await f.row('memberships', a.membership);
      await hidden(b, method, url, id, payload);
      expect(await f.row('ownership_transfers', id)).toEqual(before);
      expect(await f.row('memberships', a.membership)).toEqual(memberBefore);
    },
  );
fixture('GET /support-access', async () => {
  const { a, b } = await pair(),
    aGrant = await f.grant(a),
    bGrant = await f.grant(b);
  expect(
    (await success(a, 'GET', '/support-access', 200))
      .json()
      .items.map((item: { id: string }) => item.id),
  ).toEqual([aGrant.id]);
  expect(
    (await success(b, 'GET', '/support-access', 200))
      .json()
      .items.map((item: { id: string }) => item.id),
  ).toEqual([bGrant.id]);
});
for (const action of ['code', 'approve', 'deny', 'end'])
  fixture(`POST /support-access/:id/${action}`, async () => {
    const positive = await f.shop(),
      { a, b } = await pair(),
      grant = await f.grant(positive, action !== 'code'),
      foreign = await f.grant(a);
    if (action === 'code') await f.verifySupportEmail(positive.owner);
    if (action === 'end') {
      await success(positive, 'POST', `/support-access/${grant.id}/approve`, 201, {
        code: f.supportCode(positive.owner),
      });
      await success(a, 'POST', `/support-access/${foreign.id}/approve`, 201, {
        code: f.supportCode(a.owner),
      });
    }
    const payload = action === 'approve' ? { code: f.supportCode(positive.owner) } : {};
    await success(positive, 'POST', `/support-access/${grant.id}/${action}`, 201, payload);
    if (action !== 'code')
      expect(await f.row('support_grants', grant.id)).toMatchObject({
        status: { approve: 'approved', deny: 'denied', end: 'ended' }[action],
      });
    else expect(f.supportCode(positive.owner)).toMatch(/^\d{6}$/);
    let foreignPayload = payload;
    if (action === 'approve') {
      await f.grant(b);
      foreignPayload = { code: f.supportCode(b.owner) };
    }
    const before = await f.row('support_grants', foreign.id);
    await hidden(
      b,
      'POST',
      (value) => `/support-access/${value}/${action}`,
      foreign.id,
      () => foreignPayload,
    );
    expect(await f.row('support_grants', foreign.id)).toEqual(before);
  });
fixture('GET /support/session', async () => {
  const { a, b } = await pair(),
    supportA = await f.support(a),
    supportB = await f.support(b);
  for (const [shop, cookie] of [
    [a, supportA],
    [b, supportB],
  ] as const) {
    const response = await f.request(cookie, 'GET', '/support/session');
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({
      storeName: `দোকান ${shop.id}`,
      status: 'approved',
      access: 'write',
    });
  }
});
fixture('GET /support/customers/:id', async () => {
  const { a, b } = await pair(),
    id = await contact(a),
    supportA = await f.support(a),
    supportB = await f.support(b);
  const own = await f.request(supportA, 'GET', `/support/customers/${id}`);
  expect(own.statusCode, own.body).toBe(200);
  expect(own.json().id).toBe(id);
  const foreign = await f.request(supportB, 'GET', `/support/customers/${id}`),
    absent = await f.request(supportB, 'GET', `/support/customers/${randomUUID()}`);
  expect(foreign.statusCode, foreign.body).toBe(404);
  expect(absent.statusCode, absent.body).toBe(404);
  expect(foreign.json()).toEqual(absent.json());
});
fixture('POST /support/customers', async () => {
  const { a, b } = await pair(),
    supportA = await f.support(a),
    supportB = await f.support(b);
  const input = { name: 'করিম', phone: phone() };
  const own = await f.request(supportA, 'POST', '/support/customers', input);
  expect(own.statusCode, own.body).toBe(201);
  const before = await f.row('contacts', own.json().id);
  const other = await f.request(supportB, 'POST', '/support/customers', input);
  expect(other.statusCode, other.body).toBe(201);
  expect((await f.row('contacts', other.json().id)).store_id).toBe(b.id);
  expect(await f.row('contacts', own.json().id)).toEqual(before);
});
async function notification(shop: Shop) {
  await app.get(NotificationsService).notify(shop.id, {
    type: 'conversation.handed_over',
    category: 'fix_now',
    dedupeKey: randomUUID(),
    recipientPermission: 'chats.view',
    title: 'একটি চ্যাট দেখুন',
  });
  const result = await f.admin.pool.query(
    'select id from notifications where store_id=$1 and user_id=$2 order by id desc limit 1',
    [shop.id, shop.owner.id],
  );
  return result.rows[0].id as string;
}
async function enableSavedReplies(shop: Shop) {
  await success(shop, 'PATCH', '/store/extensions', 200, { extensions: ['chats'] });
}

async function savedReply(shop: Shop, shortcut: string) {
  const result = await success(shop, 'POST', '/saved-replies', 201, {
    title: 'ঢাকার ভেতরে',
    body: 'ঢাকায় ডেলিভারি চার্জ ৬০ টাকা।',
    shortcut,
  });
  return result.json().id as string;
}

async function savedReplyAudit(shop: Shop, id: string) {
  const { rows } = await f.admin.pool.query(
    `select action, actor_user_id, "after" from audit_log
     where store_id = $1 and entity_type = 'saved_reply' and entity_id = $2 order by action`,
    [shop.id, id],
  );
  return rows;
}

const adLink = '/ad-links/ad/120000000001';
fixture('PUT /ad-links/:source/:externalId', async () => {
  const { a, b } = await pair();
  const own = await product(b);
  const foreign = await product(a);
  await success(b, 'PUT', adLink, 422, { productIds: [foreign] });
  await success(b, 'PUT', adLink, 400, { productIds: [own], storeId: a.id });
  await success(b, 'PUT', '/ad-links/ad/not-a-meta-id', 400, { productIds: [own] });
  const saved = await success(b, 'PUT', adLink, 200, { productIds: [own] });
  expect(saved.json().products).toMatchObject([{ productId: own }]);
  await success(a, 'GET', adLink, 404);
});
fixture('GET /ad-links/:source/:externalId', async () => {
  const { a, b } = await pair();
  const own = await product(b);
  await success(b, 'PUT', adLink, 200, { productIds: [own] });
  await success(a, 'GET', adLink, 404);
  const result = await success(b, 'GET', adLink, 200);
  expect(result.json().products).toMatchObject([{ productId: own }]);
});
fixture('DELETE /ad-links/:source/:externalId', async () => {
  const { a, b } = await pair();
  const own = await product(b);
  await success(b, 'PUT', adLink, 200, { productIds: [own] });
  await success(a, 'DELETE', adLink, 404);
  await success(b, 'DELETE', adLink, 204);
  await success(b, 'GET', adLink, 404);
});

async function seedAd(shop: Shop, productId: string) {
  const id = randomUUID();
  await f.admin.pool.query(
    "insert into ad_sources (id, store_id, source, external_id, title) values ($1, $2, 'ad', '120000000001', 'Eid kurti')",
    [id, shop.id],
  );
  await f.admin.pool.query(
    "insert into ad_product_suggestions (id, store_id, source, external_id, product_id, origin, position) values ($1, $2, 'ad', '120000000001', $3, 'photo', 0)",
    [randomUUID(), shop.id, productId],
  );
}
fixture('GET /ads', async () => {
  const { a, b } = await pair();
  await seedAd(b, await product(b));
  expect((await success(a, 'GET', '/ads', 200)).json().items).toEqual([]);
  const own = (await success(b, 'GET', '/ads', 200)).json().items;
  expect(own).toMatchObject([{ externalId: '120000000001', status: 'suggested', products: [] }]);
});
fixture('POST /ads/:source/:externalId/confirm', async () => {
  const { a, b } = await pair();
  await seedAd(b, await product(b));
  await success(a, 'POST', '/ads/ad/120000000001/confirm', 404);
  const confirmed = await success(b, 'POST', '/ads/ad/120000000001/confirm', 200);
  expect(confirmed.json().products).toHaveLength(1);
  const listed = (await success(b, 'GET', '/ads', 200)).json().items;
  expect(listed).toMatchObject([{ status: 'confirmed' }]);
});
fixture('DELETE /ads/:source/:externalId/suggestions', async () => {
  const { a, b } = await pair();
  await seedAd(b, await product(b));
  await success(a, 'DELETE', '/ads/ad/120000000001/suggestions', 404);
  await success(b, 'DELETE', '/ads/ad/120000000001/suggestions', 204);
  await success(b, 'POST', '/ads/ad/120000000001/confirm', 404);
});

fixture('GET /saved-replies', async () => {
  const { a, b } = await pair();
  expect((await f.request(b.owner, 'GET', '/saved-replies')).statusCode).toBe(403);
  await enableSavedReplies(a);
  await enableSavedReplies(b);
  await savedReply(a, 'delivery');
  const own = await savedReply(b, 'delivery');
  const result = await success(b, 'GET', '/saved-replies', 200);
  expect(result.json()).toMatchObject({
    items: [{ id: own, shortcut: 'delivery', body: 'ঢাকায় ডেলিভারি চার্জ ৬০ টাকা।' }],
    nextCursor: null,
  });
  const { id: roleId } = (
    await success(b, 'POST', '/roles', 201, {
      name: 'Read saved replies',
      permissions: { ...permissions, areas: { chats: 'view' } },
    })
  ).json();
  await f.admin.pool.query(
    'update memberships set built_in_role = null, role_id = $1 where id = $2',
    [roleId, b.membership],
  );
  expect((await f.request(b.member, 'GET', '/saved-replies')).statusCode).toBe(200);
  const writeRequests = [
    ['POST', '/saved-replies', { title: 'Delivery', body: '60 taka' }],
    ['PATCH', `/saved-replies/${own}`, { title: 'Changed' }],
    ['DELETE', `/saved-replies/${own}`, undefined],
  ] as const;
  for (const [method, url, payload] of writeRequests)
    expect((await f.request(b.member, method, url, payload)).statusCode).toBe(403);
  await f.admin.pool.query(
    "update memberships set built_in_role = 'marketer', role_id = null where id = $1",
    [b.membership],
  );
  expect((await f.request(b.member, 'GET', '/saved-replies')).statusCode).toBe(403);
});

fixture('POST /saved-replies', async () => {
  const { a, b } = await pair();
  await enableSavedReplies(a);
  await enableSavedReplies(b);
  const reply = { title: 'Delivery', body: 'Delivery inside Dhaka is 60 taka.', shortcut: 'dhaka' };
  await success(a, 'POST', '/saved-replies', 201, reply);
  const result = await success(b, 'POST', '/saved-replies', 201, reply);
  expect(result.json()).toMatchObject(reply);
  await success(b, 'POST', '/saved-replies', 409, reply);
  await success(b, 'POST', '/saved-replies', 400, { ...reply, storeId: a.id });
  for (const field of ['title', 'body', 'shortcut'])
    await success(b, 'POST', '/saved-replies', 400, { ...reply, [field]: 'invalid\u0000text' });
  expect(await savedReplyAudit(b, result.json().id)).toEqual([
    {
      action: 'saved_reply.created',
      actor_user_id: b.owner.id,
      after: { changedFields: ['title', 'body', 'shortcut'] },
    },
  ]);
  expect(await f.row('saved_replies', result.json().id)).toMatchObject({
    created_by_user_id: b.owner.id,
  });
});

fixture('PATCH /saved-replies/:savedReplyId', async () => {
  const { a, b } = await pair();
  await enableSavedReplies(a);
  await enableSavedReplies(b);
  const foreign = await savedReply(a, 'delivery');
  const own = await savedReply(b, 'delivery');
  await savedReply(b, 'returns');
  const url = (id: string) => `/saved-replies/${id}`;
  await hidden(b, 'PATCH', url, foreign, () => ({ shortcut: null }));
  await success(b, 'PATCH', url(own), 409, { shortcut: 'returns' });
  await success(b, 'PATCH', url(own), 400, { body: 'invalid\u0000text' });
  const result = await success(b, 'PATCH', url(own), 200, {
    body: 'চার্জ ৭০ টাকা।',
    shortcut: null,
  });
  expect(result.json()).toMatchObject({ id: own, body: 'চার্জ ৭০ টাকা।', shortcut: null });
  expect(await f.row('saved_replies', foreign)).toMatchObject({ shortcut: 'delivery' });
  const audited = (await savedReplyAudit(b, own)).filter(
    ({ action }) => action === 'saved_reply.updated',
  );
  expect(audited).toEqual([
    {
      action: 'saved_reply.updated',
      actor_user_id: b.owner.id,
      after: { changedFields: ['body', 'shortcut'] },
    },
  ]);
});

fixture('DELETE /saved-replies/:savedReplyId', async () => {
  const { a, b } = await pair();
  await enableSavedReplies(a);
  await enableSavedReplies(b);
  const url = (id: string) => `/saved-replies/${id}`;
  const foreign = await savedReply(a, 'delivery');
  const own = await savedReply(b, 'delivery');
  await hidden(b, 'DELETE', url, foreign);
  await success(b, 'DELETE', url(own), 204);
  expect(await f.row('saved_replies', own)).toBeUndefined();
  expect(await f.row('saved_replies', foreign)).toMatchObject({ shortcut: 'delivery' });
  expect((await savedReplyAudit(b, own)).at(-1)).toEqual({
    action: 'saved_reply.deleted',
    actor_user_id: b.owner.id,
    after: null,
  });
});

async function setupGuide(shop: Shop, howYouSell: string[], extensions: string[]) {
  await f.admin.pool.query('update stores set how_you_sell=$2, extensions=$3 where id=$1', [
    shop.id,
    howYouSell,
    extensions,
  ]);
}
async function stepStates(shop: Shop) {
  const result = await success(shop, 'GET', '/setup-checklist', 200);
  return Object.fromEntries(
    result.json().steps.map(({ id, done }: { id: string; done: boolean }) => [id, done]),
  );
}

fixture('GET /setup-checklist', async () => {
  const { a, b } = await pair();
  await setupGuide(a, ['social_media'], ['chats', 'sales', 'social_auto_post']);
  await setupGuide(b, ['social_media'], ['chats', 'sales']);
  await success(a, 'PATCH', '/store', 200, { businessType: 'Clothing', district: 'Dhaka' });
  await orderVariant(a);
  await f.admin.pool.query(
    "insert into channel_connections(id,store_id,kind,external_account_id,display_name) values(gen_random_uuid(),$1,'instagram',gen_random_uuid()::text,'Shop')",
    [a.id],
  );
  expect(await stepStates(a)).toEqual({
    add_store_details: true,
    connect_channel: true,
    add_products: true,
  });
  expect(await stepStates(b)).toEqual({
    add_store_details: false,
    connect_channel: false,
    add_products: false,
  });
  await setupGuide(b, ['online_store'], ['sales']);
  expect(await stepStates(b)).toEqual({ add_store_details: false, add_products: false });
});

fixture('PATCH /setup-checklist', async () => {
  const { a, b } = await pair();
  await setupGuide(a, ['social_media'], ['chats', 'sales', 'social_auto_post']);
  const open = await f.request(a.owner, 'PATCH', '/setup-checklist', { hidden: true });
  expect(open.statusCode, open.body).toBe(409);
  expect(open.json().error.code).toBe('SETUP_STEPS_OPEN');
  for (const payload of [
    {},
    { hidden: false },
    { howYouSell: ['online_store'] },
    { storeId: b.id, hidden: true },
  ])
    expect((await f.request(a.owner, 'PATCH', '/setup-checklist', payload)).statusCode).toBe(400);
  await success(a, 'PATCH', '/store', 200, { businessType: 'Clothing', district: 'Dhaka' });
  await orderVariant(a);
  await f.admin.pool.query(
    "insert into channel_connections(id,store_id,kind,external_account_id,display_name) values(gen_random_uuid(),$1,'facebook_page',gen_random_uuid()::text,'Page')",
    [a.id],
  );
  const staff = await f.request(a.member, 'PATCH', '/setup-checklist', { hidden: true });
  expect(staff.statusCode, staff.body).toBe(403);
  expect(staff.json().error.code).toBe('STORE_SETUP_DENIED');
  expect((await success(a, 'GET', '/setup-checklist', 200)).json().hidden).toBe(false);
  expect((await success(a, 'PATCH', '/setup-checklist', 200, { hidden: true })).json().hidden).toBe(
    true,
  );
  expect((await success(b, 'GET', '/setup-checklist', 200)).json().hidden).toBe(false);

  await setupGuide(b, ['online_store'], []);
  await success(b, 'PATCH', '/store', 200, { businessType: 'Books', district: 'Sylhet' });
  const hiddenGuide = await success(b, 'PATCH', '/setup-checklist', 200, { hidden: true });
  expect(hiddenGuide.json().hidden).toBe(true);
  expect((await success(b, 'GET', '/setup-checklist', 200)).json().hidden).toBe(true);
  expect((await success(a, 'GET', '/setup-checklist', 200)).json().hidden).toBe(true);
});

fixture('GET /audit-log', async () => {
  const { a, b } = await pair();
  const insert = (storeId: string, action: string) =>
    f.admin.pool.query(
      "insert into audit_log(id,store_id,actor_type,action,entity_type,entity_id) values (gen_random_uuid(),$1,'system',$2,'store',$1)",
      [storeId, action],
    );
  await insert(a.id, 'store.settings_changed');
  await insert(a.id, 'store.extensions_changed');
  await insert(b.id, 'store.foreign_change');
  const page = await success(a, 'GET', '/audit-log?limit=1', 200);
  expect(page.json().items).toHaveLength(1);
  expect(page.json().nextCursor).toBe(page.json().items[0].id);
  const rest = await success(a, 'GET', `/audit-log?before=${page.json().nextCursor}`, 200);
  const actions = [...page.json().items, ...rest.json().items].map(
    ({ action }: { action: string }) => action,
  );
  expect(actions).not.toContain('store.foreign_change');
  expect(actions).toEqual(expect.arrayContaining(['store.settings_changed']));
  const staff = await f.request(a.member, 'GET', '/audit-log');
  expect(staff.statusCode, staff.body).toBe(403);
  expect(staff.json().error.code).toBe('AUDIT_LOG_DENIED');
  expect((await f.request(a.owner, 'GET', '/audit-log?limit=0')).statusCode).toBe(400);
  expect((await f.request(a.owner, 'GET', `/audit-log?storeId=${b.id}`)).statusCode).toBe(400);
});

fixture('GET /announcements', async () => {
  const { a, b } = await pair();
  const alternatePlan = randomUUID();
  const ids: string[] = [];
  const now = Date.now();
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const add = async (
    title: string,
    audience:
      { kind: 'all' } | { kind: 'shops'; storeIds: string[] } | { kind: 'plan'; planId: string },
    window = { startsAt: at(-15), endsAt: at(15), cancelledAt: null as string | null },
  ) => {
    const id = randomUUID();
    ids.push(`announcement:${id}`);
    await f.admin.pool.query('insert into platform_settings(key,value) values($1,$2::jsonb)', [
      `announcement:${id}`,
      JSON.stringify({
        id,
        kind: 'announcement',
        display: 'banner',
        audience,
        english: { title, body: title },
        bangla: { title: 'ঘোষণা', body: 'একটি ঘোষণা' },
        createdAt: at(-30),
        ...window,
      }),
    ]);
    return id;
  };

  try {
    await f.admin.pool.query(
      "insert into plans(id,code,name,monthly_price_poisha,yearly_price_poisha,limits,is_public) values($1::uuid,$1::text,'Announcement audience fixture',0,0,'{}',false)",
      [alternatePlan],
    );
    await f.admin.pool.query('update subscriptions set plan_id=$2 where store_id=$1', [
      b.id,
      alternatePlan,
    ]);
    const all = await add('Every shop', { kind: 'all' });
    const shopA = await add('Only A', { kind: 'shops', storeIds: [a.id.toUpperCase()] });
    const shopB = await add('Only B', { kind: 'shops', storeIds: [b.id] });
    const planB = await add('B’s current plan', {
      kind: 'plan',
      planId: alternatePlan.toUpperCase(),
    });
    const future = await add(
      'Upcoming',
      { kind: 'all' },
      { startsAt: at(15), endsAt: at(30), cancelledAt: null },
    );
    const past = await add(
      'Past',
      { kind: 'all' },
      { startsAt: at(-30), endsAt: at(-15), cancelledAt: null },
    );
    const cancelled = await add(
      'Cancelled',
      { kind: 'all' },
      { startsAt: at(-15), endsAt: at(15), cancelledAt: at(-10) },
    );

    const responseA = await f.request(a.member, 'GET', `/announcements?storeId=${b.id}`);
    expect(responseA.statusCode, responseA.body).toBe(200);
    const responseB = await success(b, 'GET', '/announcements', 200);
    for (const [response, allowed, excluded] of [
      [responseA, [all, shopA], [shopB, planB, future, past, cancelled]],
      [responseB, [all, shopB, planB], [shopA, future, past, cancelled]],
    ] as const) {
      const items = response.json().items as { id: string; audience?: unknown }[];
      expect(items.map(({ id }) => id)).toEqual(expect.arrayContaining([...allowed]));
      for (const id of excluded) expect(items.some((item) => item.id === id)).toBe(false);
      expect(items.every((item) => !('audience' in item))).toBe(true);
    }
  } finally {
    await f.admin.pool.query('delete from platform_settings where key=any($1::text[])', [ids]);
    await f.admin.pool.query('update subscriptions set plan_id=$2 where store_id=$1', [
      b.id,
      f.plan,
    ]);
    await f.admin.pool.query('delete from plans where id=$1', [alternatePlan]);
  }
});

fixture('GET /dashboard', async () => {
  const { a, b } = await pair();
  const reports = app.get(AnalyticsService);
  const shops = await Promise.all(
    (
      [
        [a, 2],
        [b, 7],
      ] as const
    ).map(async ([shop, count]) => ({ shop, count, ...(await reports.periods(shop.id, 7)) })),
  );
  for (const { shop, count, current, previous } of shops) {
    await f.admin.pool.query(
      `insert into store_daily_metrics (store_id,day,metric,dimension,value) values
       ($1,$2,'orders','',$4),($1,$3,'orders','',$4::bigint + 1),
       ($1,$2,'lifecycle','new',$4),
       ($1,$2,'sales','manual',$4::bigint * 10000),
       ($1,$2,'sales','order_link',$4::bigint * 5000),
       ($1,$3,'sales','manual',$4::bigint * 10000),
       ($1,$2,'marketing_revenue','',$4::bigint * 3200),
       ($1,$3,'marketing_revenue','',$4::bigint * 1600)`,
      [shop.id, current.through, previous.through, count],
    );
    await f.admin.pool.query(
      `with repeat_buyers as (
         select gen_random_uuid()::text as id from generate_series(1, 8 - $4::integer)
       )
       insert into store_daily_metrics (store_id,day,metric,dimension,value)
       select $1::uuid,$2::date,'buyer_activity',gen_random_uuid()::text,$2::date-date '1970-01-01'
       from generate_series(1,$4::integer)
       union all
       select $1,$2,'buyer_activity',id,$3::date-date '1970-01-01' from repeat_buyers
       union all
       select $1,$3,'buyer_activity',id,$3::date-date '1970-01-01' from repeat_buyers`,
      [shop.id, current.through, previous.through, count],
    );
  }
  for (const { shop, count, current, previous } of shops) {
    const result = await success(shop, 'GET', '/dashboard?period=7', 200);
    const { cards, lifecycle } = result.json();
    for (const key of ['orders', 'newCustomers', 'customersWhoCameBack'] as const) {
      const now = await reports[key](shop.id, current);
      const before = await reports[key](shop.id, previous);
      expect(cards[key]).toEqual({
        total: now.total.toString(),
        previous: before.total.toString(),
        points: now.points.map(({ value }) => value.toString()),
      });
    }
    const sales = await reports.sales(shop.id, current);
    const previousSales = await reports.sales(shop.id, previous);
    expect(cards.sales).toEqual({
      totalPoisha: sales.total.toString(),
      previousPoisha: previousSales.total.toString(),
      pointsPoisha: sales.points.map(({ value }) => value.toString()),
    });
    const attributed = await reports.marketingRevenue(shop.id, current);
    const previousAttribution = await reports.marketingRevenue(shop.id, previous);
    expect(cards.marketingRevenue).toEqual({
      totalPoisha: attributed.total.toString(),
      previousPoisha: previousAttribution.total.toString(),
      pointsPoisha: attributed.points.map(({ value }) => value.toString()),
    });
    expect(cards.sales).toMatchObject({
      totalPoisha: String(count * 15000),
      previousPoisha: String(count * 10000),
    });
    expect(cards.orders).toMatchObject({ total: String(count), previous: String(count + 1) });
    expect(cards.newCustomers).toMatchObject({ total: String(count), previous: String(8 - count) });
    expect(cards.customersWhoCameBack).toMatchObject({ total: String(8 - count), previous: '0' });
    expect(lifecycle).toEqual(await reports.lifecycleCounts(shop.id, current));
    expect(lifecycle.new).toBe(count);
  }
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    a.membership,
  ]);
  const restricted = await f.request(a.member, 'GET', '/dashboard?period=7');
  expect(restricted.statusCode, restricted.body).toBe(200);
  expect(Object.keys(restricted.json().cards)).toEqual([
    'marketingRevenue',
    'newCustomers',
    'customersWhoCameBack',
  ]);
  expect(restricted.json().lifecycle.new).toBe(2);
  const ordersOnly = await success(b, 'POST', '/roles', 201, {
    name: 'Order reader',
    permissions: { ...permissions, areas: { orders: 'view' } },
  });
  await success(b, 'PATCH', `/members/${b.membership}`, 200, { roleId: ordersOnly.json().id });
  const ordersDashboard = await f.request(b.member, 'GET', '/dashboard');
  expect(ordersDashboard.statusCode, ordersDashboard.body).toBe(200);
  expect(ordersDashboard.json()).not.toHaveProperty('lifecycle');
  expect(ordersDashboard.json().cards).not.toHaveProperty('newCustomers');
  expect(ordersDashboard.json().cards).not.toHaveProperty('marketingRevenue');
  expect(ordersDashboard.json().cards).not.toHaveProperty('customersWhoCameBack');
  expect(ordersDashboard.json().cards.orders.points).toHaveLength(30);
  expect(ordersDashboard.json().cards.sales.pointsPoisha).toHaveLength(30);
  expect((await f.request(a.owner, 'GET', `/dashboard?storeId=${b.id}`)).statusCode).toBe(400);
  expect((await f.request(a.owner, 'GET', '/dashboard?period=8')).statusCode).toBe(400);
});

fixture('GET /analytics/overview', async () => {
  const { a, b } = await pair();
  const reports = app.get(AnalyticsService);
  for (const [shop, count] of [
    [a, 2],
    [b, 5],
  ] as const) {
    const { current } = await reports.periods(shop.id, 30);
    const [contact, campaign] = [randomUUID(), randomUUID()];
    await f.admin.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'গ্রাহক','manual','customer')",
      [contact, shop.id],
    );
    await f.admin.pool.query(
      "insert into campaigns(id,store_id,name,channel,content) values($1,$2,'অফার','sms','{}')",
      [campaign, shop.id],
    );
    await f.admin.pool.query(
      `insert into campaign_recipients(id,store_id,campaign_id,contact_id,status,sent_at,delivered_at,cost_poisha)
       values($1,$2,$3,$4,'sent',now(),now(),$5)`,
      [randomUUID(), shop.id, campaign, contact, count * 100],
    );
    await f.admin.pool.query(
      `insert into store_daily_metrics (store_id,day,metric,dimension,value) values
       ($1,$2,'marketing_revenue','',$3),($1,$2,'marketing_revenue','channel:sms',$3),
       ($1,$2,'marketing_orders','',$4)`,
      [shop.id, current.through, count * 10000, count],
    );
  }
  for (const [shop, count] of [
    [a, 2],
    [b, 5],
  ] as const) {
    const result = await success(shop, 'GET', '/analytics/overview?period=30', 200);
    expect(result.json()).toMatchObject({
      marketing: {
        revenue: { currentPoisha: String(count * 10000) },
        orders: { current: count },
      },
      messages: { sent: { current: 1 }, cost: { currentPoisha: String(count * 100) } },
      funnel: { sent: { count: 1 }, ordered: { count } },
      channels: [
        { channel: 'whatsapp', sent: 0 },
        { channel: 'sms', sent: 1 },
        { channel: 'messenger' },
      ],
    });
    expect(result.json().weeklyRevenue.at(-1).byChannel).toEqual({ sms: String(count * 10000) });
  }
  expect((await f.request(b.member, 'GET', '/analytics/overview')).statusCode).toBe(403);
  expect((await f.request(a.owner, 'GET', `/analytics/overview?storeId=${b.id}`)).statusCode).toBe(
    400,
  );
  expect((await f.request(a.owner, 'GET', '/analytics/overview?period=7')).statusCode).toBe(400);
});

async function seedAnalyticsSources(shop: { id: string }, label: string) {
  const { current } = await app.get(AnalyticsService).periods(shop.id, 30);
  const [campaign, automation, version] = [randomUUID(), randomUUID(), randomUUID()];
  await f.admin.pool.query(
    `insert into campaigns(id,store_id,name,channel,content,sent_count,delivered_count,actual_cost_poisha,started_at)
     values($1,$2,$3,'sms','{}',10,9,500,now())`,
    [campaign, shop.id, label],
  );
  await f.admin.pool.query(
    "insert into automations(id,store_id,name,trigger_type,draft_graph) values($1,$2,$3,'manual','{}')",
    [automation, shop.id, label],
  );
  await f.admin.pool.query(
    'insert into automation_versions(id,store_id,automation_id,version,graph) values($1,$2,$3,1,$4)',
    [version, shop.id, automation, '{}'],
  );
  await f.admin.pool.query(
    "update automations set status='active', published_version_id=$1 where id=$2",
    [version, automation],
  );
  await f.admin.pool.query(
    `insert into store_daily_metrics (store_id,day,metric,dimension,value) values
     ($1,$2,'marketing_revenue',$3,70000),($1,$2,'marketing_orders',$3,7),
     ($1,$2,'marketing_revenue',$4,20000),($1,$2,'marketing_orders',$4,2)`,
    [shop.id, current.through, `campaign:${campaign}`, `automation:${automation}`],
  );
}

async function expectAnalyticsRoute(
  route: 'campaigns' | 'automations',
  expected: Record<string, unknown>,
) {
  const { a, b } = await pair();
  await seedAnalyticsSources(a, 'own-a');
  await seedAnalyticsSources(b, 'own-b');
  for (const [shop, name] of [
    [a, 'own-a'],
    [b, 'own-b'],
  ] as const) {
    const result = await success(shop, 'GET', `/analytics/${route}?period=30`, 200);
    expect(result.json()[route]).toMatchObject([{ name, ...expected }]);
  }
  expect((await f.request(b.member, 'GET', `/analytics/${route}`)).statusCode).toBe(403);
  expect((await f.request(a.owner, 'GET', `/analytics/${route}?storeId=${b.id}`)).statusCode).toBe(
    400,
  );
}

fixture('GET /analytics/campaigns', () =>
  expectAnalyticsRoute('campaigns', {
    sent: 10,
    orders: 7,
    revenuePoisha: '70000',
    returnPerTaka: 140,
  }),
);

fixture('GET /analytics/automations', () =>
  expectAnalyticsRoute('automations', { isActive: true, orders: 2, revenuePoisha: '20000' }),
);

fixture('GET /analytics/profit', async () => {
  const { a, b } = await pair();
  for (const [shop, cost] of [
    [a, 20000],
    [b, 45000],
  ] as const) {
    const [contact, order, product, variant] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    await f.admin.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'গ্রাহক','manual','customer')",
      [contact, shop.id],
    );
    await f.admin.pool.query(
      `insert into orders(id,store_id,number,source,created_by_type,buyer_contact_id,recipient_name,
         recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,cod_amount_poisha,
         attributed_source_type,attributed_source_id,attributed_amount_poisha)
       values($1,$2,1,'messenger','user',$3,'x','01710000009','Mirpur','Dhaka',100000,100000,'campaign',gen_random_uuid(),100000)`,
      [order, shop.id, contact],
    );
    await f.admin.pool.query("insert into products(id,store_id,name) values($1,$2,'পণ্য')", [
      product,
      shop.id,
    ]);
    await f.admin.pool.query(
      "insert into product_variants(id,store_id,product_id,title,sku) values($1,$2,$3,'M',$4)",
      [variant, shop.id, product, `sku-${variant}`],
    );
    await f.admin.pool.query(
      `insert into order_items(id,store_id,order_id,variant_id,product_name,variant_title,quantity,
         unit_price_poisha,unit_cost_poisha,is_stock_tracked)
       values(gen_random_uuid(),$1,$2,$3,'পণ্য','M',1,100000,$4,false)`,
      [shop.id, order, variant, cost],
    );
  }
  for (const [shop, cost] of [
    [a, '20000'],
    [b, '45000'],
  ] as const) {
    const result = await success(shop, 'GET', '/analytics/profit?period=30', 200);
    expect(result.json().productCost.currentPoisha).toBe(cost);
  }
  expect((await f.request(b.member, 'GET', '/analytics/profit')).statusCode).toBe(403);
  expect((await f.request(a.owner, 'GET', `/analytics/profit?storeId=${b.id}`)).statusCode).toBe(
    400,
  );
});

fixture('GET /analytics/ai-agent/versions', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b]) {
    const conversationId = randomUUID();
    const contactId = randomUUID();
    const connectionId = randomUUID();
    await f.admin.pool.query(
      "insert into contacts(id,store_id,source,kind) values($1,$2,'messenger','chat_only')",
      [contactId, shop.id],
    );
    await f.admin.pool.query(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name)
       values($1::uuid,$2,'facebook_page',$1::text,'Versions fixture')`,
      [connectionId, shop.id],
    );
    await f.admin.pool.query(
      `insert into conversations(id,store_id,contact_id,channel_connection_id,channel)
       values($1,$2,$3,$4,'messenger')`,
      [conversationId, shop.id, contactId, connectionId],
    );
    await f.admin.pool.query(
      `insert into ai_runs(id,store_id,purpose,tier,model,prompt_version,subject_type,subject_id,cost_poisha,outcome)
       values(gen_random_uuid(),$1,'chat_reply','reply','m',$2,'conversation',$3,100,'sent')`,
      [shop.id, shop === a ? 'version-a' : 'version-b', conversationId],
    );
  }
  for (const [shop, version] of [
    [a, 'version-a'],
    [b, 'version-b'],
  ] as const) {
    const result = await success(shop, 'GET', '/analytics/ai-agent/versions?period=30', 200);
    expect(
      result.json().versions.map((row: { promptVersion: string }) => row.promptVersion),
    ).toEqual([version]);
  }
  expect((await f.request(b.member, 'GET', '/analytics/ai-agent/versions')).statusCode).toBe(403);
  expect(
    (await f.request(a.owner, 'GET', `/analytics/ai-agent/versions?storeId=${b.id}`)).statusCode,
  ).toBe(400);
});

fixture('GET /analytics/ai-agent', async () => {
  const { a, b } = await pair();
  for (const [shop, cost] of [
    [a, 300],
    [b, 700],
  ] as const)
    await f.admin.pool.query(
      `insert into ai_runs(id,store_id,purpose,tier,model,prompt_version,cost_micro_usd,cost_poisha,outcome)
       values(gen_random_uuid(),$1,'chat_reply','reply','m','v1',$2,$2,'completed')`,
      [shop.id, cost],
    );
  for (const [shop, cost] of [
    [a, '300'],
    [b, '700'],
  ] as const) {
    const result = await success(shop, 'GET', '/analytics/ai-agent?period=30', 200);
    expect(result.json().cost.currentPoisha).toBe(cost);
  }
  expect((await f.request(b.member, 'GET', '/analytics/ai-agent')).statusCode).toBe(403);
  expect((await f.request(a.owner, 'GET', `/analytics/ai-agent?storeId=${b.id}`)).statusCode).toBe(
    400,
  );
});

fixture('GET /analytics/channels', async () => {
  const { a, b } = await pair();
  for (const [shop, count] of [
    [a, 2],
    [b, 5],
  ] as const) {
    const { current } = await app.get(AnalyticsService).periods(shop.id, 30);
    const [contact, campaign] = [randomUUID(), randomUUID()];
    await f.admin.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'গ্রাহক','manual','customer')",
      [contact, shop.id],
    );
    await f.admin.pool.query(
      "insert into campaigns(id,store_id,name,channel,content) values($1,$2,'অফার','sms','{}')",
      [campaign, shop.id],
    );
    await f.admin.pool.query(
      `insert into campaign_recipients(id,store_id,campaign_id,contact_id,status,sent_at,delivered_at,tapped_at,cost_poisha)
       values($1,$2,$3,$4,'sent',now(),now(),now(),$5)`,
      [randomUUID(), shop.id, campaign, contact, count * 100],
    );
    await f.admin.pool.query(
      `insert into store_daily_metrics (store_id,day,metric,dimension,value) values
       ($1,$2,'marketing_revenue','',$3),($1,$2,'marketing_revenue','channel:sms',$3),
       ($1,$2,'marketing_orders','channel:sms',$4)`,
      [shop.id, current.through, count * 10000, count],
    );
  }
  for (const [shop, count] of [
    [a, 2],
    [b, 5],
  ] as const) {
    const result = await success(shop, 'GET', '/analytics/channels?period=30', 200);
    expect(
      result.json().channels.find((row: { channel: string }) => row.channel === 'sms'),
    ).toMatchObject({
      revenuePoisha: String(count * 10000),
      orders: count,
      sent: 1,
      costPoisha: String(count * 100),
      tapPercent: 100,
    });
  }
  expect((await f.request(b.member, 'GET', '/analytics/channels')).statusCode).toBe(403);
  expect((await f.request(a.owner, 'GET', `/analytics/channels?storeId=${b.id}`)).statusCode).toBe(
    400,
  );
});

fixture('GET /analytics/social-posts', async () => {
  const { a, b } = await pair();
  for (const [shop, caption, reach] of [
    [a, 'own-a', 120],
    [b, 'own-b', 340],
  ] as const) {
    const [post, connection] = [randomUUID(), randomUUID()];
    await f.admin.pool.query(
      'insert into posts(id,store_id,caption,created_by_user_id) values($1,$2,$3,$4)',
      [post, shop.id, caption, shop.owner.id],
    );
    await f.admin.pool.query(
      "insert into channel_connections(id,store_id,kind,external_account_id,display_name) values($1::uuid,$2,'facebook_page',$1::text,'Page')",
      [connection, shop.id],
    );
    await f.admin.pool.query(
      `insert into post_targets(id,store_id,post_id,channel_connection_id,status,published_at,reach)
       values(gen_random_uuid(),$1,$2,$3,'published',now(),$4)`,
      [shop.id, post, connection, reach],
    );
  }
  for (const [shop, caption, reach] of [
    [a, 'own-a', 120],
    [b, 'own-b', 340],
  ] as const) {
    const result = await success(shop, 'GET', '/analytics/social-posts?period=30', 200);
    expect(result.json().posts).toMatchObject([{ caption, reach, networks: ['facebook'] }]);
    expect(result.json().totals.reach).toBe(reach);
  }
  expect((await f.request(b.member, 'GET', '/analytics/social-posts')).statusCode).toBe(403);
  expect(
    (await f.request(a.owner, 'GET', `/analytics/social-posts?storeId=${b.id}`)).statusCode,
  ).toBe(400);
});

fixture('GET /analytics/tip', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b])
    expect((await success(shop, 'GET', '/analytics/tip?period=30', 200)).json()).toEqual({
      tip: null,
    });
  expect((await f.request(b.member, 'GET', '/analytics/tip')).statusCode).toBe(403);
  expect((await f.request(a.owner, 'GET', `/analytics/tip?storeId=${b.id}`)).statusCode).toBe(400);
});

fixture('GET /analytics/export', async () => {
  const { a, b } = await pair();
  for (const [shop, caption] of [
    [a, 'own-a'],
    [b, 'own-b'],
  ] as const) {
    const [post, connection] = [randomUUID(), randomUUID()];
    await f.admin.pool.query(
      'insert into posts(id,store_id,caption,created_by_user_id) values($1,$2,$3,$4)',
      [post, shop.id, caption, shop.owner.id],
    );
    await f.admin.pool.query(
      "insert into channel_connections(id,store_id,kind,external_account_id,display_name) values($1::uuid,$2,'facebook_page',$1::text,'Page')",
      [connection, shop.id],
    );
    await f.admin.pool.query(
      `insert into post_targets(id,store_id,post_id,channel_connection_id,status,published_at,reach)
       values(gen_random_uuid(),$1,$2,$3,'published',now(),10)`,
      [shop.id, post, connection],
    );
  }
  for (const [shop, own, foreign] of [
    [a, 'own-a', 'own-b'],
    [b, 'own-b', 'own-a'],
  ] as const) {
    const result = await success(shop, 'GET', '/analytics/export?tab=social&period=30', 200);
    expect(result.headers['content-type']).toContain('text/csv');
    expect(result.headers['content-disposition']).toMatch(
      /^attachment; filename="dakly-analytics-social-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(result.body.startsWith('\uFEFF"Post ID","Caption"')).toBe(true);
    expect(result.body).toContain(own);
    expect(result.body).not.toContain(foreign);
    const { rows } = await f.admin.pool.query(
      "select count(*)::int as count from audit_log where store_id = $1 and action = 'analytics.exported'",
      [shop.id],
    );
    expect(rows[0].count).toBe(1);
  }
  expect((await f.request(b.member, 'GET', '/analytics/export?tab=social')).statusCode).toBe(403);
  expect((await f.request(a.owner, 'GET', '/analytics/export')).statusCode).toBe(400);
});

fixture('GET /notifications', async () => {
  const { a, b } = await pair(),
    aId = await notification(a),
    bId = await notification(b);
  for (const [shop, own, foreign] of [
    [a, aId, bId],
    [b, bId, aId],
  ] as const) {
    const ids = (await success(shop, 'GET', '/notifications', 200))
      .json()
      .items.map((item: { id: string }) => item.id);
    expect(ids).toEqual([own]);
    expect(ids).not.toContain(foreign);
  }
});
fixture('POST /notifications/seen', async () => {
  const { a, b } = await pair();
  const first = await notification(a);
  const second = await notification(a);
  const done = await notification(a);
  const snoozed = await notification(a);
  const snoozeUntil = new Date(Date.now() + 3_600_000).toISOString();
  await success(a, 'POST', `/notifications/${done}/done`, 204);
  await success(a, 'POST', `/notifications/${snoozed}/snooze`, 204, { until: snoozeUntil });

  // The same account can have new notifications in two stores.
  await f.admin.pool.query(
    "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,'support_agent','active')",
    [b.id, a.owner.id],
  );
  await notification(b);
  const unread = async (storeId: string, userId: string) =>
    (
      await f.admin.pool.query<{ id: string }>(
        "select id from notifications where store_id=$1 and user_id=$2 and status='new' order by id",
        [storeId, userId],
      )
    ).rows;
  const otherMember = await unread(a.id, a.member.id);
  const otherStore = await unread(b.id, a.owner.id);
  expect(otherMember).toHaveLength(4);
  expect(otherStore).toHaveLength(1);
  await success(a, 'POST', '/notifications/seen', 204);
  await success(a, 'POST', '/notifications/seen', 204);
  for (const id of [first, second])
    expect(await f.row('notifications', id)).toMatchObject({ status: 'seen' });
  expect(await f.row('notifications', done)).toMatchObject({ status: 'done' });
  const remainingSnoozed = await success(a, 'GET', '/notifications?status=snoozed', 200);
  expect(remainingSnoozed.json().items).toMatchObject([
    { id: snoozed, status: 'snoozed', snoozedUntil: snoozeUntil },
  ]);
  expect(await unread(a.id, a.member.id)).toEqual(otherMember);
  expect(await unread(b.id, a.owner.id)).toEqual(otherStore);
});
for (const [action, status] of [
  ['seen', 'seen'],
  ['done', 'done'],
  ['snooze', 'snoozed'],
] as const)
  fixture(`POST /notifications/:notificationId/${action}`, async () => {
    const positive = await f.shop(),
      { a, b } = await pair();
    const positiveId = await notification(positive),
      foreignId = await notification(a);
    const payload = action === 'snooze' ? { until: new Date(Date.now() + 3_600_000) } : {};
    await success(positive, 'POST', `/notifications/${positiveId}/${action}`, 204, payload);
    expect(await f.row('notifications', positiveId)).toMatchObject({ status });
    const before = await f.row('notifications', foreignId);
    await hidden(
      b,
      'POST',
      (id) => `/notifications/${id}/${action}`,
      foreignId,
      () => payload,
    );
    expect(await f.row('notifications', foreignId)).toEqual(before);
  });
fixture('GET /billing/overview', async () => {
  const { a, b } = await pair();
  await f.admin.pool.query(
    'update subscriptions set current_period_price_poisha=349000 where store_id=$1',
    [a.id],
  );
  expect((await success(a, 'GET', '/billing/overview', 200)).json()).toMatchObject({
    pricePoisha: 349000,
    nextBillPoisha: 401350,
  });
  expect((await success(b, 'GET', '/billing/overview', 200)).json()).toMatchObject({
    pricePoisha: 0,
  });
  expect((await f.request(a.member, 'GET', '/billing/overview')).statusCode).toBe(403);
});
fixture('GET /billing/usage', async () => {
  const { a, b } = await pair();
  await f.admin.pool.query(
    "insert into usage_events(id,store_id,unit,quantity,source,reference,period_start) select gen_random_uuid(),$1,'ai_conversation',1,'allowance',$2,(current_period_start at time zone 'UTC')::date from subscriptions where store_id=$1",
    [a.id, `photo:${randomUUID()}:0`],
  );
  const used = (shop: Shop) =>
    success(shop, 'GET', '/billing/usage', 200).then(
      (response) =>
        response.json().breakdown.find((row: { type: string }) => row.type === 'photo')
          .used as number,
    );
  expect(await used(a)).toBe(1);
  expect(await used(b)).toBe(0);
  expect((await f.request(a.member, 'GET', '/billing/usage')).statusCode).toBe(403);
});
async function invoice(shop: Shop, number: string): Promise<string> {
  const id = randomUUID();
  await f.admin.pool.query(
    `insert into invoices (id,store_id,number,financial_year,lines,bill_to,subtotal_poisha,
       vat_rate_basis_points,vat_poisha,total_poisha,status,paid_at)
     values($1,$2,$3,'2026-27',$4,$5,10000,1500,1500,11500,'paid',now())`,
    [
      id,
      shop.id,
      number,
      JSON.stringify([{ name: 'প্ল্যান', amountPoisha: 10000 }]),
      JSON.stringify({ name: 'রূপা', email: null, address: null, vatBin: null }),
    ],
  );
  return id;
}
fixture('GET /billing/invoices', async () => {
  const { a, b } = await pair();
  const number = `DK-ISO-${randomUUID()}`;
  await invoice(a, number);
  const own = (await success(a, 'GET', '/billing/invoices', 200)).json();
  expect(own.invoices.map((row: { number: string }) => row.number)).toEqual([number]);
  expect((await success(b, 'GET', '/billing/invoices', 200)).json()).toEqual({
    invoices: [],
    nextCursor: null,
  });
  expect((await f.request(a.member, 'GET', '/billing/invoices')).statusCode).toBe(403);
});
fixture('GET /billing/invoices/:invoiceId', async () => {
  const { a, b } = await pair();
  const id = await invoice(a, `DK-ISO-${randomUUID()}`);
  const url = (value: string) => `/billing/invoices/${value}`;
  expect((await success(a, 'GET', url(id), 200)).json()).toMatchObject({ id, totalPoisha: 11500 });
  await hidden(b, 'GET', url, id);
  expect((await f.request(a.member, 'GET', url(id))).statusCode).toBe(403);
});
const scheduled = async (shop: Shop) =>
  (
    await f.admin.pool.query(
      'select is_cancellation_scheduled as cancelled, pending_plan_id as pending from subscriptions where store_id=$1',
      [shop.id],
    )
  ).rows[0];
fixture('POST /billing/cancel', async () => {
  const { a, b } = await pair();
  await success(a, 'POST', '/billing/cancel', 204);
  expect(await scheduled(a)).toMatchObject({ cancelled: true });
  expect(await scheduled(b)).toMatchObject({ cancelled: false });
  expect((await f.request(a.member, 'POST', '/billing/cancel')).statusCode).toBe(403);
});
fixture('POST /billing/resume', async () => {
  const { a, b } = await pair();
  await f.admin.pool.query(
    'update subscriptions set is_cancellation_scheduled=true where store_id=any($1::uuid[])',
    [[a.id, b.id]],
  );
  await success(a, 'POST', '/billing/resume', 204);
  expect(await scheduled(a)).toMatchObject({ cancelled: false });
  expect(await scheduled(b)).toMatchObject({ cancelled: true });
  expect((await f.request(a.member, 'POST', '/billing/resume')).statusCode).toBe(403);
});
fixture('POST /billing/plan-change', async () => {
  const { a, b } = await pair();
  const planId = randomUUID();
  await f.admin.pool.query(
    `insert into plans(id,code,name,monthly_price_poisha,yearly_price_poisha,limits,is_public) values($1::uuid,$1::text,'Isolation change',100,1000,'{}',true)`,
    [planId],
  );
  try {
    await success(a, 'POST', '/billing/plan-change', 200, { planCode: planId });
    expect(await scheduled(a)).toMatchObject({ pending: planId });
    expect(await scheduled(b)).toMatchObject({ pending: null });
    const missing = await f.request(a.owner, 'POST', '/billing/plan-change', {
      planCode: 'no-such-plan',
    });
    expect(missing.statusCode, missing.body).toBe(404);
    expect(
      (await f.request(a.member, 'POST', '/billing/plan-change', { planCode: planId })).statusCode,
    ).toBe(403);
  } finally {
    await f.admin.pool.query('update subscriptions set pending_plan_id=null where store_id=$1', [
      a.id,
    ]);
    await f.admin.pool.query('delete from plans where id=$1', [planId]);
  }
});
fixture('GET /billing/subscription-payment/upgrade-quote', async () => {
  const { a, b } = await pair();
  const targetId = randomUUID();
  const url = `/billing/subscription-payment/upgrade-quote?planCode=${targetId}`;
  await f.admin.pool.query(
    `insert into plans(id,code,name,monthly_price_poisha,yearly_price_poisha,limits,is_public) values($1::uuid,$1::text,'Isolation upgrade',10000000,100000000,'{}',true)`,
    [targetId],
  );
  await f.admin.pool.query(
    `update subscriptions set status='active', current_period_start=now()-interval '1 day',
       current_period_end=now()+interval '1 day' where store_id=$1`,
    [a.id],
  );
  await f.admin.pool.query("update subscriptions set status='past_due' where store_id=$1", [b.id]);
  try {
    expect((await success(a, 'GET', url, 200)).json()).toMatchObject({
      periodEnd: expect.any(String),
      amountPoisha: expect.any(Number),
    });
    await success(b, 'GET', url, 409);
    expect((await f.request(a.member, 'GET', url)).statusCode).toBe(403);
    await success(a, 'GET', `${url}&storeId=${b.id}`, 400);
  } finally {
    await f.admin.pool.query('delete from plans where id=$1', [targetId]);
  }
});
fixture('POST /billing/subscription-payment', async () => {
  const { a, b } = await pair();
  const url = '/billing/subscription-payment';
  await f.admin.pool.query(
    `update subscriptions
        set status='past_due', current_period_price_poisha=10000,
            current_period_start=now()-interval '1 month', current_period_end=now()-interval '1 day'
      where store_id=$1`,
    [a.id],
  );
  const gateway = { gateway: 'nagad' };
  const redirectUrl = 'https://nagad.test/subscription';
  const start = vi
    .spyOn(app.get(BillingPaymentStartService), 'start')
    .mockResolvedValue(redirectUrl);
  try {
    await success(b, 'POST', url, 409, gateway);
    expect((await f.request(a.member, 'POST', url, gateway)).statusCode).toBe(403);
    await success(a, 'POST', url, 400, { ...gateway, storeId: b.id });
    expect((await success(a, 'POST', url, 200, gateway)).json()).toEqual({ redirectUrl });
    const { rows } = await f.admin.pool.query(
      `select store_id, amount_poisha::text, gateway from payment_intents
         where store_id=any($1::uuid[]) and purpose='subscription'`,
      [[a.id, b.id]],
    );
    expect(rows).toEqual([{ store_id: a.id, amount_poisha: '11500', gateway: 'nagad' }]);
  } finally {
    start.mockRestore();
  }
});
const chosenPreferences = {
  fixNowAlertAfterMinutes: 30,
  fixNowAlertChannels: ['push'],
  digest: 'weekly',
};
fixture('GET /notifications/preferences', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/notifications/preferences', 200, chosenPreferences);
  expect((await success(a, 'GET', '/notifications/preferences', 200)).json()).toEqual(
    chosenPreferences,
  );
  expect((await success(b, 'GET', '/notifications/preferences', 200)).json().digest).toBe('daily');
});
fixture('PUT /notifications/preferences', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/notifications/preferences', 200, chosenPreferences);
  const before = await f.admin.pool.query(
    'select notification_preferences from memberships where store_id=$1',
    [b.id],
  );
  expect(before.rows.every((row) => row.notification_preferences.digest !== 'weekly')).toBe(true);
});
const digestSettingsUrl = '/notifications/whatsapp-digest';
async function selectShopAsSupportAgent(actor: Actor, shop: Shop) {
  await f.admin.pool.query(
    `insert into memberships(id, store_id, user_id, built_in_role, status)
     values(gen_random_uuid(), $1, $2, 'support_agent', 'active')`,
    [shop.id, actor.id],
  );
  const selected = await f.request(actor, 'POST', '/me/active-store', { storeId: shop.id });
  expect(selected.statusCode, selected.body).toBe(204);
}
fixture('GET /notifications/whatsapp-digest', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b]) {
    const result = await success(shop, 'GET', digestSettingsUrl, 200);
    expect(result.json()).toMatchObject({
      enabled: false,
      maskedPhone: expect.stringMatching(/^[0-9]{5}-XXX[0-9]{3}$/),
    });
    expect(result.body).not.toContain(shop.owner.phone);
  }
  await selectShopAsSupportAgent(b.owner, a);
  const otherOwner = await f.request(b.owner, 'GET', digestSettingsUrl);
  expect(otherOwner.statusCode, otherOwner.body).toBe(403);
});
fixture('PUT /notifications/whatsapp-digest', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b]) {
    await f.admin.pool.query(
      `update memberships set notification_preferences =
         notification_preferences || jsonb_build_object('whatsappDigestConsent', $2::text)
       where id = $1`,
      [shop.ownerMembership, shop.id],
    );
  }
  const readConsent = async (shop: Shop) => {
    const { rows } = await f.admin.pool.query<{ consent: string | null }>(
      `select notification_preferences ->> 'whatsappDigestConsent' as consent
       from memberships where id = $1`,
      [shop.ownerMembership],
    );
    return rows[0]?.consent;
  };
  const optOut = { enabled: false };
  await selectShopAsSupportAgent(b.owner, a);
  const otherOwner = await f.request(b.owner, 'PUT', digestSettingsUrl, optOut);
  expect(otherOwner.statusCode, otherOwner.body).toBe(403);
  expect(await readConsent(a)).toBe(a.id);
  expect((await success(a, 'PUT', digestSettingsUrl, 200, optOut)).json().enabled).toBe(false);
  expect(await readConsent(a)).toBeNull();
  expect(await readConsent(b)).toBe(b.id);
});
fixture('GET /push-subscriptions/public-key', async () => {
  const { a } = await pair();
  const { publicKey } = (await success(a, 'GET', '/push-subscriptions/public-key', 200)).json();
  expect(publicKey === null || typeof publicKey === 'string').toBe(true);
});
fixture('POST /push-subscriptions', async () => {
  const { a } = await pair();
  const body = {
    endpoint: `https://push.example/${randomUUID()}`,
    keys: { p256dh: 'k', auth: 'a' },
  };
  const first = (await success(a, 'POST', '/push-subscriptions', 201, body)).json();
  expect((await success(a, 'POST', '/push-subscriptions', 201, body)).json().id).toBe(first.id);
});
fixture('DELETE /push-subscriptions/:pushSubscriptionId', async () => {
  const { a, b } = await pair();
  const body = {
    endpoint: `https://push.example/${randomUUID()}`,
    keys: { p256dh: 'k', auth: 'a' },
  };
  const { id } = (await success(a, 'POST', '/push-subscriptions', 201, body)).json();
  await hidden(b, 'DELETE', (value) => `/push-subscriptions/${value}`, id);
  await success(a, 'DELETE', `/push-subscriptions/${id}`, 204);
});
fixture('GET /billing/ai-credit-packs', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b])
    expect((await success(shop, 'GET', '/billing/ai-credit-packs', 200)).json()).toMatchObject({
      gateways: ['nagad'],
    });
  expect((await f.request(a.member, 'GET', '/billing/ai-credit-packs')).statusCode).toBe(403);
});
fixture('POST /billing/ai-credit-quotes', async () => {
  const { a, b } = await pair();
  const body = { amountPoisha: 60_000 };
  const quote = (await success(a, 'POST', '/billing/ai-credit-quotes', 201, body)).json();
  expect(quote).toMatchObject({ credits: 1_500, totalPoisha: 60_000, vatPoisha: 0 });
  const stored = await f.admin.pool.query('select store_id from ai_credit_quotes where id=$1', [
    quote.quoteId,
  ]);
  expect(stored.rows).toEqual([{ store_id: a.id }]);
  await success(b, 'POST', '/billing/ai-credit-quotes', 201, body);
  expect((await f.request(a.member, 'POST', '/billing/ai-credit-quotes', body)).statusCode).toBe(
    403,
  );
});
async function aiCreditPurchase(shop: Shop): Promise<{ quoteId: string; purchaseId: string }> {
  const quote = (
    await success(shop, 'POST', '/billing/ai-credit-quotes', 201, { packId: 'pack-1000' })
  ).json();
  const intentId = randomUUID();
  const purchaseId = randomUUID();
  await f.admin.pool.query(
    `insert into payment_intents (id,store_id,flow,purpose,gateway,amount_poisha,merchant_reference,expires_at,status)
     values($1,$2,'billing','ai_top_up','nagad',$3,$4,now() + interval '30 minutes','pending')`,
    [intentId, shop.id, quote.totalPoisha, `DK-${randomUUID()}`],
  );
  await f.admin.pool.query(
    `insert into ai_credit_purchases (id,store_id,quote_id,payment_intent_id,gateway,credits,total_poisha,redirect_url)
     values($1,$2,$3,$4,'nagad',$5,$6,'https://nagad.test/pay')`,
    [purchaseId, shop.id, quote.quoteId, intentId, quote.credits, quote.totalPoisha],
  );
  return { quoteId: quote.quoteId, purchaseId };
}
fixture('POST /billing/ai-credit-purchases', async () => {
  const { a, b } = await pair();
  const { quoteId } = await aiCreditPurchase(a);
  const payload = (value: string) => ({ quoteId: value, gateway: 'nagad' });
  await hidden(b, 'POST', () => '/billing/ai-credit-purchases', quoteId, payload);
  const again = await success(a, 'POST', '/billing/ai-credit-purchases', 201, payload(quoteId));
  expect(again.json()).toMatchObject({ status: 'pending', credits: 1_000 });
  expect(
    (await f.request(a.member, 'POST', '/billing/ai-credit-purchases', payload(quoteId)))
      .statusCode,
  ).toBe(403);
});
fixture('GET /billing/ai-credit-purchases/:id', async () => {
  const { a, b } = await pair();
  const { purchaseId } = await aiCreditPurchase(a);
  const url = (value: string) => `/billing/ai-credit-purchases/${value}`;
  expect((await success(a, 'GET', url(purchaseId), 200)).json()).toMatchObject({
    id: purchaseId,
    status: 'pending',
  });
  await hidden(b, 'GET', url, purchaseId);
  expect((await f.request(a.member, 'GET', url(purchaseId))).statusCode).toBe(403);
});
fixture('GET /wallets', async () => {
  const { a, b } = await pair();
  await smsCredits(a, 120);
  expect((await success(a, 'GET', '/wallets', 200)).json()).toEqual({
    smsCredits: 120,
    whatsappPoisha: 0,
  });
  expect((await success(b, 'GET', '/wallets', 200)).json()).toEqual({
    smsCredits: 0,
    whatsappPoisha: 0,
  });
  expect((await f.request(a.member, 'GET', '/wallets')).statusCode).toBe(403);
});
const documentInput = { contentType: 'application/pdf', sizeBytes: 4 };
async function uploadedSmsDocument(shop: Shop) {
  const issued = (
    await success(shop, 'POST', '/sms-sender-ids/documents/upload-url', 200, documentInput)
  ).json();
  const response = await fetch(issued.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': documentInput.contentType },
    body: new Uint8Array([37, 80, 68, 70]),
  });
  expect(response.status).toBe(200);
  return { ...documentInput, fileId: issued.fileId as string };
}
async function confirmedSmsDocument(shop: Shop) {
  const document = await uploadedSmsDocument(shop);
  await success(shop, 'POST', '/sms-sender-ids/documents/confirm', 201, document);
  return document.fileId;
}
async function smsSenderInput(shop: Shop) {
  return {
    senderName: 'Rina Shop',
    tradeLicenceFileId: await confirmedSmsDocument(shop),
    nidFileId: await confirmedSmsDocument(shop),
  };
}
async function smsSender(shop: Shop, status: 'requested' | 'approved' = 'requested') {
  const input = await smsSenderInput(shop);
  const response = await withSmsAvailable(() =>
    success(shop, 'POST', '/sms-sender-ids', 201, input),
  );
  const id = response.json().id as string;
  if (status === 'approved')
    await f.admin.pool.query("update sms_sender_ids set status='approved' where id=$1", [id]);
  return id;
}
const metaConnect = '/channel-connections/meta';
const pageSelection = { kind: 'facebook_page', externalAccountId: '1001001' };
const instagramSelection = { kind: 'instagram', externalAccountId: '1002001' };

async function metaSelection(shop: Shop) {
  const result = await success(shop, 'POST', metaAccounts, 201, await metaGrant(shop));
  return result.json().selectionId as string;
}

async function expectSavedMetaCredential(shop: Shop, id: string, kind: string) {
  const {
    rows: [row],
  } = await f.admin.pool.query(
    'select store_id, kind, status, access_token_ciphertext, key_version from channel_connections where id=$1',
    [id],
  );
  expect(row).toMatchObject({ store_id: shop.id, kind, status: 'active' });
  const plaintext = app
    .get(EnvelopeEncryption)
    .decrypt(
      { owner: 'store', storeId: shop.id, purpose: 'channel-access-token' },
      { ciphertext: row.access_token_ciphertext, keyVersion: row.key_version },
    );
  expect(plaintext.toString()).toBe('fake-rina-page-credential');
  plaintext.fill(0);
}

function metaSubscriptionDriver() {
  return app.get<{ subscribePage(pageId: string, token: string): Promise<void> }>(
    META_CHANNEL_DRIVER,
  );
}

async function expectRetryAfterSubscriptionFailure(shop: Shop) {
  const selectionId = await metaSelection(shop);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let subscriptionPending = false;
  const subscription = vi
    .spyOn(metaSubscriptionDriver(), 'subscribePage')
    .mockImplementation(async (id) => {
      if (id === pageSelection.externalAccountId) throw new Error('Temporary test failure');
      subscriptionPending = true;
      await pending;
      subscriptionPending = false;
    });
  try {
    const response = await f.request(shop.owner, 'POST', metaConnect, {
      selectionId,
      accounts: [pageSelection, { kind: 'facebook_page', externalAccountId: '1001002' }],
    });
    expect(response.statusCode).toBe(500);
    expect(subscriptionPending).toBe(false);
    // Meta may have accepted the Page before the failure, so the reconciliation keeps a record.
    expect(await pendingSubscriptions(shop)).toEqual([pageSelection.externalAccountId]);
  } finally {
    release();
    subscription.mockRestore();
  }
  await success(shop, 'POST', metaConnect, 201, { selectionId, accounts: [pageSelection] });
  expect(await pendingSubscriptions(shop)).toEqual([]);
}

async function pendingSubscriptions(shop: Shop) {
  const { rows } = await f.admin.pool.query<{ page_external_id: string }>(
    'select page_external_id from meta_page_subscriptions where store_id=$1 order by 1',
    [shop.id],
  );
  return rows.map((row) => row.page_external_id);
}

async function expectGrantConsumedAfterCacheFailure(shop: Shop) {
  const selectionId = await metaSelection(shop);
  const key = await metaCacheKey(shop, shop.owner, 'selection', selectionId);
  const cache = app.get(ValkeyClient).connection;
  const deletion = vi.spyOn(cache, 'del').mockRejectedValueOnce(new Error('Test cache failure'));
  try {
    const response = await f.request(shop.owner, 'POST', metaConnect, {
      selectionId,
      accounts: [{ kind: 'facebook_page', externalAccountId: '1001002' }],
    });
    expect(response.statusCode).toBe(500);
  } finally {
    deletion.mockRestore();
  }
  try {
    const list = await success(shop, 'GET', '/channel-connections', 200);
    expect(list.json().items).toContainEqual(
      expect.objectContaining({ externalAccountId: '1001002' }),
    );
    const replay = await f.request(shop.owner, 'POST', metaConnect, {
      selectionId,
      accounts: [pageSelection],
    });
    expect(replay.json().error.code).toBe('META_SELECTION_IN_PROGRESS');
  } finally {
    await cache.del(key, `${key}:claimed`);
  }
}

async function rejectMetaConflict(shop: Shop, accounts: (typeof pageSelection)[]) {
  const selectionId = await metaSelection(shop);
  const input = { selectionId, accounts };
  const subscription = vi.spyOn(metaSubscriptionDriver(), 'subscribePage');
  try {
    const denied = await f.request(shop.owner, 'POST', metaConnect, input);
    expect(denied.statusCode).toBe(409);
    expect(denied.json().error.code).toBe('META_ACCOUNT_ALREADY_CONNECTED');
    expect(subscription).not.toHaveBeenCalled();
    expect((await f.request(shop.owner, 'POST', metaConnect, input)).statusCode).toBe(404);
    return { selectionId, denied };
  } finally {
    subscription.mockRestore();
  }
}

const whatsappSignup = {
  code: 'dakly-local-whatsapp-code',
  wabaId: '2001001',
  phoneNumberId: '2002001',
  coexistence: false,
};

fixture('GET /channel-connections/meta/whatsapp/configuration', async () => {
  const { a } = await pair();
  expect(
    (await success(a, 'GET', '/channel-connections/meta/whatsapp/configuration', 200)).json(),
  ).toEqual({ appId: 'fake-app', configId: 'fake-whatsapp-config' });
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    a.membership,
  ]);
  const denied = await f.request(
    a.member,
    'GET',
    '/channel-connections/meta/whatsapp/configuration',
  );
  expect(denied.statusCode).toBe(403);
});

fixture('POST /channel-connections/meta/whatsapp', async () => {
  const { a, b } = await pair();
  const path = '/channel-connections/meta/whatsapp';
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    a.membership,
  ]);
  expect((await f.request(a.member, 'POST', path, whatsappSignup)).statusCode).toBe(403);
  const wrongNumber = await f.request(a.owner, 'POST', path, {
    ...whatsappSignup,
    phoneNumberId: '999',
  });
  expect(wrongNumber.statusCode).toBe(400);
  expect(wrongNumber.json().error.code).toBe('WHATSAPP_NUMBER_UNAVAILABLE');

  const { id } = (await success(a, 'POST', path, 201, whatsappSignup)).json();
  const saved = await f.admin.pool.query(
    'select store_id, kind, external_account_id, status, access_token_ciphertext from channel_connections where id=$1',
    [id],
  );
  expect(saved.rows).toEqual([
    {
      store_id: a.id,
      kind: 'whatsapp',
      external_account_id: '2002001',
      status: 'active',
      access_token_ciphertext: expect.any(Buffer),
    },
  ]);
  expect(saved.rows[0].access_token_ciphertext.toString()).not.toContain(
    'fake-whatsapp-business-credential',
  );

  // The same number cannot be held by a second store.
  const foreign = await f.request(b.owner, 'POST', path, whatsappSignup);
  expect(foreign.statusCode).toBe(409);
  expect(foreign.json().error.code).toBe('META_ACCOUNT_ALREADY_CONNECTED');
  expect((await success(b, 'GET', '/channel-connections', 200)).json()).toEqual({
    items: [],
    nextCursor: null,
  });
});

const templatePath = '/whatsapp-templates';
// Each fixture needs its own name: the fake Meta account keeps its templates between fixtures.
function eidTemplate() {
  return {
    name: `eid_${randomUUID().slice(0, 8).replaceAll('-', '')}`,
    language: 'bn',
    category: 'marketing',
    body: 'ঈদ মোবারক {{1}}! আজ সব পণ্যে ছাড়।',
    bodyExamples: ['রিনা'],
    footer: null,
    buttons: [],
  };
}

// The same number cannot stay connected to two stores, and other fixtures connect it too.
async function connectWhatsApp(shop: Shop) {
  await f.admin.pool.query(
    "update channel_connections set status = 'disconnected' where kind = 'whatsapp' and status <> 'disconnected'",
  );
  await success(shop, 'POST', '/channel-connections/meta/whatsapp', 201, whatsappSignup);
}

async function releaseWhatsApp() {
  await f.admin.pool.query(
    "update channel_connections set status = 'disconnected' where kind = 'whatsapp'",
  );
}

async function denyMarketer(shop: Shop, method: 'GET' | 'POST', url: string, payload?: object) {
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    shop.membership,
  ]);
  expect((await f.request(shop.member, method, url, payload)).statusCode).toBe(403);
}

fixture('GET /whatsapp-templates', async () => {
  const { a, b } = await pair();
  const template = eidTemplate();
  await connectWhatsApp(a);
  await success(a, 'POST', templatePath, 201, template);
  const own = await success(a, 'GET', templatePath, 200);
  expect(own.json().items).toMatchObject([{ name: template.name, status: 'pending' }]);
  expect((await success(b, 'GET', templatePath, 200)).json()).toEqual({ items: [] });
  expect((await success(a, 'GET', `${templatePath}?status=approved`, 200)).json().items).toEqual(
    [],
  );
  await success(a, 'GET', `${templatePath}?storeId=${b.id}`, 400);
  await denyMarketer(a, 'GET', templatePath);
  await releaseWhatsApp();
});

fixture('POST /whatsapp-templates', async () => {
  const { a, b } = await pair();
  const template = eidTemplate();
  await success(b, 'POST', templatePath, 409, template);
  await connectWhatsApp(a);
  const result = await success(a, 'POST', templatePath, 201, template);
  expect(await f.row('whatsapp_templates', result.json().id)).toMatchObject({
    store_id: a.id,
    name: template.name,
    status: 'pending',
  });
  await success(a, 'POST', templatePath, 409, template);
  await success(a, 'POST', templatePath, 400, { ...template, storeId: b.id });
  await success(a, 'POST', templatePath, 400, { ...template, bodyExamples: [] });
  await denyMarketer(a, 'POST', templatePath, template);
  await releaseWhatsApp();
});

fixture('PUT /whatsapp-templates/:templateId', async () => {
  const { a, b } = await pair();
  const template = eidTemplate();
  const fix = {
    category: 'marketing',
    body: 'ঈদ মোবারক {{1}}! আজকের অফার দেখুন।',
    bodyExamples: ['রিনা'],
    footer: null,
    buttons: [],
  };
  await connectWhatsApp(a);
  const { id } = (
    await success(a, 'POST', templatePath, 201, {
      ...template,
      name: `reject_${template.name}`,
    })
  ).json();
  await success(a, 'PUT', `${templatePath}/${id}`, 409, fix);
  await success(a, 'POST', `${templatePath}/sync`, 200);
  await hidden(
    b,
    'PUT',
    (templateId) => `${templatePath}/${templateId}`,
    id,
    () => fix,
  );
  await success(a, 'PUT', `${templatePath}/${id}`, 400, { ...fix, storeId: b.id });
  const fixed = await success(a, 'PUT', `${templatePath}/${id}`, 200, fix);
  expect(fixed.json()).toMatchObject({ status: 'pending', rejectionReason: null });
  expect(await f.row('whatsapp_templates', id)).toMatchObject({
    store_id: a.id,
    status: 'pending',
  });
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    a.membership,
  ]);
  expect((await f.request(a.member, 'PUT', `${templatePath}/${id}`, fix)).statusCode).toBe(403);
  await releaseWhatsApp();
});

fixture('POST /whatsapp-templates/header-image/upload-url', async () => {
  const { b } = await pair();
  const picture = { contentType: 'image/png', sizeBytes: 1024 };
  const path = `${templatePath}/header-image/upload-url`;
  const issued = (await success(b, 'POST', path, 200, picture)).json();
  expect(new URL(issued.uploadUrl).pathname).toBe(
    `/dakly-local/stores/${b.id}/whatsapp_template_headers/${issued.fileId}`,
  );
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    b.membership,
  ]);
  expect((await f.request(b.member, 'POST', path, picture)).statusCode).toBe(403);
  expect(
    (await f.request(b.owner, 'POST', path, { ...picture, contentType: 'image/webp' })).statusCode,
  ).toBe(400);
});

fixture('POST /whatsapp-templates/sync', async () => {
  const { a, b } = await pair();
  const template = eidTemplate();
  await success(b, 'POST', `${templatePath}/sync`, 409);
  await connectWhatsApp(a);
  await success(a, 'POST', templatePath, 201, template);
  const synced = await success(a, 'POST', `${templatePath}/sync`, 200);
  // The fake Meta account lists every fixture's templates, so look for this one.
  expect(synced.json().items).toContainEqual(
    expect.objectContaining({ name: template.name, status: 'approved' }),
  );
  expect((await success(b, 'GET', templatePath, 200)).json()).toEqual({ items: [] });
  await denyMarketer(a, 'POST', `${templatePath}/sync`);
  await releaseWhatsApp();
});

fixture('POST /channel-connections/meta', async () => {
  const { a, b } = await pair();
  const selectionId = await metaSelection(a);
  const input = { selectionId, accounts: [pageSelection, instagramSelection] };
  const foreign = await f.request(b.owner, 'POST', metaConnect, input);
  const other = await f.request(await secondShopSession(a), 'POST', metaConnect, input);
  expect([foreign.statusCode, other.statusCode]).toEqual([404, 404]);
  expect(foreign.json()).toEqual(other.json());
  await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
    a.membership,
  ]);
  expect((await f.request(a.member, 'POST', metaConnect, input)).statusCode).toBe(403);

  const submissions = await Promise.all([
    f.request(a.owner, 'POST', metaConnect, input),
    f.request(a.owner, 'POST', metaConnect, input),
  ]);
  expect(submissions.filter((response) => response.statusCode === 201)).toHaveLength(1);
  const connected = submissions.find((response) => response.statusCode === 201)!;
  const replay = submissions.find((response) => response.statusCode !== 201)!;
  expect(['META_SELECTION_NOT_FOUND', 'META_SELECTION_IN_PROGRESS']).toContain(
    replay.json().error.code,
  );
  const { ids } = connected.json();
  expect(ids).toHaveLength(2);
  expect(await pendingSubscriptions(a)).toEqual([]);
  await expectSavedMetaCredential(a, ids[0], 'facebook_page');
  await expectSavedMetaCredential(a, ids[1], 'instagram');
  const linked = await f.admin.pool.query(
    'select kind, linked_page_external_id from channel_connections where id = any($1::uuid[]) order by kind',
    [ids],
  );
  expect(linked.rows).toEqual([
    { kind: 'facebook_page', linked_page_external_id: null },
    { kind: 'instagram', linked_page_external_id: pageSelection.externalAccountId },
  ]);
  expect((await f.request(a.owner, 'POST', metaConnect, input)).statusCode).toBe(404);

  await rejectMetaConflict(b, [pageSelection]);
  const { selectionId: bSelection, denied: conflict } = await rejectMetaConflict(b, [
    { kind: 'facebook_page', externalAccountId: '1001002' },
    instagramSelection,
  ]);
  expect((await success(b, 'GET', '/channel-connections', 200)).json()).toEqual({
    items: [],
    nextCursor: null,
  });
  const events = await f.admin.pool.query(
    'select payload from outbox_events where store_id=$1 and type=$2',
    [a.id, 'channel.connected'],
  );
  expect(events.rows).toHaveLength(2);
  expect(events.rows).toEqual(
    expect.arrayContaining(ids.map((id: string) => ({ payload: { channelConnectionId: id } }))),
  );
  for (const value of [
    selectionId,
    bSelection,
    'fake-meta-user-credential',
    'fake-rina-page-credential',
  ]) {
    expect(connected.body).not.toContain(value);
    expect(conflict.body).not.toContain(value);
    expect(logs.contents()).not.toContain(value);
  }
  await expectRetryAfterSubscriptionFailure(a);
  await expectGrantConsumedAfterCacheFailure(a);
});

async function seedChannel(shop: Shop, kind: 'facebook_page' | 'instagram' = 'facebook_page') {
  const id = randomUUID();
  await f.admin.pool.query(
    `insert into channel_connections(id,store_id,kind,external_account_id,display_name,access_token_ciphertext,key_version)
     values($1::uuid,$2,$4,$1::uuid::text,'রিনার দোকান',$3,1)`,
    [id, shop.id, Buffer.from('encrypted-page-credential'), kind],
  );
  return id;
}

async function seedPostPhoto(shop: Shop, contentType = 'image/jpeg') {
  const id = randomUUID();
  await f.admin.pool.query(
    `insert into files(id,store_id,purpose,object_key,content_type,size_bytes,status)
     values($1::uuid,$2,'post_media',$1::text,$3,1024,'ready')`,
    [id, shop.id, contentType],
  );
  return id;
}

async function postDraft(
  shop: Shop,
  channelConnectionId: string,
  captionOverride: string | null = '',
) {
  const result = await f.request(
    shop.owner,
    'POST',
    '/posts',
    { caption: 'নতুন পাঞ্জাবি', targets: [{ channelConnectionId, captionOverride }] },
    { 'idempotency-key': randomUUID() },
  );
  expect(result.statusCode, result.body).toBe(201);
  expect(result.json().targets[0]).toMatchObject({ channelConnectionId, captionOverride });
  return result.json().id as string;
}

fixture('POST /posts', async () => {
  const { a, b } = await pair();
  const channel = await seedChannel(a);
  const id = await postDraft(a, channel);
  expect(await f.row('posts', id)).toMatchObject({ store_id: a.id });
  for (const channelConnectionId of [channel, randomUUID()]) {
    const result = await f.request(
      b.owner,
      'POST',
      '/posts',
      { caption: 'নতুন পাঞ্জাবি', targets: [{ channelConnectionId, captionOverride: null }] },
      { 'idempotency-key': randomUUID() },
    );
    expect(result.statusCode, result.body).toBe(404);
    expect(result.json().error.code).toBe('POST_CONNECTION_NOT_FOUND');
  }
});

fixture('GET /posts', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b]) {
    const id = await postDraft(shop, await seedChannel(shop));
    expect(
      (await success(shop, 'GET', '/posts', 200)).json().items.map((row: { id: string }) => row.id),
    ).toEqual([id]);
  }
  expect((await success(a, 'GET', '/posts', 200)).json().items).toHaveLength(1);
  await f.admin.pool.query("update memberships set built_in_role = 'marketer' where id=$1", [
    a.membership,
  ]);
  const privateList = await f.request(a.member, 'GET', '/posts');
  expect(privateList.statusCode, privateList.body).toBe(200);
  expect(privateList.json().items).toEqual([]);
  expect((await f.request(a.member, 'GET', '/posts?drafts=team')).statusCode).toBe(403);
  expect((await success(a, 'GET', '/posts?drafts=team', 200)).json().items).toHaveLength(1);
});

fixture('GET /posts/:postId', async () => {
  const { a, b } = await pair();
  const id = await postDraft(a, await seedChannel(a));
  const own = await success(a, 'GET', `/posts/${id}`, 200);
  expect(own.json()).toMatchObject({ id, targets: [{ captionOverride: '' }] });
  await hidden(b, 'GET', (value) => `/posts/${value}`, id);
});

for (const method of ['PATCH', 'DELETE'] as const) {
  fixture(`${method} /posts/:postId`, async () => {
    const { a, b } = await pair();
    const own = await postDraft(b, await seedChannel(b));
    const foreign = await postDraft(a, await seedChannel(a));
    const payload = method === 'PATCH' ? { caption: 'ঈদের পাঞ্জাবি' } : undefined;
    await success(b, method, `/posts/${own}`, method === 'PATCH' ? 200 : 204, payload);
    const changed = await f.row('posts', own);
    if (method === 'PATCH') expect(changed.caption).toBe(payload?.caption);
    else expect(changed.deleted_at).toBeTruthy();
    const before = await f.row('posts', foreign);
    await hidden(
      b,
      method,
      (id) => `/posts/${id}`,
      foreign,
      () => payload!,
    );
    expect(await f.row('posts', foreign)).toEqual(before);
  });
}

async function aiPostDraft(shop: Shop, actor = shop.owner) {
  const channelConnectionId = await seedChannel(shop);
  const draft = await f.request(
    actor,
    'POST',
    '/posts',
    {
      caption: 'ঈদের পাঞ্জাবি',
      isAiWritten: true,
      targets: [{ channelConnectionId, captionOverride: null }],
    },
    { 'idempotency-key': randomUUID() },
  );
  expect(draft.statusCode, draft.body).toBe(201);
  return draft.json().id as string;
}

fixture('POST /posts/:postId/approve', async () => {
  const { a, b } = await pair();
  const foreign = await aiPostDraft(a);
  const own = await aiPostDraft(b);
  const url = `/posts/${own}/approve`;
  const approved = await success(b, 'POST', url, 200);
  expect(approved.json()).toMatchObject({ id: own, approvedByUserId: b.owner.id });
  const before = await f.row('posts', foreign);
  await hidden(b, 'POST', (id) => `/posts/${id}/approve`, foreign);
  expect(await f.row('posts', foreign)).toEqual(before);
});

fixture('POST /posts/:postId/duplicate', async () => {
  const { a, b } = await pair();
  const channel = await seedChannel(b);
  const own = await postDraft(b, channel, 'ঈদ অফার');
  const foreign = await postDraft(a, await seedChannel(a));
  const copy = await success(b, 'POST', `/posts/${own}/duplicate`, 201);
  expect(copy.json().id).not.toBe(own);
  expect(copy.json()).toMatchObject({
    caption: 'নতুন পাঞ্জাবি',
    createdByUserId: b.owner.id,
    targets: [{ channelConnectionId: channel, captionOverride: 'ঈদ অফার', status: 'draft' }],
  });
  expect(await f.row('posts', copy.json().id)).toMatchObject({ store_id: b.id });
  const before = await f.admin.pool.query('select count(*) from posts');
  await hidden(b, 'POST', (id) => `/posts/${id}/duplicate`, foreign);
  expect(await f.admin.pool.query('select count(*) from posts')).toEqual(before);
});

fixture('POST /posts/:postId/schedule', async () => {
  const { a, b } = await pair();
  const own = await aiPostDraft(a);
  const foreign = await aiPostDraft(b);
  const scheduledFor = '2099-11-20T20:30:00+06:00';
  const response = await success(a, 'POST', `/posts/${own}/schedule`, 200, { scheduledFor });
  const target = response.json().targets[0];
  expect(response.json()).toMatchObject({ id: own, approvedByUserId: a.owner.id });
  expect(target).toMatchObject({ status: 'scheduled', scheduledFor: '2099-11-20T14:30:00.000Z' });
  const scheduled = await f.admin.pool.query(
    "select payload from outbox_events where store_id=$1 and type='post.scheduled'",
    [a.id],
  );
  expect(scheduled.rows).toEqual([
    {
      payload: { postId: own, postTargetId: target.id, scheduledFor: target.scheduledFor },
    },
  ]);
  const before = await f.row('posts', foreign);
  await hidden(
    a,
    'POST',
    (id) => `/posts/${id}/schedule`,
    foreign,
    () => ({ scheduledFor }),
  );
  expect(await f.row('posts', foreign)).toEqual(before);
});

fixture('POST /posts/:postId/reschedule', async () => {
  const { a, b } = await pair();
  const own = await aiPostDraft(a);
  const foreign = await aiPostDraft(b);
  await success(a, 'POST', `/posts/${own}/schedule`, 200, {
    scheduledFor: '2099-11-20T20:30:00+06:00',
  });
  const moved = await success(a, 'POST', `/posts/${own}/reschedule`, 200, {
    scheduledFor: '2099-11-21T20:30:00+06:00',
  });
  expect(moved.json().targets[0]).toMatchObject({
    status: 'scheduled',
    scheduledFor: '2099-11-21T14:30:00.000Z',
  });
  const before = await f.row('posts', foreign);
  await hidden(
    a,
    'POST',
    (id) => `/posts/${id}/reschedule`,
    foreign,
    () => ({ scheduledFor: '2099-11-22T20:30:00+06:00' }),
  );
  expect(await f.row('posts', foreign)).toEqual(before);
});

fixture('GET /posts/queue-slots', async () => {
  const { a, b } = await pair();
  const own = await seedChannel(b);
  const foreign = await seedChannel(a);
  const result = await success(b, 'GET', `/posts/queue-slots?channelConnectionId=${own}`, 200);
  expect(result.json()).toMatchObject({
    channelConnectionId: own,
    timeZone: 'Asia/Dhaka',
    slots: expect.arrayContaining([{ weekday: 5, time: '20:30' }]),
  });
  await hidden(b, 'GET', (id) => `/posts/queue-slots?channelConnectionId=${id}`, foreign);
});

fixture('GET /posts/queue-slots/recommended', async () => {
  const { a, b } = await pair();
  for (const shop of [a, b]) {
    const result = await success(shop, 'GET', '/posts/queue-slots/recommended', 200);
    // Neither shop has orders, so a shop never sees another shop's busy hours.
    expect(result.json()).toMatchObject({ basis: 'default' });
    expect(result.json().slots).toHaveLength(14);
  }
  expect((await f.request(a.member, 'GET', '/posts/queue-slots/recommended')).statusCode).toBe(403);
});

fixture('PUT /posts/queue-slots', async () => {
  const { a, b } = await pair();
  const own = await seedChannel(b);
  const foreign = await seedChannel(a);
  const slots = [{ weekday: 5, time: '19:30' }];
  const saved = await success(b, 'PUT', '/posts/queue-slots', 200, {
    channelConnectionId: own,
    slots,
  });
  expect(saved.json()).toMatchObject({ channelConnectionId: own, slots });
  const reloaded = await success(b, 'GET', `/posts/queue-slots?channelConnectionId=${own}`, 200);
  expect(reloaded.json()).toEqual(saved.json());
  const before = await f.row('channel_connections', foreign);
  await hidden(
    b,
    'PUT',
    () => '/posts/queue-slots',
    foreign,
    (id) => ({
      channelConnectionId: id,
      slots,
    }),
  );
  expect(await f.row('channel_connections', foreign)).toEqual(before);
  const audit = await f.admin.pool.query(
    'select action from audit_log where store_id=$1 and entity_id=$2',
    [b.id, own],
  );
  expect(audit.rows).toEqual([{ action: 'post.slots_saved' }]);
});

const websiteSettings = {
  allowedDomains: ['shop.example.com'],
  widget: { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' },
};

fixture('POST /website-channel', async () => {
  const { a, b } = await pair();
  const own = (await success(a, 'POST', '/website-channel', 201, websiteSettings)).json();
  expect(own.siteKey).toMatch(/^dk_site_/);
  expect((await success(b, 'GET', '/website-channel', 200)).json()).toEqual({ channel: null });
  await success(a, 'POST', '/website-channel', 409, websiteSettings);
});

fixture('GET /website-channel', async () => {
  const { a, b } = await pair();
  await success(a, 'POST', '/website-channel', 201, websiteSettings);
  const own = (await success(a, 'GET', '/website-channel', 200)).json().channel;
  expect(own.allowedDomains).toEqual(['shop.example.com']);
  expect(own.siteKey).toBeUndefined();
  expect((await success(b, 'GET', '/website-channel', 200)).json()).toEqual({ channel: null });
});

fixture('PATCH /website-channel', async () => {
  const { a, b } = await pair();
  await success(a, 'POST', '/website-channel', 201, websiteSettings);
  await success(b, 'POST', '/website-channel', 201, websiteSettings);
  const changed = { ...websiteSettings, allowedDomains: ['b.example.com'] };
  await success(b, 'PATCH', '/website-channel', 200, changed);
  expect((await success(a, 'GET', '/website-channel', 200)).json().channel.allowedDomains).toEqual([
    'shop.example.com',
  ]);
  expect((await success(b, 'GET', '/website-channel', 200)).json().channel.allowedDomains).toEqual([
    'b.example.com',
  ]);
});

fixture('POST /website-channel/rotate-key', async () => {
  const { a, b } = await pair();
  const first = (await success(a, 'POST', '/website-channel', 201, websiteSettings)).json();
  await success(b, 'POST', '/website-channel', 201, websiteSettings);
  const rotated = (await success(b, 'POST', '/website-channel/rotate-key', 200)).json();
  expect(rotated.siteKey).not.toBe(first.siteKey);
  const channels = app.get(WebsiteChannelService);
  expect(await channels.resolveSiteKey(first.siteKey)).toMatchObject({ storeId: a.id });
  expect(await channels.resolveSiteKey(rotated.siteKey)).toMatchObject({ storeId: b.id });
});

fixture('GET /channel-connections', async () => {
  const { a, b } = await pair();
  await seedChannel(a);
  const own = await seedChannel(b);
  const result = await success(b, 'GET', '/channel-connections', 200);
  expect(result.json()).toEqual({
    nextCursor: null,
    items: [
      {
        id: own,
        kind: 'facebook_page',
        displayName: 'রিনার দোকান',
        externalAccountId: own,
        status: 'active',
        tokenExpiresAt: null,
        connectedAt: expect.any(String),
        disconnectedAt: null,
        isAiLive: false,
        followerCount: null,
        whatsapp: null,
      },
    ],
  });
  const second = await seedChannel(b);
  const firstPage = await success(b, 'GET', '/channel-connections?limit=1', 200);
  const { items, nextCursor } = firstPage.json();
  expect(items.map(({ id }: { id: string }) => id)).toEqual([nextCursor]);
  const nextPage = await success(
    b,
    'GET',
    `/channel-connections?limit=1&cursor=${nextCursor}`,
    200,
  );
  expect(nextPage.json().nextCursor).toBeNull();
  expect([nextCursor, nextPage.json().items[0].id].sort()).toEqual([own, second].sort());
  expect((await f.request(b.member, 'GET', '/channel-connections')).statusCode).toBe(403);
});

fixture('DELETE /channel-connections/:channelConnectionId', async () => {
  const { a, b } = await pair();
  const foreign = await seedChannel(a);
  const own = await seedChannel(b);
  const url = (id: string) => `/channel-connections/${id}`;
  const conversation = randomUUID();
  await f.admin.pool.query(
    `insert into conversations(id,store_id,contact_id,channel_connection_id,channel)
     values($2,$1,$4,$3,'messenger')`,
    [b.id, conversation, own, await contact(b)],
  );
  await hidden(b, 'DELETE', url, foreign);
  expect((await f.request(b.member, 'DELETE', url(own))).statusCode).toBe(403);
  await success(b, 'DELETE', url(own), 204);
  expect(await f.row('conversations', conversation)).toMatchObject({ channel_connection_id: own });
  expect(await f.row('channel_connections', foreign)).toMatchObject({ status: 'active' });
  expect(await f.row('channel_connections', own)).toMatchObject({
    status: 'disconnected',
    access_token_ciphertext: null,
    key_version: null,
  });
  const events = await f.admin.pool.query(
    'select payload from outbox_events where store_id=$1 and type=$2',
    [b.id, 'channel.disconnected'],
  );
  expect(events.rows).toEqual([{ payload: { channelConnectionId: own } }]);
});

async function seedConversation(shop: Shop) {
  const id = randomUUID();
  await f.admin.pool.query(
    "insert into conversations(id,store_id,contact_id,channel_connection_id,channel) values($1,$2,$3,$4,'messenger')",
    [id, shop.id, await contact(shop), await seedChannel(shop)],
  );
  return id;
}

async function enableChats(shop: Shop) {
  await success(shop, 'PATCH', '/store/extensions', 200, { extensions: ['chats'] });
}

fixture('GET /conversations/counts', async () => {
  const { a, b } = await pair();
  await seedConversation(a);
  await seedConversation(a);
  await seedConversation(b);
  expect((await f.request(b.owner, 'GET', '/conversations/counts')).statusCode).toBe(403);
  await enableChats(b);
  expect((await success(b, 'GET', '/conversations/counts', 200)).json()).toEqual({
    all: 1,
    mine: 0,
    unassigned: 1,
    unreplied: 0,
    ai_handling: 1,
    order_request: 0,
    not_customers: 0,
    spam: 0,
    unread: 0,
    needsYou: 0,
    snoozed: 0,
    resolved: 0,
  });
});

async function seedInquiry(shop: Shop) {
  const id = await seedConversation(shop);
  await f.admin.pool.query("update conversations set intent_tag='price' where id=$1", [id]);
  return id;
}

fixture('GET /orders/inquiries', async () => {
  const { a, b } = await pair();
  await seedInquiry(a);
  await seedInquiry(a);
  const own = await seedInquiry(b);
  await enableChats(a);
  await enableChats(b);
  const result = (await success(b, 'GET', '/orders/inquiries', 200)).json();
  expect(result.items).toEqual([expect.objectContaining({ conversationId: own })]);
  expect(result.nextCursor).toBeNull();
});

fixture('GET /orders/tab-counts', async () => {
  const { a, b } = await pair();
  await order(a);
  await order(a, 1002);
  await order(b);
  await seedInquiry(a);
  await seedInquiry(a);
  await seedInquiry(b);
  await enableChats(a);
  await enableChats(b);
  expect((await success(b, 'GET', '/orders/tab-counts', 200)).json()).toEqual({
    inquiries: 1,
    to_confirm: 1,
    on_hold: 0,
    to_pack: 0,
    with_courier: 0,
    delivered: 0,
    pending: 0,
    returned: 0,
  });
});

fixture('GET /conversations/summary', async () => {
  const { a, b } = await pair();
  for (const [shop, replies, orderNumbers] of [
    [a, 2, [1001, 1002]],
    [b, 1, [1001]],
  ] as const) {
    const conversationId = await seedConversation(shop);
    for (let index = 0; index < replies; index += 1)
      await f.admin.pool.query(
        `insert into messages(id,store_id,conversation_id,direction,author_type,kind,body,status)
         values($1,$2,$3,'out','ai','text','Ji, ache','sent')`,
        [randomUUID(), shop.id, conversationId],
      );
    for (const number of orderNumbers)
      await f.admin.pool.query(
        `insert into orders (id,store_id,number,source,created_by_type,recipient_name,
           recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,cod_amount_poisha)
         values($1,$2,$3,'messenger','user','রিনা',$4,'ধানমন্ডি','Dhaka',9000,9000)`,
        [randomUUID(), shop.id, number, shop.owner.phone],
      );
  }
  // A partly delivered order counts what was delivered, like the totals shown on orders.
  await f.admin.pool.query(
    `insert into orders (id,store_id,number,source,created_by_type,recipient_name,
       recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
       delivered_items_subtotal_poisha,cod_amount_poisha)
     values($1,$2,1002,'messenger','user','রিনা',$3,'ধানমন্ডি','Dhaka',9000,6000,9000)`,
    [randomUUID(), b.id, b.owner.phone],
  );
  expect((await f.request(b.owner, 'GET', '/conversations/summary')).statusCode).toBe(403);
  await enableChats(b);
  expect((await success(b, 'GET', '/conversations/summary', 200)).json()).toEqual({
    aiRepliesToday: 1,
    chatOrdersToday: { count: 2, totalPoisha: 15000 },
  });
});

fixture('GET /conversations/assignees', async () => {
  const { a, b } = await pair();
  expect((await f.request(b.owner, 'GET', '/conversations/assignees')).statusCode).toBe(403);
  await enableChats(b);
  const result = await success(b, 'GET', '/conversations/assignees', 200);
  const userIds = result.json().map((assignee: { userId: string }) => assignee.userId);
  expect(userIds).toContain(b.owner.id);
  expect(JSON.stringify(result.json())).not.toContain(a.owner.id);
});

fixture('GET /conversations/labels', async () => {
  const { a, b } = await pair();
  await seedConversation(a);
  const own = await seedConversation(b);
  expect((await f.request(b.owner, 'GET', '/conversations/labels')).statusCode).toBe(403);
  await enableChats(b);
  await f.admin.pool.query("update contacts set tags = array['Other shop'] where store_id = $1", [
    a.id,
  ]);
  await success(b, 'POST', `/conversations/${own}/labels`, 200, { label: 'VIP', change: 'add' });
  expect((await success(b, 'GET', '/conversations/labels', 200)).json()).toEqual(['VIP']);
});

fixture('POST /conversations/:conversationId/labels', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/labels`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  await hidden(b, 'POST', url, foreign, () => ({ label: 'VIP', change: 'add' }));
  await success(b, 'POST', url(own), 400, { label: ' ', change: 'add' });
  const added = await success(b, 'POST', url(own), 200, { label: 'VIP', change: 'add' });
  expect(added.json()).toMatchObject({ id: own, labels: ['VIP'] });
  expect(
    (await success(b, 'POST', url(own), 200, { label: 'VIP', change: 'add' })).json().labels,
  ).toEqual(['VIP']);
  expect((await success(b, 'GET', '/conversations?label=VIP', 200)).json().items).toMatchObject([
    { id: own },
  ]);
  expect((await success(b, 'GET', '/conversations?label=Other', 200)).json().items).toEqual([]);
  expect(
    (await success(b, 'POST', url(own), 200, { label: 'VIP', change: 'remove' })).json(),
  ).toMatchObject({ labels: [] });
  expect(await f.row('conversations', foreign)).toMatchObject({ responder: 'ai' });
});

fixture('GET /conversations', async () => {
  const { a, b } = await pair();
  await seedConversation(a);
  const own = await seedConversation(b);
  expect((await f.request(b.owner, 'GET', '/conversations')).statusCode).toBe(403);
  await enableChats(b);
  await success(b, 'GET', `/conversations?cursor=0000-01-01T00:00:00Z_${own}`, 400);
  await success(b, 'GET', '/conversations?q=ab', 400);
  expect((await success(b, 'GET', '/conversations?q=রিনা', 200)).json().items).toMatchObject([
    { id: own },
  ]);
  expect((await success(b, 'GET', '/conversations?q=নেই-কেউ', 200)).json().items).toEqual([]);
  expect((await success(b, 'GET', '/conversations?sort=unread', 200)).json().items).toHaveLength(1);
  const result = await success(b, 'GET', '/conversations', 200);
  expect(result.json()).toMatchObject({ items: [{ id: own }], nextCursor: null });
  const second = await seedConversation(b);
  await success(b, 'PATCH', `/conversations/${own}`, 200, { status: 'later' });
  expect((await success(b, 'GET', '/conversations?state=snoozed', 200)).json()).toMatchObject({
    items: [{ id: own, status: 'later' }],
    nextCursor: null,
  });
  const [latest, older] = [own, second].sort();
  await f.admin.pool.query('update conversations set last_message_at = $1 where id = $2', [
    '2026-11-18T10:00:00.123456Z',
    latest,
  ]);
  const page = (await success(b, 'GET', '/conversations?limit=1', 200)).json();
  expect(page.items).toMatchObject([{ id: latest }]);
  expect(page.nextCursor).toEqual(expect.any(String));
  const next = await success(b, 'GET', `/conversations?limit=1&cursor=${page.nextCursor}`, 200);
  expect(next.json()).toMatchObject({ items: [{ id: older }], nextCursor: null });

  const removed = await seedConversation(b);
  const { contact_id: removedContactId } = await f.row('conversations', removed);
  await f.admin.pool.query('update conversations set last_message_at = now() where id = $1', [
    removed,
  ]);
  await success(b, 'DELETE', `/contacts/${removedContactId}`, 204);
  expect((await success(b, 'GET', '/conversations?limit=1', 200)).json().items).toMatchObject([
    { id: latest },
  ]);
  const url = (id: string) => `/conversations/${id}`;
  await hidden(b, 'GET', url, removed);
  await hidden(b, 'GET', (id) => `${url(id)}/messages`, removed);
  await hidden(b, 'PATCH', url, removed, () => ({ status: 'later' }));
  await hidden(b, 'POST', (id) => `${url(id)}/take-over`, removed);
  await hidden(b, 'POST', (id) => `${url(id)}/return-to-ai`, removed);
});

async function seedAiReply(shop: Shop) {
  const conversationId = await seedConversation(shop);
  const identityId = randomUUID();
  await f.admin.pool.query(
    `insert into contact_identities(id,store_id,contact_id,channel_connection_id,channel,external_id)
     select $1::uuid,store_id,contact_id,channel_connection_id,channel,$1::text
     from conversations where store_id=$2 and id=$3`,
    [identityId, shop.id, conversationId],
  );
  const replyId = randomUUID();
  await f.admin.pool.query(
    `insert into messages(id,store_id,conversation_id,direction,author_type,kind,body,status,created_at,sender_identity_id)
     values(gen_random_uuid(),$1,$2,'in','customer','text','Kurti M size ache?','received','2026-11-18T10:00:00Z',$4),
     ($3,$1,$2,'out','ai','text','Ji, M size ache.','sent','2026-11-18T10:00:05Z',null)`,
    [shop.id, conversationId, replyId, identityId],
  );
  return replyId;
}

fixture('PUT /ai-replies/:messageId/rating', async () => {
  const { a, b } = await pair();
  const foreign = await seedAiReply(a);
  const own = await seedAiReply(b);
  const url = (id: string) => `/ai-replies/${id}/rating`;
  expect((await f.request(b.owner, 'PUT', url(own), { rating: 'good' })).statusCode).toBe(403);
  await enableChats(b);
  await hidden(b, 'PUT', url, foreign, () => ({ rating: 'good' }));
  const { rows: customerMessages } = await f.admin.pool.query(
    `select id from messages where store_id = $1 and author_type = 'customer' and conversation_id = (select conversation_id from messages where id = $2)`,
    [b.id, own],
  );
  // Only the agent's own replies can be rated, not what the customer wrote.
  await success(b, 'PUT', url(customerMessages[0].id), 404, { rating: 'good' });
  await success(b, 'PUT', url(own), 400, { rating: 'bad' });
  await success(b, 'PUT', url(own), 400, { rating: 'good', reason: 'too_long' });
  await success(b, 'PUT', url(own), 400, { rating: 'good', storeId: a.id });
  await success(b, 'PUT', url(own), 204, { rating: 'bad', reason: 'wrong_price_or_stock' });
  expect(await f.row('messages', own)).toMatchObject({
    ai_rating: 'bad',
    ai_rating_reason: 'wrong_price_or_stock',
    rated_by_user_id: b.owner.id,
  });
  expect(await f.row('messages', foreign)).toMatchObject({ ai_rating: null });
  await success(b, 'PUT', url(own), 204, { rating: 'good' });
  expect(await f.row('messages', own)).toMatchObject({ ai_rating: 'good', ai_rating_reason: null });
  const { rows } = await f.admin.pool.query(
    'select action, actor_user_id, "after" from audit_log where store_id = $1 and entity_id = $2 and action = \'ai_reply.rated\' order by created_at',
    [b.id, own],
  );
  expect(rows.map((row) => row.after)).toEqual([{ state: 'bad' }, { state: 'good' }]);
});

async function pendingRegressionCase(shop: Shop) {
  await enableChats(shop);
  const reply = await seedAiReply(shop);
  await success(shop, 'PUT', `/ai-replies/${reply}/rating`, 204, {
    rating: 'bad',
    reason: 'missed_the_question',
  });
  const listed = await success(shop, 'GET', '/ai-regression-cases', 200);
  return listed.json().items[0].id as string;
}

fixture('GET /ai-regression-cases', async () => {
  const { a, b } = await pair();
  await pendingRegressionCase(a);
  await success(b, 'GET', '/ai-regression-cases?status=other', 400);
  expect((await success(b, 'GET', '/ai-regression-cases', 200)).json()).toEqual({ items: [] });
  const mine = await pendingRegressionCase(b);
  const result = await success(b, 'GET', '/ai-regression-cases', 200);
  expect(result.json().items).toMatchObject([
    { id: mine, status: 'pending', question: 'Kurti M size ache?', language: 'banglish' },
  ]);
});

fixture('GET /ai-regression-cases/export', async () => {
  const { a, b } = await pair();
  const foreign = await pendingRegressionCase(a);
  const body = {
    status: 'approved',
    question: 'Kurti M size ache?',
    language: 'banglish',
    expectedHandover: null,
    allowedAmountsTaka: [],
  };
  await success(a, 'PUT', `/ai-regression-cases/${foreign}`, 204, body);
  expect((await success(b, 'GET', '/ai-regression-cases/export', 200)).json()).toEqual([]);
  const exported = await success(a, 'GET', '/ai-regression-cases/export', 200);
  expect(exported.json()).toMatchObject([{ id: `regression-${foreign}`, question: body.question }]);
});

fixture('PUT /ai-regression-cases/:caseId', async () => {
  const { a, b } = await pair();
  const foreign = await pendingRegressionCase(a);
  const own = await pendingRegressionCase(b);
  const body = {
    status: 'approved',
    question: 'Kurti M size ache? 01712345678',
    language: 'banglish',
    expectedHandover: null,
    allowedAmountsTaka: [1200],
  };
  await hidden(
    b,
    'PUT',
    (id) => `/ai-regression-cases/${id}`,
    foreign,
    () => body,
  );
  await success(b, 'PUT', `/ai-regression-cases/${own}`, 400, { ...body, storeId: a.id });
  await success(b, 'PUT', `/ai-regression-cases/${own}`, 400, { ...body, status: 'pending' });
  await success(b, 'PUT', `/ai-regression-cases/${own}`, 204, body);
  expect(await f.row('ai_regression_cases', own)).toMatchObject({
    status: 'approved',
    question: 'Kurti M size ache? [phone]',
    decided_by_user_id: b.owner.id,
  });
  expect(await f.row('ai_regression_cases', foreign)).toMatchObject({ status: 'pending' });
});

fixture('GET /ai-replies/feedback', async () => {
  const { a, b } = await pair();
  const foreign = await seedAiReply(a);
  const own = await seedAiReply(b);
  const praised = await seedAiReply(b);
  expect((await f.request(b.owner, 'GET', '/ai-replies/feedback')).statusCode).toBe(403);
  await enableChats(a);
  await enableChats(b);
  await success(a, 'PUT', `/ai-replies/${foreign}/rating`, 204, { rating: 'good' });
  await success(b, 'PUT', `/ai-replies/${own}/rating`, 204, {
    rating: 'bad',
    reason: 'missed_the_question',
  });
  await success(b, 'PUT', `/ai-replies/${praised}/rating`, 204, { rating: 'good' });
  await success(b, 'GET', '/ai-replies/feedback?filter=other', 400);
  const result = await success(b, 'GET', '/ai-replies/feedback', 200);
  expect(result.json()).toEqual({
    summary: {
      helpfulPercent: 50,
      goodCount: 1,
      badCount: 1,
      fixedCount: 0,
      commonProblems: [{ reason: 'missed_the_question', count: 1 }],
    },
    items: [
      {
        messageId: own,
        rating: 'bad',
        reason: 'missed_the_question',
        customerName: expect.any(String),
        customerQuestion: 'Kurti M size ache?',
        replyText: 'Ji, M size ache.',
        fixedAt: null,
        ratedAt: expect.any(String),
      },
    ],
  });
  const good = (await success(b, 'GET', '/ai-replies/feedback?filter=good', 200)).json();
  expect(good.items.map((item: { messageId: string }) => item.messageId)).toEqual([praised]);
  const all = (await success(b, 'GET', '/ai-replies/feedback?filter=all', 200)).json();
  expect(all.items).toHaveLength(2);
});

fixture('POST /ai-replies/:messageId/fix', async () => {
  const { a, b } = await pair();
  const foreign = await seedAiReply(a);
  const own = await seedAiReply(b);
  const url = (id: string) => `/ai-replies/${id}/fix`;
  // Banglish question, Bangla answer: both are kept exactly as typed.
  const body = () => ({
    question: 'Panjabi er kapor ki?',
    answer: 'আমাদের পাঞ্জাবি ১০০% কটন।',
    keywords: ['kapor', 'কাপড়'],
  });
  expect((await f.request(b.owner, 'POST', url(own), body())).statusCode).toBe(403);
  await enableChats(a);
  await enableChats(b);
  await hidden(b, 'POST', url, foreign, body);
  // Not rated yet, then rated good: only a bad reply can be fixed.
  await success(b, 'POST', url(own), 409, body());
  await success(b, 'PUT', `/ai-replies/${own}/rating`, 204, { rating: 'good' });
  await success(b, 'POST', url(own), 409, body());
  await success(b, 'PUT', `/ai-replies/${own}/rating`, 204, {
    rating: 'bad',
    reason: 'wrong_information',
  });
  await success(b, 'POST', url(own), 400, { ...body(), question: '' });
  await success(b, 'POST', url(own), 400, { ...body(), storeId: a.id });
  await success(b, 'POST', url(own), 400, { answer: 'Ji.' });
  const needs = (await success(b, 'GET', '/ai-replies/feedback?filter=needs_fixing', 200)).json();
  expect(needs.items).toHaveLength(1);
  await success(b, 'POST', url(own), 204, body());
  const { rows: taught } = await f.admin.pool.query(
    'select kind, question, answer, keywords from knowledge_items where store_id = $1',
    [b.id],
  );
  expect(taught).toEqual([
    {
      kind: 'policy',
      question: 'Panjabi er kapor ki?',
      answer: 'আমাদের পাঞ্জাবি ১০০% কটন।',
      keywords: ['kapor', 'কাপড়'],
    },
  ]);
  expect(await f.row('messages', own)).toMatchObject({ ai_fixed_at: expect.any(String) });
  // Fixing twice would teach the same answer twice.
  await success(b, 'POST', url(own), 409, body());
  const after = (await success(b, 'GET', '/ai-replies/feedback?filter=needs_fixing', 200)).json();
  expect(after.items).toEqual([]);
  expect(after.summary).toMatchObject({ badCount: 1, fixedCount: 1 });
  const bad = (await success(b, 'GET', '/ai-replies/feedback?filter=bad', 200)).json();
  expect(bad.items).toMatchObject([{ messageId: own, fixedAt: expect.any(String) }]);
  const { rows: audited } = await f.admin.pool.query(
    "select actor_user_id from audit_log where store_id = $1 and entity_id = $2 and action = 'ai_reply.fixed'",
    [b.id, own],
  );
  expect(audited).toEqual([{ actor_user_id: b.owner.id }]);
});

fixture('GET /conversations/:conversationId', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}`;
  await hidden(b, 'GET', url, await seedConversation(a));
  const own = await seedConversation(b);
  expect((await success(b, 'GET', url(own), 200)).json()).toMatchObject({ id: own });
});

fixture('GET /conversations/:conversationId/messages', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/messages`;
  await hidden(b, 'GET', url, await seedConversation(a));
  const own = await seedConversation(b);
  const [newest, older] = [randomUUID(), randomUUID()].sort();
  await success(b, 'GET', `${url(own)}?cursor=0000-01-01T00:00:00Z_${newest}`, 400);
  const senderIdentity = randomUUID();
  await f.admin.pool.query(
    `insert into contact_identities(id,store_id,contact_id,channel_connection_id,channel,external_id)
     select $1::uuid,store_id,contact_id,channel_connection_id,channel,$1::text
     from conversations where store_id=$2 and id=$3`,
    [senderIdentity, b.id, own],
  );
  await f.admin.pool.query(
    `insert into messages(id,store_id,conversation_id,direction,author_type,kind,body,status,created_at,sender_identity_id)
     values($1,$2,$3,'in','customer','text','দাম কত?','received','2026-11-18T10:00:00.123456Z',$5),
     ($4,$2,$3,'in','customer','text','সাইজ কত?','received','2026-11-18T10:00:00.123123Z',$5)`,
    [newest, b.id, own, older, senderIdentity],
  );
  const page = (await success(b, 'GET', `${url(own)}?limit=1`, 200)).json();
  expect(page.items).toMatchObject([
    { id: newest, body: 'দাম কত?', status: 'received', authorType: 'customer' },
  ]);
  expect(page.nextCursor).toEqual(expect.any(String));
  const next = await success(b, 'GET', `${url(own)}?limit=1&cursor=${page.nextCursor}`, 200);
  expect(next.json()).toMatchObject({
    items: [{ id: older, body: 'সাইজ কত?' }],
    nextCursor: null,
  });
});

fixture('PATCH /conversations/:conversationId', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  await hidden(b, 'PATCH', url, foreign, () => ({ status: 'done' }));
  await success(b, 'PATCH', url(own), 400, { assigneeUserId: a.member.id });
  const changed = await success(b, 'PATCH', url(own), 200, {
    status: 'done',
    assigneeUserId: b.member.id,
  });
  expect(changed.json()).toMatchObject({
    status: 'done',
    assigneeUserId: b.member.id,
    responder: 'ai',
  });
  expect(await f.row('conversations', foreign)).toMatchObject({ status: 'open' });
  expect(await f.row('conversations', own)).toMatchObject({ version: 1 });
  await success(b, 'PATCH', url(own), 200, {
    status: 'done',
    assigneeUserId: b.member.id.toUpperCase(),
  });
  expect(await f.row('conversations', own)).toMatchObject({ version: 1 });
  const records = await f.admin.pool.query(
    'select actor_user_id, "after" from audit_log where store_id = $1 and entity_id = $2',
    [b.id, own],
  );
  expect(records.rows).toEqual([
    { actor_user_id: b.owner.id, after: { changedFields: ['status', 'assigneeUserId'] } },
  ]);
  const { id: roleId } = (
    await success(b, 'POST', '/roles', 201, {
      name: 'Chats view only',
      permissions: { ...permissions, areas: { chats: 'view' } },
    })
  ).json();
  await f.admin.pool.query(
    'update memberships set built_in_role = null, role_id = $1 where id = $2',
    [roleId, b.membership],
  );
  expect((await f.request(b.member, 'GET', url(own))).statusCode).toBe(200);
  expect((await f.request(b.member, 'PATCH', url(own), { assigneeUserId: null })).statusCode).toBe(
    403,
  );
  expect((await success(b, 'PATCH', url(own), 200, { assigneeUserId: null })).json()).toMatchObject(
    { assigneeUserId: null },
  );
  const locker = await f.admin.pool.connect();
  let assignment: ReturnType<typeof f.request> | undefined;
  try {
    await locker.query('begin');
    await locker.query('select id from conversations where id = $1 for no key update', [own]);
    const {
      rows: [backend],
    } = await locker.query<{ pid: number }>('select pg_backend_pid() as pid');
    assignment = f.request(b.owner, 'PATCH', url(own), { assigneeUserId: b.member.id });
    await vi.waitFor(async () => {
      const { rows } = await f.admin.pool.query(
        'select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))',
        [backend!.pid],
      );
      expect(rows).toHaveLength(1);
    });
    await locker.query(
      "update conversations set status = 'open', version = version + 1 where id = $1",
      [own],
    );
    await locker.query('commit');
  } catch (error) {
    await locker.query('rollback');
    await assignment;
    throw error;
  } finally {
    locker.release();
  }
  const assigned = await assignment;
  expect(assigned.statusCode, assigned.body).toBe(200);
  expect(assigned.json()).toMatchObject({ status: 'open', assigneeUserId: b.member.id });
});

for (const [path, responder] of [
  ['take-over', 'human'],
  ['return-to-ai', 'ai'],
] as const) {
  fixture(`POST /conversations/:conversationId/${path}`, async () => {
    const { a, b } = await pair();
    await enableChats(b);
    const url = (id: string) => `/conversations/${id}/${path}`;
    const foreign = await seedConversation(a);
    const own = await seedConversation(b);
    await hidden(b, 'POST', url, foreign);
    if (path === 'return-to-ai')
      await f.admin.pool.query("update conversations set responder = 'human' where id = $1", [own]);
    expect((await success(b, 'POST', url(own), 200)).json()).toMatchObject({
      status: 'open',
      responder,
      aiResumesAt: null,
    });
    if (path === 'take-over') {
      await success(b, 'POST', url(own), 400, { returnAfterMinutes: 31 });
      const earliest = Date.now() + 30 * 60_000;
      const timed = await success(b, 'POST', url(own), 200, { returnAfterMinutes: 30 });
      const deadline = Date.parse(timed.json().aiResumesAt);
      expect(deadline).toBeGreaterThanOrEqual(earliest);
      expect(deadline).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
      const handBack = await success(b, 'POST', `/conversations/${own}/return-to-ai`, 200);
      expect(handBack.json()).toMatchObject({ responder: 'ai', aiResumesAt: null });
    }
    expect(await f.row('conversations', foreign)).toMatchObject({ responder: 'ai' });
  });
}

async function seedComment(shop: Shop, status = 'new') {
  const id = randomUUID();
  await f.admin.pool.query(
    `insert into social_comments(id,store_id,channel_connection_id,external_post_id,external_comment_id,author_name,body,status,commented_at)
     values($1::uuid,$2,$3,'post-1',$1::text,'Rumana Akter','Price koto?',$4,now())`,
    [id, shop.id, await seedChannel(shop), status],
  );
  return id;
}

fixture('GET /comments', async () => {
  const { a, b } = await pair();
  await seedComment(a);
  const own = await seedComment(b);
  expect((await f.request(b.owner, 'GET', '/comments')).statusCode).toBe(403);
  await enableChats(b);
  const listed = (await success(b, 'GET', '/comments', 200)).json();
  expect(listed.items).toMatchObject([{ id: own, body: 'Price koto?', status: 'new' }]);
  await success(b, 'GET', '/comments?limit=0', 400);
});

for (const path of ['reply', 'private-reply'] as const) {
  fixture(`POST /comments/:commentId/${path}`, async () => {
    const { a, b } = await pair();
    await enableChats(b);
    const url = (id: string) => `/comments/${id}/${path}`;
    const foreign = await seedComment(a);
    await hidden(b, 'POST', url, foreign, () => ({ body: 'Inbox e dilam' }));
    await success(b, 'POST', url(await seedComment(b)), 400, { body: '   ' });
    expect(await f.row('social_comments', foreign)).toMatchObject({
      status: 'new',
      public_reply_external_id: null,
      private_replied_at: null,
    });
  });
}

for (const [path, status] of [
  ['hide', 'hidden'],
  ['unhide', 'new'],
] as const) {
  fixture(`POST /comments/:commentId/${path}`, async () => {
    const { a, b } = await pair();
    await enableChats(b);
    const url = (id: string) => `/comments/${id}/${path}`;
    const foreign = await seedComment(a, path === 'hide' ? 'new' : 'hidden');
    await hidden(b, 'POST', url, foreign);
    // A comment already in the asked state answers without calling Meta.
    const own = await seedComment(b, status);
    expect((await success(b, 'POST', url(own), 200)).json()).toMatchObject({ id: own, status });
    expect(await f.row('social_comments', foreign)).toMatchObject({
      status: path === 'hide' ? 'new' : 'hidden',
    });
  });
}

fixture('PATCH /conversations/:conversationId/not-a-customer', async () => {
  const { a, b } = await pair();
  await enableChats(a);
  await enableChats(b);
  const own = await seedConversation(b);
  const foreign = await seedConversation(a);
  const url = (id: string) => `/conversations/${id}/not-a-customer`;
  const input = { reason: 'supplier' };

  const marked = await success(b, 'PATCH', url(own), 200, input);
  expect(marked.json()).toMatchObject({ id: own, contactKind: 'not_customer' });
  const { contact_id: ownContact } = await f.row('conversations', own);
  expect(await f.row('contacts', ownContact)).toMatchObject({ not_customer_reason: 'supplier' });

  await success(b, 'PATCH', url(own), 200, input);
  await success(b, 'PATCH', url(own), 400, { reason: 'unknown' });
  await hidden(b, 'PATCH', url, foreign, () => input);
  const { contact_id: otherContact } = await f.row('conversations', foreign);
  expect(await f.row('contacts', otherContact)).toMatchObject({ not_customer_reason: null });
  const thread = await success(b, 'GET', `/conversations/${own}/messages`, 200);
  expect(thread.json().items).toMatchObject([
    { kind: 'system', authorType: 'system', body: 'Contact marked as not a customer' },
  ]);
  const otherThread = await success(a, 'GET', `/conversations/${foreign}/messages`, 200);
  expect(otherThread.json().items).toEqual([]);
});

fixture('POST /conversations/:conversationId/orders', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  await deliveryZone(b);
  await f.admin.pool.query('insert into store_counters(store_id) values ($1)', [b.id]);
  const ownVariant = await orderVariant(b);
  const foreignVariant = await orderVariant(a);
  const url = (id: string) => `/conversations/${id}/orders`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  const input = (variantId: string) => ({
    recipient: { name: 'রিনা', phone: b.owner.phone, address: 'ধানমন্ডি', areaId: 301 },
    items: [{ variantId, quantity: 1 }],
  });
  const place = (id: string, variantId: string, key = randomUUID()) =>
    f.request(b.owner, 'POST', url(id), input(variantId), { 'idempotency-key': key });
  const denied = await place(foreign, ownVariant);
  const absent = await place(randomUUID(), ownVariant);
  expect(denied.statusCode, denied.body).toBe(404);
  expect(denied.json()).toEqual(absent.json());
  expect((await place(own, foreignVariant)).statusCode).toBe(404);
  expect((await f.request(b.owner, 'POST', url(own), input(ownVariant))).statusCode).toBe(400);
  const key = randomUUID();
  const placed = await place(own, ownVariant, key);
  expect(placed.statusCode, placed.body).toBe(201);
  const { contact_id: contactId } = await f.row('conversations', own);
  expect(placed.json()).toMatchObject({ buyerContactId: contactId, source: 'messenger' });
  expect((await place(own, ownVariant, key)).json()).toEqual(placed.json());
  const thread = await success(b, 'GET', `/conversations/${own}/messages`, 200);
  expect(thread.json().items).toMatchObject([
    { kind: 'system', authorType: 'system', body: 'Order created' },
  ]);
  expect(
    (await f.admin.pool.query('select 1 from orders where store_id = $1', [a.id])).rowCount,
  ).toBe(0);
});

fixture('POST /conversations/:conversationId/read', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/read`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  await f.admin.pool.query('update conversations set unread_count = 3 where id = any($1::uuid[])', [
    [foreign, own],
  ]);
  await hidden(b, 'POST', url, foreign);
  expect(await f.row('conversations', foreign)).toMatchObject({ unread_count: 3 });
  await success(b, 'POST', url(own), 200);
  expect(await f.row('conversations', own)).toMatchObject({ unread_count: 0, version: 0 });
});

fixture('POST /conversations/:conversationId/replies', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/replies`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  const reply = () => ({ body: 'জি, দাম ১৩০০ টাকা।', operationKey: randomUUID() });
  await hidden(b, 'POST', url, foreign, reply);
  await success(b, 'POST', url(own), 400, { body: '   ', operationKey: randomUUID() });
  // The seeded chat has no sender yet, so nobody can be messaged.
  await success(b, 'POST', url(own), 404, reply());
  await addSender(b, own);
  await success(b, 'POST', url(own), 409, reply());
  await openWindow(own);
  const input = reply();
  const sent = await success(b, 'POST', url(own), 201, input);
  expect((await success(b, 'POST', url(own), 201, input)).json()).toEqual(sent.json());
  const messages = await f.admin.pool.query(
    "select author_type, author_user_id, status, body from messages where conversation_id = $1 and direction = 'out'",
    [own],
  );
  expect(messages.rows).toEqual([
    { author_type: 'user', author_user_id: b.owner.id, status: 'queued', body: input.body },
  ]);
  expect(
    (await f.admin.pool.query('select 1 from messages where conversation_id = $1', [foreign]))
      .rowCount,
  ).toBe(0);
});

fixture('GET /conversations/reopen-templates', async () => {
  const { b } = await pair();
  await enableChats(b);
  expect((await success(b, 'GET', '/conversations/reopen-templates', 200)).json()).toEqual({
    items: [],
  });
});

fixture('POST /conversations/:conversationId/template-replies', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/template-replies`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  const input = () => ({ templateId: randomUUID(), parameters: [], operationKey: randomUUID() });
  await hidden(b, 'POST', url, foreign, input);
  await success(b, 'POST', url(own), 400, { ...input(), parameters: ['a\nb'] });
  // A template restarts WhatsApp chats only; the seeded chat is on Messenger.
  await success(b, 'POST', url(own), 422, input());
});

async function addSender(shop: Shop, conversationId: string) {
  const { contact_id: contactId, channel_connection_id: connectionId } = await f.row(
    'conversations',
    conversationId,
  );
  await f.admin.pool.query(
    `insert into contact_identities(id,store_id,contact_id,channel_connection_id,channel,external_id)
     values($1::uuid,$2,$3,$4,'messenger',$1::text)`,
    [randomUUID(), shop.id, contactId, connectionId],
  );
}

async function openWindow(conversationId: string) {
  await f.admin.pool.query(
    "update conversations set window_expires_at = now() + interval '1 hour' where id = $1",
    [conversationId],
  );
}

fixture('POST /conversations/:conversationId/products', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/products`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  await addSender(b, own);
  await openWindow(own);
  const ownProduct = await product(b);
  const press = (productId: string) => ({ productId, operationKey: randomUUID() });
  await hidden(b, 'POST', url, foreign, () => press(ownProduct));
  await hidden(b, 'POST', () => url(own), await product(a), press);
  const input = press(ownProduct);
  const sent = await success(b, 'POST', url(own), 201, input);
  expect((await success(b, 'POST', url(own), 201, input)).json()).toEqual(sent.json());
  const messages = await f.admin.pool.query(
    "select author_user_id, status from messages where conversation_id = $1 and direction = 'out'",
    [own],
  );
  expect(messages.rows).toEqual([{ author_user_id: b.owner.id, status: 'queued' }]);
  expect(
    (await f.admin.pool.query('select 1 from messages where conversation_id = $1', [foreign]))
      .rowCount,
  ).toBe(0);
});

fixture('POST /conversations/:conversationId/reply-drafts', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/reply-drafts`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  await hidden(b, 'POST', url, foreign, () => ({ mode: 'write' }));
  await success(b, 'POST', url(own), 400, { mode: 'rewrite', text: '  ' });
  // The seeded chat has no customer message, so there is nothing to answer yet.
  await success(b, 'POST', url(own), 409, { mode: 'write' });
});

fixture('GET /order-links/:productId', async () => {
  const { a, b } = await pair();
  const url = (id: string) => `/order-links/${id}`;
  const own = await product(b);
  await success(b, 'GET', url(own), 404);
  const slug = `shop-${randomUUID().slice(0, 8)}`;
  await f.admin.pool.query('update stores set slug = $1 where id = $2', [slug, b.id]);
  expect((await success(b, 'GET', url(own), 404)).json()).toMatchObject({
    error: { code: 'ORDER_LINK_NOT_FOUND' },
  });
  await hidden(b, 'GET', url, await product(a));
});

fixture('POST /conversations/:conversationId/notes', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/notes`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  const body = 'গ্রাহককে কাল জানাতে হবে।';
  await hidden(b, 'POST', url, foreign, () => ({ body }));
  await success(b, 'POST', url(own), 400, { body: '   ' });
  await f.admin.pool.query(
    `update conversations set last_message_preview = 'Customer message',
       last_message_at = now(), window_expires_at = now() + interval '1 day' where id = $1`,
    [own],
  );
  const before = await f.row('conversations', own);
  const added = await success(b, 'POST', url(own), 201, { body });
  expect(added.json()).toMatchObject({
    body,
    kind: 'note',
    authorType: 'user',
    authorUserId: b.owner.id,
    sentAt: null,
  });
  const thread = await success(b, 'GET', `/conversations/${own}/messages`, 200);
  expect(thread.json().items).toMatchObject([{ id: added.json().id, kind: 'note', body }]);
  expect(await f.row('conversations', own)).toMatchObject({
    last_message_preview: before.last_message_preview,
    last_message_at: before.last_message_at,
    window_expires_at: before.window_expires_at,
    unread_count: before.unread_count,
    version: before.version,
  });
  const events = await f.admin.pool.query(
    "select type from outbox_events where store_id = $1 and type like 'message.%'",
    [b.id],
  );
  expect(events.rows).toEqual([]);
});

fixture('GET /sms-sender-ids', async () => {
  const { a, b } = await pair(),
    aId = await smsSender(a),
    bId = await smsSender(b);
  for (const [shop, own] of [
    [a, aId],
    [b, bId],
  ] as const)
    expect(
      (await success(shop, 'GET', '/sms-sender-ids', 200))
        .json()
        .items.map((item: { id: string }) => item.id),
    ).toEqual([own]);
  expect((await f.request(a.member, 'GET', '/sms-sender-ids')).statusCode).toBe(403);
});
fixture('POST /sms-sender-ids', async () => {
  const { a, b } = await pair(),
    id = await smsSender(a),
    before = await f.row('sms_sender_ids', id);
  // A pending request in shop A does not block shop B.
  const own = await smsSender(b);
  expect((await f.row('sms_sender_ids', own)).store_id).toBe(b.id);
  expect(await f.row('sms_sender_ids', id)).toEqual(before);
});
fixture('POST /sms-sender-ids/documents/upload-url', async () => {
  const { b } = await pair();
  const issued = (
    await success(b, 'POST', '/sms-sender-ids/documents/upload-url', 200, documentInput)
  ).json();
  expect(new URL(issued.uploadUrl).pathname).toBe(
    `/dakly-local/stores/${b.id}/sms_sender_document/${issued.fileId}`,
  );
  expect(await f.row('files', issued.fileId)).toBeUndefined();
  const refused = [
    [b.member, documentInput, 403],
    [b.owner, { ...documentInput, sizeBytes: 5242881 }, 400],
    [b.owner, { ...documentInput, contentType: 'image/gif' }, 400],
  ] as const;
  for (const [who, body, status] of refused)
    expect(
      (await f.request(who, 'POST', '/sms-sender-ids/documents/upload-url', body)).statusCode,
    ).toBe(status);
});
fixture('POST /sms-sender-ids/documents/confirm', async () => {
  const { a, b } = await pair();
  const foreign = await uploadedSmsDocument(a);
  const own = await uploadedSmsDocument(b);
  await success(a, 'POST', '/sms-sender-ids/documents/confirm', 201, foreign);
  await success(b, 'POST', '/sms-sender-ids/documents/confirm', 201, own);
  expect(await f.row('files', own.fileId)).toMatchObject({
    store_id: b.id,
    purpose: 'sms_sender_document',
    status: 'ready',
  });
  // The other shop's object lives under its own prefix, so this shop cannot claim it.
  const before = await f.row('files', foreign.fileId);
  const stolen = await f.request(b.owner, 'POST', '/sms-sender-ids/documents/confirm', foreign);
  expect(stolen.statusCode, stolen.body).toBe(422);
  expect(stolen.json().error.code).toBe('SMS_SENDER_DOCUMENT_INVALID');
  expect(await f.row('files', foreign.fileId)).toEqual(before);
  // A confirmed document of shop A cannot be attached to a request from shop B.
  const attach = await withSmsAvailable(() =>
    f.request(b.owner, 'POST', '/sms-sender-ids', {
      senderName: 'Karim Shop',
      tradeLicenceFileId: foreign.fileId,
      nidFileId: own.fileId,
    }),
  );
  expect(attach.statusCode, attach.body).toBe(422);
});
smsFixture('POST /sms-sender-ids/:smsSenderIdId/test', async () => {
  const { a, b } = await pair(),
    id = await smsSender(a, 'approved');
  await success(a, 'POST', `/sms-sender-ids/${id}/test`, 204, {});
  expect(f.sms.at(-1)).toMatchObject({ to: a.owner.phone, sender: 'Rina Shop' });
  const sent = f.sms.length;
  await hidden(
    b,
    'POST',
    (value) => `/sms-sender-ids/${value}/test`,
    id,
    () => ({}),
  );
  expect(f.sms).toHaveLength(sent);
});
fixture('POST /realtime/poll', async () => {
  const { a, b } = await pair();
  const opened = await Promise.all(
    [a, b].map(async (shop) => (await success(shop, 'POST', '/realtime/poll', 200, {})).json()),
  );
  const ids = new Map<string, string>();
  for (const shop of [a, b]) {
    ids.set(shop.id, await notification(shop));
    await app.get(NotificationStreamService).announce(shop.id, ids.get(shop.id)!, shop.owner.id);
  }
  for (const [index, shop] of [a, b].entries()) {
    const answer = (
      await success(shop, 'POST', '/realtime/poll', 200, { pollId: opened[index].pollId })
    ).json();
    expect(answer.frames.map((frame: { id: string }) => frame.id)).toEqual([ids.get(shop.id)]);
  }
  // A poll id from another shop is not a mailbox of this one: it starts fresh and says so.
  const stolen = await success(a, 'POST', '/realtime/poll', 200, { pollId: opened[1].pollId });
  expect(stolen.json()).toMatchObject({ reset: true, frames: [] });
  expect(stolen.json().pollId).not.toBe(opened[1].pollId);
  expect(stolen.body).not.toContain(ids.get(b.id));
});
fixture('GET /account-recovery-history', async () => {
  const { a, b } = await pair(),
    aId = await f.recovery(a),
    bId = await f.recovery(b);
  expect(
    (await success(a, 'GET', '/account-recovery-history', 200))
      .json()
      .items.map((row: { id: string }) => row.id),
  ).toEqual([aId]);
  expect(
    (await success(b, 'GET', '/account-recovery-history', 200))
      .json()
      .items.map((row: { id: string }) => row.id),
  ).toEqual([bId]);
});

const photoBytes = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC',
    'base64',
  ),
);
const photoInput = { contentType: 'image/png', sizeBytes: photoBytes.length };
async function uploadedPhoto(shop: Shop, productId: string) {
  const issued = (
    await success(shop, 'POST', `/products/${productId}/photos/upload-url`, 200, photoInput)
  ).json();
  const response = await fetch(issued.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': photoInput.contentType },
    body: photoBytes,
  });
  expect(response.status).toBe(200);
  return { ...photoInput, fileId: issued.fileId as string };
}
fixture('POST /products/:productId/photos/upload-url', async () => {
  const { a, b } = await pair(),
    foreignId = await product(a),
    own = await product(b);
  const before = await f.row('products', foreignId);
  const issued = (
    await success(b, 'POST', `/products/${own}/photos/upload-url`, 200, photoInput)
  ).json();
  expect(new URL(issued.uploadUrl).pathname).toBe(
    `/dakly-local/stores/${b.id}/products/${issued.fileId}`,
  );
  expect(await f.row('files', issued.fileId)).toBeUndefined();
  await hidden(
    b,
    'POST',
    (id) => `/products/${id}/photos/upload-url`,
    foreignId,
    () => photoInput,
  );
  expect(await f.row('products', foreignId)).toEqual(before);
  expect(
    (await f.request(b.member, 'POST', `/products/${own}/photos/upload-url`, photoInput))
      .statusCode,
  ).toBe(403);
  expect(
    (
      await f.request(b.owner, 'POST', `/products/${own}/photos/upload-url`, {
        ...photoInput,
        sizeBytes: 5242881,
      })
    ).statusCode,
  ).toBe(400);
});
fixture('POST /conversations/:conversationId/photos/upload-url', async () => {
  const { a, b } = await pair();
  await enableChats(b);
  const url = (id: string) => `/conversations/${id}/photos/upload-url`;
  const foreign = await seedConversation(a);
  const own = await seedConversation(b);
  const issued = (await success(b, 'POST', url(own), 200, photoInput)).json();
  expect(new URL(issued.uploadUrl).pathname).toBe(
    `/dakly-local/stores/${b.id}/chat_photos/${issued.fileId}`,
  );
  await hidden(b, 'POST', url, foreign, () => photoInput);
});
fixture('POST /products/:productId/photos/confirm', async () => {
  const { a, b } = await pair(),
    foreignId = await product(a),
    own = await product(b);
  const photo = await uploadedPhoto(b, own);
  const confirmed = (
    await success(b, 'POST', `/products/${own}/photos/confirm`, 201, photo)
  ).json();
  expect(confirmed.imageFileIds).toEqual([photo.fileId]);
  expect((await f.row('files', photo.fileId)).store_id).toBe(b.id);
  const url = confirmed.photos[0].url as string;
  expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('900');
  const download = await fetch(url);
  expect(download.status).toBe(200);
  expect(new Uint8Array(await download.arrayBuffer()).subarray(0, 8)).toEqual(
    photoBytes.subarray(0, 8),
  );
  const before = await f.row('products', foreignId);
  await hidden(
    b,
    'POST',
    (id) => `/products/${id}/photos/confirm`,
    foreignId,
    () => photo,
  );
  expect(await f.row('products', foreignId)).toEqual(before);
});
fixture('PATCH /products/:productId/photos', async () => {
  const { a, b } = await pair(),
    foreignId = await product(a),
    own = await product(b);
  const first = await uploadedPhoto(b, own),
    second = await uploadedPhoto(b, own);
  await success(b, 'POST', `/products/${own}/photos/confirm`, 201, first);
  await success(b, 'POST', `/products/${own}/photos/confirm`, 201, second);
  const payload = { fileIds: [second.fileId, first.fileId] };
  const changed = (await success(b, 'PATCH', `/products/${own}/photos`, 200, payload)).json();
  expect(changed.photos.map((photo: { id: string }) => photo.id)).toEqual(payload.fileIds);
  const before = await f.row('products', foreignId);
  await hidden(
    b,
    'PATCH',
    (id) => `/products/${id}/photos`,
    foreignId,
    () => payload,
  );
  expect(await f.row('products', foreignId)).toEqual(before);
});
fixture('DELETE /products/:productId/photos/:fileId', async () => {
  const { a, b } = await pair(),
    foreignProduct = await product(a),
    own = await product(b);
  const foreignPhoto = await uploadedPhoto(a, foreignProduct),
    photo = await uploadedPhoto(b, own);
  await success(a, 'POST', `/products/${foreignProduct}/photos/confirm`, 201, foreignPhoto);
  await success(b, 'POST', `/products/${own}/photos/confirm`, 201, photo);
  const before = await f.row('files', foreignPhoto.fileId);
  await success(b, 'DELETE', `/products/${own}/photos/${photo.fileId}`, 204);
  expect((await f.row('products', own)).image_file_ids).toEqual([]);
  expect((await f.row('files', photo.fileId)).expires_at).not.toBeNull();
  await hidden(
    b,
    'DELETE',
    (id) => `/products/${id}/photos/${foreignPhoto.fileId}`,
    foreignProduct,
  );
  await hidden(b, 'DELETE', (id) => `/products/${own}/photos/${id}`, foreignPhoto.fileId);
  expect(await f.row('files', foreignPhoto.fileId)).toEqual(before);
});

async function productWithVariant(shop: Shop) {
  const result = await success(shop, 'POST', '/products', 201, {
    name: 'পাঞ্জাবি',
    pricePoisha: 125000,
  });
  return { id: result.json().id as string, variantId: result.json().variants[0].id as string };
}
async function uploadedVariantPhoto(shop: Shop, ids: { id: string; variantId: string }) {
  const base = `/products/${ids.id}/variants/${ids.variantId}/photos`;
  const issued = (await success(shop, 'POST', `${base}/upload-url`, 200, photoInput)).json();
  const response = await fetch(issued.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': photoInput.contentType },
    body: photoBytes,
  });
  expect(response.status).toBe(200);
  return { ...photoInput, fileId: issued.fileId as string };
}
fixture('POST /products/:productId/variants/:variantId/photos/upload-url', async () => {
  const { a, b } = await pair(),
    foreign = await productWithVariant(a),
    own = await productWithVariant(b);
  const issued = (
    await success(
      b,
      'POST',
      `/products/${own.id}/variants/${own.variantId}/photos/upload-url`,
      200,
      photoInput,
    )
  ).json();
  expect(new URL(issued.uploadUrl).pathname).toBe(
    `/dakly-local/stores/${b.id}/products/${issued.fileId}`,
  );
  await hidden(
    b,
    'POST',
    (id) => `/products/${id}/variants/${own.variantId}/photos/upload-url`,
    foreign.id,
    () => photoInput,
  );
  await hidden(
    b,
    'POST',
    (id) => `/products/${own.id}/variants/${id}/photos/upload-url`,
    foreign.variantId,
    () => photoInput,
  );
  const base = `/products/${own.id}/variants/${own.variantId}/photos/upload-url`;
  expect((await f.request(b.member, 'POST', base, photoInput)).statusCode).toBe(403);
});
fixture('POST /products/:productId/variants/:variantId/photos/confirm', async () => {
  const { a, b } = await pair(),
    foreign = await productWithVariant(a),
    own = await productWithVariant(b);
  const photo = await uploadedVariantPhoto(b, own);
  const confirmed = (
    await success(
      b,
      'POST',
      `/products/${own.id}/variants/${own.variantId}/photos/confirm`,
      201,
      photo,
    )
  ).json();
  expect(confirmed.variants[0].imageFileIds).toEqual([photo.fileId]);
  expect(confirmed.imageFileIds).toEqual([]);
  expect((await f.row('files', photo.fileId)).store_id).toBe(b.id);
  const before = await f.row('product_variants', foreign.variantId);
  await hidden(
    b,
    'POST',
    (id) => `/products/${id}/variants/${own.variantId}/photos/confirm`,
    foreign.id,
    () => photo,
  );
  await hidden(
    b,
    'POST',
    (id) => `/products/${own.id}/variants/${id}/photos/confirm`,
    foreign.variantId,
    () => photo,
  );
  expect(await f.row('product_variants', foreign.variantId)).toEqual(before);
});
fixture('PATCH /products/:productId/variants/:variantId/photos', async () => {
  const { a, b } = await pair(),
    foreign = await productWithVariant(a),
    own = await productWithVariant(b);
  const base = `/products/${own.id}/variants/${own.variantId}/photos`;
  const first = await uploadedVariantPhoto(b, own),
    second = await uploadedVariantPhoto(b, own);
  await success(b, 'POST', `${base}/confirm`, 201, first);
  await success(b, 'POST', `${base}/confirm`, 201, second);
  const payload = { fileIds: [second.fileId, first.fileId] };
  const changed = (await success(b, 'PATCH', base, 200, payload)).json();
  expect(changed.variants[0].imageFileIds).toEqual(payload.fileIds);
  await hidden(
    b,
    'PATCH',
    (id) => `/products/${id}/variants/${own.variantId}/photos`,
    foreign.id,
    () => payload,
  );
  await hidden(
    b,
    'PATCH',
    (id) => `/products/${own.id}/variants/${id}/photos`,
    foreign.variantId,
    () => payload,
  );
});
fixture('DELETE /products/:productId/variants/:variantId/photos/:fileId', async () => {
  const { a, b } = await pair(),
    foreign = await productWithVariant(a),
    own = await productWithVariant(b);
  const foreignPhoto = await uploadedVariantPhoto(a, foreign),
    photo = await uploadedVariantPhoto(b, own);
  const foreignBase = `/products/${foreign.id}/variants/${foreign.variantId}/photos`;
  const base = `/products/${own.id}/variants/${own.variantId}/photos`;
  await success(a, 'POST', `${foreignBase}/confirm`, 201, foreignPhoto);
  await success(b, 'POST', `${base}/confirm`, 201, photo);
  const before = await f.row('files', foreignPhoto.fileId);
  await success(b, 'DELETE', `${base}/${photo.fileId}`, 204);
  expect((await f.row('product_variants', own.variantId)).image_file_ids).toEqual([]);
  expect((await f.row('files', photo.fileId)).expires_at).not.toBeNull();
  await hidden(
    b,
    'DELETE',
    (id) => `/products/${id}/variants/${own.variantId}/photos/${foreignPhoto.fileId}`,
    foreign.id,
  );
  await hidden(b, 'DELETE', (id) => `${base}/${id}`, foreignPhoto.fileId);
  expect(await f.row('files', foreignPhoto.fileId)).toEqual(before);
});

async function uploadedProductPhoto(shop: Shop) {
  const issued = (await success(shop, 'POST', '/product-media/upload-url', 200, photoInput)).json();
  const response = await fetch(issued.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': photoInput.contentType },
    body: photoBytes,
  });
  expect(response.status).toBe(200);
  return { ...photoInput, fileId: issued.fileId as string };
}

fixture('POST /product-media/upload-url', async () => {
  const { b } = await pair();
  const issued = (await success(b, 'POST', '/product-media/upload-url', 200, photoInput)).json();
  expect(new URL(issued.uploadUrl).pathname).toBe(
    `/dakly-local/stores/${b.id}/products/${issued.fileId}`,
  );
  expect(await f.row('files', issued.fileId)).toBeUndefined();
  expect(
    (
      await f.request(b.owner, 'POST', '/product-media/upload-url', {
        ...photoInput,
        sizeBytes: 5242881,
      })
    ).statusCode,
  ).toBe(400);
});

fixture('POST /product-media/confirm', async () => {
  const { a, b } = await pair();
  const foreign = await uploadedProductPhoto(a);
  const own = await uploadedProductPhoto(b);
  await success(a, 'POST', '/product-media/confirm', 201, foreign);
  const confirmed = (await success(b, 'POST', '/product-media/confirm', 201, own)).json();
  expect(confirmed.id).toBe(own.fileId);
  expect(await f.row('files', own.fileId)).toMatchObject({
    store_id: b.id,
    purpose: 'product_image',
    status: 'ready',
  });
  expect((await f.row('files', own.fileId)).expires_at).not.toBeNull();
  expect((await f.request(b.owner, 'POST', '/product-media/confirm', foreign)).statusCode).toBe(
    400,
  );
});

async function uploadedPostPhoto(shop: Shop) {
  const issued = (await success(shop, 'POST', '/post-media/upload-url', 200, photoInput)).json();
  const response = await fetch(issued.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': photoInput.contentType },
    body: photoBytes,
  });
  expect(response.status).toBe(200);
  return { ...photoInput, fileId: issued.fileId as string };
}

fixture('POST /post-media/upload-url', async () => {
  const { b } = await pair();
  const issued = (await success(b, 'POST', '/post-media/upload-url', 200, photoInput)).json();
  expect(new URL(issued.uploadUrl).pathname).toBe(
    `/dakly-local/stores/${b.id}/post_media/${issued.fileId}`,
  );
  expect(await f.row('files', issued.fileId)).toBeUndefined();
  expect((await f.request(b.member, 'POST', '/post-media/upload-url', photoInput)).statusCode).toBe(
    403,
  );
  expect(
    (
      await f.request(b.owner, 'POST', '/post-media/upload-url', {
        ...photoInput,
        sizeBytes: 5242881,
      })
    ).statusCode,
  ).toBe(400);
});

fixture('POST /post-media/confirm', async () => {
  const { a, b } = await pair();
  const foreign = await uploadedPostPhoto(a);
  const own = await uploadedPostPhoto(b);
  await success(a, 'POST', '/post-media/confirm', 201, foreign);
  const confirmed = (await success(b, 'POST', '/post-media/confirm', 201, own)).json();
  expect(confirmed.id).toBe(own.fileId);
  expect(await f.row('files', own.fileId)).toMatchObject({
    store_id: b.id,
    purpose: 'post_media',
    status: 'ready',
  });
  const download = await fetch(confirmed.url);
  expect(download.status).toBe(200);
  // The other shop's object lives under its own prefix, so this shop cannot claim it.
  const before = await f.row('files', foreign.fileId);
  const stolen = await f.request(b.owner, 'POST', '/post-media/confirm', foreign);
  expect(stolen.statusCode, stolen.body).toBe(400);
  expect(stolen.json().error.code).toBe('POST_MEDIA_UPLOAD_INVALID');
  expect(await f.row('files', foreign.fileId)).toEqual(before);
});

fixture('GET /post-photo-tools', async () => {
  const { a, b } = await pair();
  const url = '/post-photo-tools';
  expect((await success(a, 'GET', url, 200)).json()).toEqual({ enabled: true });
  expect((await success(b, 'GET', url, 200)).json()).toEqual({ enabled: true });
  expect((await f.request(a.member, 'GET', url)).statusCode).toBe(403);
});

fixture('POST /post-photo-tools', async () => {
  const { a, b } = await pair();
  const url = '/post-photo-tools';
  const body = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const input = { contentType: 'image/png', sizeBytes: body.length };
  const issued = (await success(a, 'POST', '/post-media/upload-url', 200, input)).json();
  expect(
    (
      await fetch(issued.uploadUrl, {
        method: 'PUT',
        body,
        headers: { 'Content-Type': input.contentType },
      })
    ).status,
  ).toBe(200);
  await success(a, 'POST', '/post-media/confirm', 201, { ...input, fileId: issued.fileId });
  const edit = { photoId: issued.fileId, shape: 'square', removeBackground: false };
  await hidden(
    b,
    'POST',
    () => url,
    issued.fileId,
    () => edit,
  );
  expect((await f.request(a.member, 'POST', url, edit)).statusCode).toBe(403);
  const result = (await success(a, 'POST', url, 200, edit)).json();
  expect(await f.row('files', result.id)).toMatchObject({
    store_id: a.id,
    content_type: 'image/jpeg',
    status: 'ready',
  });
});

const brandProfile = {
  voice: 'Warm',
  audience: 'Parents',
  languages: ['bn'],
  hashtags: ['#handmade'],
  preferredWords: ['made by hand'],
  wordsToAvoid: ['cheap'],
  callToActionBn: 'অর্ডার করুন',
  callToActionEn: 'Send a message',
};

fixture('GET /brand-profile', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/brand-profile', 200, brandProfile);
  expect((await success(a, 'GET', '/brand-profile', 200)).json()).toEqual(brandProfile);
  expect((await success(b, 'GET', '/brand-profile', 200)).json()).toMatchObject({
    voice: null,
    wordsToAvoid: [],
  });
  expect((await f.request(a.member, 'GET', '/brand-profile')).statusCode).toBe(403);
});

fixture('PUT /brand-profile', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/brand-profile', 200, brandProfile);
  await success(b, 'PUT', '/brand-profile', 200, brandProfile);
  const change = { ...brandProfile, voice: 'Playful' };
  expect((await success(b, 'PUT', '/brand-profile', 200, change)).json()).toEqual(change);
  expect((await success(a, 'GET', '/brand-profile', 200)).json()).toEqual(brandProfile);
  expect((await f.request(b.member, 'PUT', '/brand-profile', change)).statusCode).toBe(403);
});

fixture('GET /social/platform-interests', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/social/platform-interests/tiktok', 200);
  expect((await success(a, 'GET', '/social/platform-interests', 200)).json()).toEqual({
    platforms: ['tiktok'],
  });
  expect((await success(b, 'GET', '/social/platform-interests', 200)).json()).toEqual({
    platforms: [],
  });
});

fixture('PUT /social/platform-interests/:platform', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/social/platform-interests/tiktok', 200);
  const again = await success(a, 'PUT', '/social/platform-interests/tiktok', 200);
  expect(again.json()).toEqual({ platforms: ['tiktok'] });
  const rows = await f.admin.pool.query(
    'select store_id, user_id from platform_interests where store_id=$1',
    [a.id],
  );
  expect(rows.rows).toEqual([{ store_id: a.id, user_id: a.owner.id }]);
  expect((await f.request(a.owner, 'PUT', '/social/platform-interests/threads')).statusCode).toBe(
    400,
  );
  expect((await success(b, 'GET', '/social/platform-interests', 200)).json().platforms).toEqual([]);
});

fixture('DELETE /social/platform-interests/:platform', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/social/platform-interests/tiktok', 200);
  await success(b, 'PUT', '/social/platform-interests/tiktok', 200);
  const removed = await success(a, 'DELETE', '/social/platform-interests/tiktok', 200);
  expect(removed.json()).toEqual({ platforms: [] });
  expect((await success(b, 'GET', '/social/platform-interests', 200)).json()).toEqual({
    platforms: ['tiktok'],
  });
});

const libraryPiece = { kind: 'sms', language: 'bn', body: 'অর্ডার করুন' };

async function contentPiece(shop: Shop) {
  const saved = await success(shop, 'POST', '/content-pieces', 201, libraryPiece);
  expect(saved.json()).toMatchObject({ ...libraryPiece, createdByUserId: shop.owner.id });
  return saved.json().id as string;
}

fixture('POST /content-pieces', async () => {
  const { a, b } = await pair();
  const id = await contentPiece(a);
  const copy = (sourcePieceId: string) => ({ ...libraryPiece, sourcePieceId });
  await hidden(b, 'POST', () => '/content-pieces', id, copy);
  expect((await f.request(a.member, 'POST', '/content-pieces', libraryPiece)).statusCode).toBe(403);
});

fixture('GET /content-pieces', async () => {
  const { a, b } = await pair();
  await contentPiece(a);
  const firstId = await contentPiece(b);
  const secondId = await contentPiece(b);
  await f.admin.pool.query(
    "update content_pieces set created_at='2026-01-01T00:00:00Z' where store_id=$1 and id=any($2::uuid[])",
    [b.id, [firstId, secondId]],
  );
  const [older, newer] = [firstId, secondId].sort();
  await success(b, 'POST', '/content-pieces', 201, { ...libraryPiece, language: 'en' });
  await success(b, 'POST', '/content-pieces', 201, { ...libraryPiece, kind: 'whatsapp' });
  const url = '/content-pieces?kind=sms&language=bn&limit=1';
  const first = (await success(b, 'GET', url, 200)).json();
  expect(first.items.map((piece: { id: string }) => piece.id)).toEqual([newer]);
  expect(first.nextCursor).toEqual(expect.any(String));
  await success(b, 'DELETE', `/content-pieces/${newer}`, 204);
  const next = (await success(b, 'GET', `${url}&cursor=${first.nextCursor}`, 200)).json();
  expect(next.items.map((piece: { id: string }) => piece.id)).toEqual([older]);
  expect(next.nextCursor).toBeNull();
  expect((await f.request(b.member, 'GET', url)).statusCode).toBe(403);
});

fixture('GET /content-pieces/:contentPieceId', async () => {
  const { a, b } = await pair();
  const id = await contentPiece(a);
  const url = (pieceId: string) => `/content-pieces/${pieceId}`;
  expect((await success(a, 'GET', url(id), 200)).json()).toMatchObject(libraryPiece);
  await hidden(b, 'GET', url, id);
  expect((await f.request(a.member, 'GET', url(id))).statusCode).toBe(403);
});

fixture('PATCH /content-pieces/:contentPieceId', async () => {
  const { a, b } = await pair();
  const id = await contentPiece(a);
  const aiRunId = randomUUID();
  await f.admin.pool.query(
    'update content_pieces set is_ai_written=true, ai_run_id=$1 where store_id=$2 and id=$3',
    [aiRunId, a.id, id],
  );
  const url = (pieceId: string) => `/content-pieces/${pieceId}`;
  const change = { body: 'আজই অর্ডার করুন' };
  await hidden(b, 'PATCH', url, id, () => change);
  expect(
    (await f.request(a.owner, 'PATCH', url(id), { ...change, isAiWritten: false })).statusCode,
  ).toBe(400);
  const edited = await success(a, 'PATCH', url(id), 200, change);
  expect(edited.json()).toMatchObject({ ...change, isAiWritten: true, aiRunId });
  const copied = await success(a, 'POST', '/content-pieces', 201, {
    ...libraryPiece,
    ...change,
    sourcePieceId: id,
  });
  expect(copied.json()).toMatchObject({ ...change, isAiWritten: true, aiRunId });
  expect(copied.json().id).not.toBe(id);
  expect((await f.request(a.member, 'PATCH', url(id), change)).statusCode).toBe(403);
});

fixture('DELETE /content-pieces/:contentPieceId', async () => {
  const { a, b } = await pair();
  const id = await contentPiece(a);
  const url = (pieceId: string) => `/content-pieces/${pieceId}`;
  await hidden(b, 'DELETE', url, id);
  expect((await f.request(a.member, 'DELETE', url(id))).statusCode).toBe(403);
  await success(a, 'DELETE', url(id), 204);
  expect((await f.request(a.owner, 'GET', url(id))).statusCode).toBe(404);
});

type WriterResponse = {
  kind: 'output';
  output: unknown;
  model: string;
  responseId: string;
  usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number };
};

function scriptWriter(write: (input: string) => string[]) {
  const driver = app.get<{
    respond(request: { input: string; model: string }): Promise<WriterResponse>;
  }>(LLM_DRIVER);
  return vi.spyOn(driver, 'respond').mockImplementation(async ({ input, model }) => ({
    kind: 'output',
    output: { options: write(input) },
    model,
    responseId: randomUUID(),
    usage: { inputTokens: 100, cachedInputTokens: 0, outputTokens: 20 },
  }));
}

async function allowContentCredits(quantity = 20) {
  await f.admin.pool.query('update plans set limits=limits || $2::jsonb where id=$1', [
    f.plan,
    JSON.stringify({ ai_credits: quantity * 5 }),
  ]);
}

async function contentCharges(shop: Shop) {
  const result = await f.admin.pool.query<{ quantity: number }>(
    "select quantity from usage_events where store_id=$1 and unit='ai_content' order by quantity desc",
    [shop.id],
  );
  return result.rows.map(({ quantity }) => quantity);
}

fixture('GET /content-pieces/credits', async () => {
  const { a, b } = await pair();
  await allowContentCredits(10);
  const model = scriptWriter(() => ['One scarf', 'Two scarves', 'Three scarves']);
  try {
    await success(a, 'POST', '/content-pieces/generate', 200, {
      operation: 'generate',
      kind: 'facebook_post',
      topic: 'Cotton scarves',
      tone: 'friendly',
      language: 'en',
    });
    const credits = async (shop: Shop) =>
      (await success(shop, 'GET', '/content-pieces/credits', 200)).json();
    expect(await credits(a)).toMatchObject({ allowance: 10, remaining: 7 });
    expect(await credits(b)).toMatchObject({ allowance: 10, remaining: 10 });
    expect(new Date((await credits(a)).resetsAt).getTime()).toBeGreaterThan(Date.now());
    expect((await f.request(a.member, 'GET', '/content-pieces/credits')).statusCode).toBe(403);
  } finally {
    await f.admin.pool.query("update plans set limits=limits - 'ai_credits' where id=$1", [f.plan]);
    model.mockRestore();
  }
});

fixture('POST /content-pieces/weekly-plan', async () => {
  const { a, b } = await pair();
  const url = '/content-pieces/weekly-plan';
  const driver = app.get<{
    respond(request: { input: string; model: string }): Promise<WriterResponse>;
  }>(LLM_DRIVER);
  const model = vi.spyOn(driver, 'respond').mockImplementation(async ({ input, model }) => {
    const { days } = JSON.parse(input) as { days: string[] };
    const item = (day: string | undefined) => ({
      day,
      kind: 'facebook_post',
      idea: 'New arrival',
      title: 'Show the new cotton scarves',
      productId: null,
    });
    return {
      kind: 'output',
      output: { items: [item(days[1]), item(days[3]), item(days[5])] },
      model,
      responseId: randomUUID(),
      usage: { inputTokens: 100, cachedInputTokens: 0, outputTokens: 20 },
    };
  });
  try {
    const empty = await f.request(a.owner, 'POST', url);
    expect(empty.statusCode, empty.body).toBe(409);
    expect(model).not.toHaveBeenCalled();
    await allowContentCredits(4);
    const planned = await success(a, 'POST', url, 200);
    expect(planned.json().items).toHaveLength(3);
    expect(planned.json().items[0]).toMatchObject({ kind: 'facebook_post', productName: null });
    expect(await contentCharges(a)).toEqual([1]);
    expect(await contentCharges(b)).toEqual([]);
    expect((await f.request(a.member, 'POST', url)).statusCode).toBe(403);
  } finally {
    await f.admin.pool.query("update plans set limits=limits - 'ai_credits' where id=$1", [f.plan]);
    model.mockRestore();
  }
});

async function storedWeeklyPlan(shop: Shop, approved: boolean) {
  const id = randomUUID();
  await f.admin.pool.query(
    `insert into content_weekly_plans(id,store_id,created_by_user_id,ai_run_id,items,approved_at)
     values($1,$2,$3,$4,$5::jsonb,$6)`,
    [
      id,
      shop.id,
      shop.owner.id,
      randomUUID(),
      JSON.stringify([
        {
          day: '2026-12-03',
          kind: 'facebook_post',
          idea: 'New arrival',
          title: 'Winter scarves',
          productId: null,
          productName: null,
        },
      ]),
      approved ? new Date() : null,
    ],
  );
  return id;
}

fixture('GET /content-pieces/weekly-plan/shared', async () => {
  const { a, b } = await pair();
  const id = await storedWeeklyPlan(a, true);
  await storedWeeklyPlan(a, false);
  const url = '/content-pieces/weekly-plan/shared';
  expect((await success(a, 'GET', url, 200)).json()).toMatchObject({ plan: { id } });
  expect((await success(b, 'GET', url, 200)).json()).toEqual({ plan: null });
  expect((await f.request(a.member, 'GET', url)).statusCode).toBe(403);
});

fixture('POST /content-pieces/weekly-plan/:planId/approve', async () => {
  const { a, b } = await pair();
  const id = await storedWeeklyPlan(a, false);
  const url = (value: string) => `/content-pieces/weekly-plan/${value}/approve`;
  await hidden(b, 'POST', url, id);
  expect((await f.request(a.member, 'POST', url(id))).statusCode).toBe(403);
  const approved = (await success(a, 'POST', url(id), 200)).json();
  expect(approved).toMatchObject({ id, approvedAt: expect.any(String) });
  expect((await success(a, 'POST', url(id), 200)).json()).toEqual(approved);
});

fixture('POST /post-pictures', async () => {
  const { a, b } = await pair();
  const url = '/post-pictures';
  const request = (productId: string) => ({
    productId,
    style: 'clean',
    language: 'english',
    discountPercent: null,
    instructions: [],
  });
  const own = await product(b);
  // A product with no photo stops before any AI call is made or any credit is taken.
  const noPhoto = await f.request(b.owner, 'POST', url, request(own));
  expect(noPhoto.statusCode, noPhoto.body).toBe(409);
  expect(noPhoto.json().error.code).toBe('POST_PICTURE_NO_PHOTO');
  // The other shop's product is not found, not even as a refusal that names it.
  const foreign = await f.request(b.owner, 'POST', url, request(await product(a)));
  expect(foreign.statusCode, foreign.body).toBe(404);
  expect((await f.request(b.member, 'POST', url, request(own))).statusCode).toBe(403);
  expect(
    (await f.request(b.owner, 'POST', url, { ...request(own), style: 'neon' })).statusCode,
  ).toBe(400);
});

fixture('POST /content-pieces/generate', async () => {
  const { a, b } = await pair();
  await success(a, 'PUT', '/brand-profile', 200, brandProfile);
  const safe = ['Our cotton scarves are here', 'Pick your scarf', 'Find a scarf today'];
  const unsafe = ['Cheap scarves', 'Pick your scarf', 'Find a scarf today'];
  let modelOptions = unsafe;
  const model = scriptWriter(() => modelOptions);
  const url = '/content-pieces/generate';
  const request = {
    operation: 'generate',
    kind: 'facebook_post',
    topic: 'Cotton scarves',
    tone: 'friendly',
    language: 'en',
  };
  try {
    const empty = await f.request(a.owner, 'POST', url, request);
    expect(empty.statusCode, empty.body).toBe(409);
    expect(model).not.toHaveBeenCalled();
    await allowContentCredits(4);
    const rejected = await f.request(a.owner, 'POST', url, request);
    expect(rejected.statusCode, rejected.body).toBe(502);
    expect(await contentCharges(a)).toEqual([]);
    modelOptions = safe;
    const generated = await success(a, 'POST', url, 200, request);
    expect(generated.json().options).toEqual(safe);
    const aiRunId = generated.json().aiRunId;
    const savedInput = { kind: request.kind, language: request.language, body: safe[0], aiRunId };
    const saved = await success(a, 'POST', '/content-pieces', 201, savedInput);
    expect(saved.json()).toMatchObject({
      body: safe[0],
      isAiWritten: true,
      aiRunId,
    });
    expect((await f.request(b.owner, 'POST', '/content-pieces', savedInput)).statusCode).toBe(400);
    const {
      rows: [failedRun],
    } = await f.admin.pool.query<{ id: string }>(
      "select id from ai_runs where store_id=$1 and purpose='content' and outcome='failed_check' limit 1",
      [a.id],
    );
    expect(failedRun).toBeDefined();
    const failedSave = await f.request(a.owner, 'POST', '/content-pieces', {
      ...savedInput,
      aiRunId: failedRun!.id,
    });
    expect(failedSave.json().error.code).toBe('CONTENT_DRAFT_INVALID');
    const replyRunId = randomUUID();
    await f.admin.pool.query(
      `insert into ai_runs (id,store_id,purpose,tier,model,prompt_version,outcome)
       values ($1,$2,'chat_reply','reply','test','chat-reply.v1','completed')`,
      [replyRunId, a.id],
    );
    const replySave = await f.request(a.owner, 'POST', '/content-pieces', {
      ...savedInput,
      aiRunId: replyRunId,
    });
    expect(replySave.json().error.code).toBe('CONTENT_DRAFT_INVALID');
    expect(await contentCharges(a)).toEqual([3]);
    expect(await contentCharges(b)).toEqual([]);

    model.mockClear();
    const shortAllowance = await f.request(a.owner, 'POST', url, request);
    expect(shortAllowance.json().error.code).toBe('CONTENT_CREDITS_UNAVAILABLE');
    expect(model).not.toHaveBeenCalled();

    modelOptions = ['Cotton scarves are here'];
    const edited = await success(a, 'POST', url, 200, {
      operation: 'shorten',
      body: safe[0],
      kind: request.kind,
      tone: request.tone,
      language: request.language,
    });
    expect(edited.json().options).toEqual(modelOptions);
    expect(await contentCharges(a)).toEqual([3, 1]);
    expect((await f.request(a.member, 'POST', url, request)).statusCode).toBe(403);
  } finally {
    model.mockRestore();
  }
});

fixture('POST /products/suggest-options', async () => {
  const { a, b } = await pair();
  const create = async (shop: Shop, name: string) =>
    (await success(shop, 'POST', '/products', 201, { name, pricePoisha: 125000 })).json()
      .id as string;
  const foreign = await create(a, 'Hidden silk scarf');
  const driver = app.get<{
    respond(request: { input: string; model: string }): Promise<WriterResponse>;
  }>(LLM_DRIVER);
  const model = vi.spyOn(driver, 'respond').mockImplementation(async ({ model: name }) => ({
    kind: 'output',
    output: { options: [{ name: 'Size', values: ['S', 'M'] }] },
    model: name,
    responseId: randomUUID(),
    usage: { inputTokens: 100, cachedInputTokens: 0, outputTokens: 20 },
  }));
  try {
    const own = await success(b, 'POST', '/products/suggest-options', 200, { name: 'T-shirt' });
    expect(own.json().options).toEqual([{ name: 'Size', values: ['S', 'M'] }]);
    await hidden(
      b,
      'POST',
      () => '/products/suggest-options',
      foreign,
      (id) => ({
        productId: id,
      }),
    );
    expect(
      (await f.request(b.member, 'POST', '/products/suggest-options', { name: 'x' })).statusCode,
    ).toBe(403);
  } finally {
    model.mockRestore();
  }
});

fixture('POST /products/:productId/write-description', async () => {
  const { a, b } = await pair();
  await allowContentCredits();
  const create = async (shop: Shop, name: string) =>
    (await success(shop, 'POST', '/products', 201, { name, pricePoisha: 125000 })).json()
      .id as string;
  const foreign = await create(a, 'Hidden silk scarf');
  const own = await create(b, 'Cotton scarf');
  const options = [
    'A cotton scarf',
    'A scarf for everyday wear',
    'Finish your outfit with a scarf',
  ];
  const model = scriptWriter((input) => {
    const { product: facts } = JSON.parse(input);
    expect(facts).toEqual({
      name: 'Cotton scarf',
      category: null,
      description: null,
      variants: [{}],
      pricePoisha: 125000,
    });
    return options;
  });
  const url = (id: string) => `/products/${id}/write-description`;
  const request = { tone: 'friendly', language: 'en' };
  try {
    expect((await success(b, 'POST', url(own), 200, request)).json().options).toEqual(options);
    await hidden(b, 'POST', url, foreign, () => request);
    expect((await f.request(b.member, 'POST', url(own), request)).statusCode).toBe(403);
    expect(await contentCharges(a)).toEqual([]);
  } finally {
    model.mockRestore();
  }
});

async function savedAssistantThread(shop: Shop) {
  const threadId = randomUUID();
  await f.admin.pool.query(
    `insert into assistant_messages(id,store_id,user_id,thread_id,role,content,data_used) values
       (gen_random_uuid(),$1,$2,$3,'user','How many orders?','{"unanswered":true}'),
       (gen_random_uuid(),$1,$2,$3,'assistant','I cannot answer that yet.','{"sources":[]}')`,
    [shop.id, shop.owner.id, threadId],
  );
  return threadId;
}

fixture('GET /assistant/threads', async () => {
  const { a, b } = await pair();
  const id = await savedAssistantThread(a);
  const url = '/assistant/threads';
  expect((await success(a, 'GET', url, 200)).json().items).toContainEqual(
    expect.objectContaining({ id }),
  );
  expect((await success(b, 'GET', url, 200)).json().items).toEqual([]);
  const member = await f.request(a.member, 'GET', url);
  expect(member.statusCode).toBe(200);
  expect(member.json().items).toEqual([]);
});

fixture('GET /assistant/threads/:threadId', async () => {
  const { a, b } = await pair();
  const id = await savedAssistantThread(a);
  const url = (value: string) => `/assistant/threads/${value}`;
  expect((await success(a, 'GET', url(id), 200)).json().items).toHaveLength(2);
  await hidden(b, 'GET', url, id);
  expect((await f.request(a.member, 'GET', url(id))).statusCode).toBe(404);
});

fixture('GET /assistant/unanswered', async () => {
  const { a, b } = await pair();
  await savedAssistantThread(a);
  const url = '/assistant/unanswered';
  expect((await success(a, 'GET', url, 200)).json().items).toContainEqual(
    expect.objectContaining({ text: 'How many orders?' }),
  );
  expect((await success(b, 'GET', url, 200)).json().items).toEqual([]);
  const member = await f.request(a.member, 'GET', url);
  expect(member.statusCode).toBe(200);
  expect(member.json().items).toEqual([]);
});

fixture('POST /assistant/messages', async () => {
  const { a, b } = await pair();
  await f.admin.pool.query('update plans set limits=limits || $2::jsonb where id=$1', [
    f.plan,
    JSON.stringify({ ai_credits: 10 }),
  ]);
  const reports = app.get(AnalyticsService);
  const { current } = await reports.periods(a.id, 30);
  for (const [shop, count] of [
    [a, 11],
    [b, 37],
  ] as const)
    await f.admin.pool.query(
      "insert into store_daily_metrics (store_id,day,metric,dimension,value) values ($1,$2,'orders','',$3)",
      [shop.id, current.through, count],
    );
  const driver = app.get<{
    respond(request: { input: string; model: string }): Promise<unknown>;
  }>(LLM_DRIVER);
  const usage = { inputTokens: 100, cachedInputTokens: 0, outputTokens: 20 };
  const model = vi.spyOn(driver, 'respond').mockImplementation(async ({ input, model }) => {
    const results = /<tool_results[^>]*>(.*)<\/tool_results>/s.exec(input);
    if (!results)
      return {
        kind: 'tool_calls',
        toolCalls: [{ id: 'call', name: 'get_sales', argumentsJson: '{"window":"last_30_days"}' }],
        model,
        responseId: randomUUID(),
        usage,
      };
    const [first] = JSON.parse(results[1]!) as { result: { orders: number } }[];
    const orders = first?.result.orders;
    return {
      kind: 'output',
      output: { reply: `You had ${orders} orders in the last 30 days.` },
      model,
      responseId: randomUUID(),
      usage,
    };
  });
  const ask = { question: 'How many orders did I get this month?' };
  try {
    for (const [shop, count] of [
      [a, 11],
      [b, 37],
    ] as const) {
      const answer = (await success(shop, 'POST', '/assistant/messages', 200, ask)).json();
      expect(answer).toMatchObject({
        kind: 'answer',
        text: `You had ${count} orders in the last 30 days.`,
      });
      expect(answer.creditsLeft).toBe(4);
    }
    expect(
      await f.admin.pool.query("select 1 from usage_events where unit='ai_ask' and store_id=$1", [
        a.id,
      ]),
    ).toHaveProperty('rowCount', 1);
  } finally {
    model.mockRestore();
  }

  // Best sellers and today's orders come from the asking shop only.
  for (const [shop, name, quantity] of [
    [a, 'পাঞ্জাবি এ', 3],
    [b, 'শাড়ি বি', 8],
  ] as const) {
    const orderId = await order(shop);
    const variantId = await orderVariant(shop);
    await f.admin.pool.query(
      `insert into order_items (id,store_id,order_id,variant_id,product_name,variant_title,quantity,unit_price_poisha,is_stock_tracked)
       values($1,$2,$3,$4,$5,'Default',$6,125000,false)`,
      [randomUUID(), shop.id, orderId, variantId, name, quantity],
    );
  }
  const reportsModel = vi.spyOn(driver, 'respond').mockImplementation(async ({ input, model }) => {
    const results = /<tool_results[^>]*>(.*)<\/tool_results>/s.exec(input);
    if (!results)
      return {
        kind: 'tool_calls',
        toolCalls: [
          { id: 'one', name: 'get_top_products', argumentsJson: '{"window":"last_30_days"}' },
          { id: 'two', name: 'get_sales_today', argumentsJson: '{}' },
        ],
        model,
        responseId: randomUUID(),
        usage,
      };
    const [top, today] = JSON.parse(results[1]!) as {
      result: { products?: { name: string; units: number }[]; orders?: number };
    }[];
    const [best] = top!.result.products ?? [];
    return {
      kind: 'output',
      output: {
        reply: `${best?.name} sold ${best?.units} items. You had ${today!.result.orders} orders today.`,
      },
      model,
      responseId: randomUUID(),
      usage,
    };
  });
  try {
    for (const [shop, text] of [
      [a, 'পাঞ্জাবি এ sold 3 items. You had 11 orders today.'],
      [b, 'শাড়ি বি sold 8 items. You had 37 orders today.'],
    ] as const) {
      const answer = (await success(shop, 'POST', '/assistant/messages', 200, ask)).json();
      expect(answer).toMatchObject({
        kind: 'answer',
        text,
        sources: ['Orders, last 30 days', 'Orders, today'],
      });
    }
  } finally {
    reportsModel.mockRestore();
  }
});

let logs: ReturnType<typeof captureRequestLogs>;

type ProductResponse = Awaited<ReturnType<ProductsService['getById']>>;

describe('every production shop route isolates its data', () => {
  beforeEach(() => logs.beginTest());
  beforeAll(async () => {
    vi.stubEnv('STAFF_SESSION_SIGNING_KEY', randomBytes(32).toString('base64'));
    vi.stubEnv('POST_PHOTO_TOOLS_PREVIEW', 'true');
    vi.stubEnv('META_CHANNEL_DRIVER', 'fake');
    vi.stubEnv('LLM_DRIVER', 'fake');
    vi.stubEnv('META_APP_SECRET', metaAppSecret);
    vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', undefined);
    vi.stubEnv('META_OAUTH_REDIRECT_URI', 'http://localhost:3000/integrations/meta');
    resetEnvForTests();
    const adapter = new FastifyAdapter(createHttpServer(loadEnv().API_TRUSTED_PROXIES));
    adapter.getInstance().addHook('onRoute', (route) => {
      inventory.record(route);
    });
    app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
      logger: false,
      abortOnError: false,
      rawBody: true,
    });
    logs = captureRequestLogs(app);
    f = new IsolationFixture(app);
    vi.spyOn(app.get(SmsService), 'send').mockImplementation(async (message) => {
      f.sms.push(message);
      return { providerMessageId: 'test-sms' };
    });
    vi.spyOn(app.get(EmailService), 'send').mockImplementation(async (message) => {
      f.emails.push(message);
    });
    await registerSessionCookies(app);
    await app.init();
    await adapter.getInstance().ready();
  });
  afterAll(async () => {
    try {
      await f?.close();
    } finally {
      logs?.restore();
      await app?.close();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      resetEnvForTests();
    }
  });
  it('keeps signed webhook intake disabled with only the shared Meta app secret', async () => {
    const payload = JSON.stringify({ object: 'page', entry: [{ id: randomUUID() }] });
    const signature = createHmac('sha256', metaAppSecret).update(payload).digest('hex');
    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/meta',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
      payload,
    });
    expect(response.statusCode).toBe(401);
  });

  // The socket is not a Fastify route, so the inventory does not list it; it gets its own check.
  it('GET /realtime gives each shop its own notification and inbox signal and never the other shop’s', async () => {
    const { a, b } = await pair();
    await app.listen(0, '127.0.0.1');
    const url = (await app.getUrl()).replace('http', 'ws');
    const opened = await Promise.all(
      [a, b].map(async (shop) => {
        const socket = new WebSocket(`${url}/realtime`, {
          headers: { cookie: shop.owner.cookie, origin: loadEnv().WEB_ORIGINS[0]! },
        });
        const text = { received: '' };
        socket.on('message', (data) => (text.received += `${data.toString()}\n`));
        await new Promise<void>((resolve, reject) => {
          socket.once('open', resolve);
          socket.once('error', reject);
        });
        socket.send(JSON.stringify({ type: 'resume' }));
        await vi.waitFor(() => expect(text.received).toContain('"ready"'), { timeout: 2_000 });
        return { shop, socket, text };
      }),
    );
    const stream = app.get(NotificationStreamService);
    const sent = new Map<string, { notification: string; conversation: string }>();
    for (const shop of [a, b]) {
      const entry = { notification: await notification(shop), conversation: randomUUID() };
      sent.set(shop.id, entry);
      await stream.announce(shop.id, entry.notification, shop.owner.id);
      await stream.announceInbox(shop.id, entry.conversation);
    }
    for (const { shop, text } of opened)
      await vi.waitFor(() => {
        expect(text.received).toContain(sent.get(shop.id)!.notification);
        expect(text.received).toContain(sent.get(shop.id)!.conversation);
      });
    const [first, second] = opened;
    for (const id of Object.values(sent.get(b.id)!)) expect(first!.text.received).not.toContain(id);
    for (const id of Object.values(sent.get(a.id)!))
      expect(second!.text.received).not.toContain(id);
    for (const { socket } of opened) socket.close();
  });
  it('requires an executable fixture or a named boundary proof for every actual Fastify route', () => {
    inventory.assertCovered([...fixtures.keys(), ...isolationBoundaries.keys()]);
  });
  it('refuses SMS campaign writes and test messages in release 1', async () => {
    const { a, b } = await pair();
    const id = await approvableCampaign(a);
    const sentId = await sentCampaign(b, 1, 'sms');
    const before = await f.row('campaigns', id);
    const sentBefore = await f.row('campaigns', sentId);
    const delivered = f.sms.length;

    await smsComingSoon(a, '/campaigns', smsCampaignInput);
    await smsComingSoon(a, `/campaigns/${id}/duplicate`);
    await smsComingSoon(a, `/campaigns/${id}/approve`);
    await smsComingSoon(a, `/campaigns/${id}/test-send`);
    await smsComingSoon(b, `/campaigns/${sentId}/follow-up`);

    const { rows: campaigns } = await f.admin.pool.query(
      'select id from campaigns where store_id=any($1::uuid[])',
      [[a.id, b.id]],
    );
    expect(campaigns.map(({ id }) => id).sort()).toEqual([id, sentId].sort());
    expect(await f.row('campaigns', id)).toEqual(before);
    expect(await f.row('campaigns', sentId)).toEqual(sentBefore);
    const { rows: recipients } = await f.admin.pool.query(
      'select id from campaign_recipients where campaign_id=$1',
      [id],
    );
    expect(recipients).toEqual([]);
    const { rows: approvals } = await f.admin.pool.query(
      "select id from outbox_events where store_id=$1 and type='campaign.approval_started'",
      [a.id],
    );
    expect(approvals).toEqual([]);
    const { rows: credits } = await f.admin.pool.query(
      "select kind, balance_quantity_after::int from wallet_ledger where store_id=$1 and wallet='sms_credits'",
      [a.id],
    );
    expect(credits).toEqual([{ kind: 'top_up', balance_quantity_after: 5 }]);
    expect(f.sms).toHaveLength(delivered);
  });
  it('keeps an SMS automation draft unpublished in release 1', async () => {
    const shop = await f.shop();
    const id = await automation(shop);
    const before = await f.row('automations', id);

    await smsComingSoon(shop, `/automations/${id}/publish`);

    expect(await f.row('automations', id)).toEqual(before);
    const { rows: versions } = await f.admin.pool.query(
      'select id from automation_versions where automation_id=$1',
      [id],
    );
    expect(versions).toEqual([]);
  });
  it('keeps SMS sender requests and test messages unavailable in release 1', async () => {
    const shop = await f.shop();
    const input = await smsSenderInput(shop);
    await smsComingSoon(shop, '/sms-sender-ids', input);
    expect((await success(shop, 'GET', '/sms-sender-ids', 200)).json().items).toEqual([]);

    const response = await withSmsAvailable(() =>
      success(shop, 'POST', '/sms-sender-ids', 201, input),
    );
    const id = response.json().id as string;
    await f.admin.pool.query("update sms_sender_ids set status='approved' where id=$1", [id]);
    const before = await f.row('sms_sender_ids', id);
    const delivered = f.sms.length;

    await smsComingSoon(shop, `/sms-sender-ids/${id}/test`, {});

    expect(await f.row('sms_sender_ids', id)).toEqual(before);
    expect(f.sms).toHaveLength(delivered);
  });
  it('queues no due reminders or phone verification messages in release 1', () =>
    atNoonInDhaka(async () => {
      const shop = await f.shop();
      const contactId = await overdueCustomer(shop);
      const delivered = f.sms.length;

      await smsComingSoon(shop, `/due-book/customers/${contactId}/reminders`);
      await smsComingSoon(shop, '/due-book/reminders/overdue');
      await smsComingSoon(shop, '/store/ownership-transfer/code', {
        membershipId: shop.membership,
      });
      expect((await success(shop, 'GET', '/store/ownership-transfer', 200)).json()).toEqual({
        transfer: null,
      });
      const { rows: reminders } = await f.admin.pool.query(
        'select id from due_messages where store_id=$1',
        [shop.id],
      );
      expect(reminders).toEqual([]);
      expect(f.sms).toHaveLength(delivered);
    }));
  it('keeps phone-only support approval pending without sending a code', async () => {
    const shop = await f.shop();
    const grant = await f.grant(shop, false);
    const before = await f.row('support_grants', grant.id);
    const delivered = f.sms.length;

    const response = await success(shop, 'POST', `/support-access/${grant.id}/code`, 409, {});
    expect(response.json().error.code).toBe('SUPPORT_EMAIL_REQUIRED');
    expect(await f.row('support_grants', grant.id)).toEqual(before);
    expect(f.sms).toHaveLength(delivered);
  });
  it('finds an answer taught from a bad reply for Bangla, Banglish and mixed questions', async () => {
    const shop = await f.shop();
    await enableChats(shop);
    const replyId = await seedAiReply(shop);
    await success(shop, 'PUT', `/ai-replies/${replyId}/rating`, 204, {
      rating: 'bad',
      reason: 'wrong_information',
    });
    await success(shop, 'POST', `/ai-replies/${replyId}/fix`, 204, {
      question: 'Panjabi er kapor ki?',
      answer: 'আমাদের পাঞ্জাবি ১০০% কটন।',
      keywords: ['কাপড়', 'kapor', 'fabric'],
    });
    await success(shop, 'POST', '/knowledge-items', 201, {
      kind: 'policy',
      question: 'Showroom kothay?',
      answer: 'ধানমন্ডিতে আমাদের শোরুম।',
      keywords: ['showroom'],
    });
    // The worker indexes after commit; here the same service runs inline.
    const ai = app.get(AiService, { strict: false });
    const repository = app.get(KnowledgeRepository, { strict: false });
    const indexer = new KnowledgeIndexService(
      repository,
      undefined as never,
      ai,
      undefined as never,
      new UploadSafetyService({ scan: () => Promise.resolve('clean') }),
      app.get(StoreTransaction, { strict: false }),
      app.get(OutboxService, { strict: false }),
      app.get(Clock),
    );
    const { rows: items } = await f.admin.pool.query(
      'select id, question, updated_at from knowledge_items where store_id = $1',
      [shop.id],
    );
    for (const item of items)
      await indexer.index(shop.id, item.id, {
        revision: item.updated_at.toISOString(),
        finalAttempt: true,
      });
    const taught = items.find((item) => item.question === 'Panjabi er kapor ki?').id;
    const search = new KnowledgeSearchService(repository, ai, undefined as never);
    // The relevance judge has no script in the fake model; it says the first passage answers.
    const judge = vi.spyOn(ai, 'run').mockResolvedValue({
      kind: 'output',
      output: { answering: [1] },
      aiRunId: randomUUID(),
    } as never);
    // None of these is the question the customer typed; each reaches the answer by a word the
    // team added, in Bangla letters, English letters or both.
    for (const question of ['কাপড়', 'kapor', 'fabric', 'panjabi কাপড়'])
      expect((await search.search(shop.id, question, 1, false))[0]?.itemId, question).toBe(taught);
    judge.mockRestore();
  });
  it('returns the phone limit error to a masked member on contact search, create and edit', async () => {
    const shop = await f.shop();
    await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
      shop.membership,
    ]);
    const number = phone();
    const input = { name: 'রিনা', phone: number };
    const { id } = (await success(shop, 'POST', '/contacts', 201, input)).json();
    const search = `/contacts?search=${number}`;
    const cache = app.get(ValkeyClient).connection;
    const lookup = `contacts:phone-lookup:${shop.id}:${shop.member.id}`;
    const write = `contacts:phone-write:${shop.id}:${shop.member.id}`;
    const ownerLookup = `contacts:phone-lookup:${shop.id}:${shop.owner.id}`;
    try {
      await Promise.all([
        cache.set(lookup, 30, 'EX', 3600),
        cache.set(write, 10, 'EX', 3600),
        cache.set(ownerLookup, 30, 'EX', 3600),
      ]);
      for (const response of [
        await f.request(shop.member, 'GET', search),
        await f.request(shop.member, 'POST', '/contacts', input),
        await f.request(shop.member, 'PATCH', `/contacts/${id}`, { phone: phone() }),
      ]) {
        expect(response.statusCode, response.body).toBe(429);
        expect(response.json()).toEqual({
          error: {
            code: 'CONTACT_PHONE_RATE_LIMITED',
            message: 'Too many phone searches or changes. Try again later',
          },
        });
      }
      expect((await success(shop, 'GET', search, 200)).json().items).toEqual([
        expect.objectContaining({ id, phone: number }),
      ]);
    } finally {
      await cache.del(lookup, write, ownerLookup);
    }
  });
  it('quotes Savar, another Dhaka upazila and an outside upazila from the defaults', async () => {
    const shop = await f.shop();
    const zones = await success(shop, 'POST', '/delivery-zones/initialize-defaults', 201);
    const service = app.get(DeliveryService);
    const cases = [
      { areaId: 30260072, name: 'Dhaka suburbs', chargePoisha: 10000, district: 'Dhaka' },
      { areaId: 30260014, name: 'Inside Dhaka', chargePoisha: 6000, district: 'Dhaka' },
      { areaId: 20030004, name: 'Outside Dhaka', chargePoisha: 12000, district: 'Bandarban' },
    ];

    for (const { areaId, name, chargePoisha, district } of cases) {
      const zone = zones.json().items.find((item: { name: string }) => item.name === name);
      expect(zone).toBeDefined();
      await expect(service.calculateDeliveryCharge(shop.id, areaId)).resolves.toEqual({
        deliveryZoneId: zone.id,
        chargePoisha,
        district,
      });
    }
  });
  it('uses the non-owner app role without bypassing row security', async () => {
    const connection = app.get<IsolationFixture['admin']>(DATABASE_CONNECTION);
    const result = await connection.pool.query(
      "select current_user,rolsuper,rolbypassrls,pg_get_userbyid(c.relowner)=current_user as owns_contacts from pg_roles join pg_class c on c.relname='contacts' where rolname=current_user",
    );
    expect(result.rows).toEqual([
      { current_user: 'dakly_app', rolsuper: false, rolbypassrls: false, owns_contacts: false },
    ]);
  });
  it('returns own rows and hides foreign rows without repository filters under every route policy', async () => {
    const { a, b } = await pair();
    const [contactA, contactB] = [await contact(a), await contact(b)];
    const rows: [string, string, string, string][] = [
      ['stores', 'id', a.id, b.id],
      ['memberships', 'id', a.membership, b.membership],
      [
        'knowledge_items',
        'id',
        await knowledgeItem(a, 'ঢাকায় ৬০ টাকা।'),
        await knowledgeItem(b, 'ঢাকার বাইরে ১২০ টাকা।'),
      ],
      ['contacts', 'id', contactA, contactB],
      ['roles', 'id', await role(a), await role(b)],
      ['segments', 'id', await segment(a), await segment(b)],
      ['campaigns', 'id', await campaign(a), await campaign(b)],
      [
        'ownership_transfers',
        'id',
        await withSmsAvailable(() => f.transfer(a)),
        await withSmsAvailable(() => f.transfer(b)),
      ],
      ['support_grants', 'id', (await f.grant(a, false)).id, (await f.grant(b, false)).id],
      ['staff_recovery_history', 'audit_id', await f.recovery(a), await f.recovery(b)],
      ['wallet_ledger', 'id', await smsCredits(a, 10), await smsCredits(b, 20)],
      ['sms_sender_ids', 'id', await smsSender(a), await smsSender(b)],
      ['due_entries', 'id', await dueEntryId(a, contactA), await dueEntryId(b, contactB)],
      ['due_messages', 'id', await dueMessageId(a, contactA), await dueMessageId(b, contactB)],
    ];
    const connection = app.get<IsolationFixture['admin']>(DATABASE_CONNECTION);
    const client = await connection.pool.connect();
    try {
      await client.query('begin');
      for (const [current, ownIndex, foreignIndex] of [
        [a, 2, 3],
        [b, 3, 2],
      ] as const) {
        await client.query("select set_config('app.store_id',$1,true)", [current.id]);
        for (const row of rows) {
          const result = await client.query(`select ${row[1]} as id from ${row[0]}`);
          const ids = result.rows.map((item: { id: string }) => item.id);
          const expected =
            row[0] === 'memberships' ? [row[ownIndex], current.ownerMembership] : [row[ownIndex]];
          expect(ids.sort(), row[0]).toEqual(expected.sort());
          expect(ids, row[0]).not.toContain(row[foreignIndex]);
        }
      }
    } finally {
      await client.query('rollback');
      client.release();
    }
  });
  it('DELETE /products/:productId refuses variants on open orders', async () => {
    const { a, b } = await pair();
    const variantId = await orderVariant(b);
    const { product_id: productId } = await f.row('product_variants', variantId);
    const orderId = await order(b);
    await f.admin.pool.query(
      `insert into order_items (id,store_id,order_id,variant_id,product_name,variant_title,quantity,unit_price_poisha,is_stock_tracked)
       values($1,$2,$3,$4,'Panjabi','Default',1,125000,false)`,
      [randomUUID(), b.id, orderId, variantId],
    );
    await f.admin.pool.query("update product_variants set status='archived' where id=$1", [
      variantId,
    ]);
    const url = `/products/${productId}`;
    expect((await f.request(b.member, 'DELETE', url)).statusCode).toBe(403);
    for (const change of [
      undefined,
      { to: 'on_hold', reason: 'cannot_reach' },
      { to: 'to_pack' },
    ]) {
      if (change) await success(b, 'POST', `/orders/${orderId}/stage`, 200, change);
      const denied = await f.request(b.owner, 'DELETE', url);
      expect(denied.statusCode, denied.body).toBe(409);
      expect(denied.json()).toMatchObject({ error: { code: 'PRODUCT_HAS_OPEN_ORDERS' } });
      expect(await f.row('products', productId)).not.toMatchObject({ status: 'archived' });
    }
    await hidden(a, 'DELETE', (id) => `/products/${id}`, productId);
    await success(b, 'POST', `/orders/${orderId}/stage`, 200, {
      to: 'cancelled',
      reason: 'customer_cancelled',
    });
    await success(b, 'DELETE', url, 204);
    expect(await f.row('products', productId)).toMatchObject({ status: 'archived' });
  });

  it('DELETE /products/:productId races new order creation', async () => {
    const { b } = await pair();
    const variantId = await orderVariant(b);
    const { product_id: productId } = await f.row('product_variants', variantId);
    await deliveryZone(b);
    await f.admin.pool.query('insert into store_counters(store_id) values ($1)', [b.id]);
    const startRequests = () =>
      Promise.allSettled([
        f.request(
          b.owner,
          'POST',
          '/orders',
          {
            buyer: { name: 'Rahim' },
            recipient: { name: 'Rahim', phone: b.owner.phone, address: 'Mirpur', areaId: 301 },
            items: [{ variantId, quantity: 1 }],
          },
          { 'idempotency-key': randomUUID() },
        ),
        f.request(b.owner, 'DELETE', `/products/${productId}`),
      ]);
    const lock = await f.admin.pool.connect();
    let requests: ReturnType<typeof startRequests> | undefined;
    try {
      await lock.query('begin');
      const {
        rows: [session],
      } = await lock.query<{ pid: number }>('select pg_backend_pid() as pid');
      await lock.query('select id from product_variants where id=$1 for no key update', [
        variantId,
      ]);
      requests = startRequests();
      await expect
        .poll(async () => {
          const {
            rows: [blocked],
          } = await f.admin.pool.query<{ total: string }>(
            `with recursive waiting(pid) as (
             select $1::int
             union
             select activity.pid from pg_stat_activity activity
             join waiting on waiting.pid=any(pg_blocking_pids(activity.pid))
           ) select count(*)-1 as total from waiting`,
            [session!.pid],
          );
          return Number(blocked!.total);
        })
        .toBe(2);
    } finally {
      let rolledBack = false;
      try {
        await lock.query('rollback');
        rolledBack = true;
      } finally {
        lock.release(!rolledBack);
        await requests;
      }
    }
    const [creation, archive] = (await requests)!;
    if (creation.status === 'rejected') throw creation.reason;
    if (archive.status === 'rejected') throw archive.reason;
    const created = creation.value;
    const archived = archive.value;
    if (created.statusCode === 201) {
      expect(archived.statusCode, archived.body).toBe(409);
      expect(archived.json()).toMatchObject({ error: { code: 'PRODUCT_HAS_OPEN_ORDERS' } });
    } else {
      expect(archived.statusCode, archived.body).toBe(204);
      expect(created.statusCode, created.body).toBe(404);
      expect(created.json()).toMatchObject({ error: { code: 'PRODUCT_VARIANT_NOT_FOUND' } });
    }
  });
  it('PATCH /products/:productId reorders options without changing variant IDs, stock or prices', async () => {
    const shop = await f.shop();
    const created = (
      await success(shop, 'POST', '/products', 201, {
        name: 'Cotton T-shirt',
        pricePoisha: 120000,
        options: [
          { name: 'Color', values: ['Black', 'White'] },
          { name: 'Size', values: ['S', 'M'] },
        ],
        variants: [
          {
            optionValues: { Color: 'Black', Size: 'M' },
            sku: 'BLACK-M',
            priceOverridePoisha: 135000,
          },
          { optionValues: { Color: 'White', Size: 'S' }, sku: 'WHITE-S' },
        ],
      })
    ).json<ProductResponse>();
    await success(shop, 'POST', `/variants/${created.variants[0]!.id}/stock-adjustments`, 204, {
      quantity: 7,
      reason: 'Counted the shelf',
    });

    const url = `/products/${created.id}`;
    await success(shop, 'PATCH', url, 200, {
      options: [...created.options].reverse(),
      variants: [...created.variants]
        .reverse()
        .map(({ id, optionValues, sku, priceOverridePoisha, costPoisha, lowStockThreshold }) => ({
          id,
          optionValues,
          sku,
          priceOverridePoisha,
          costPoisha,
          lowStockThreshold,
        })),
    });

    const updated = (await success(shop, 'GET', url, 200)).json<ProductResponse>();
    expect(updated.options.map(({ name }) => name)).toEqual(['Size', 'Color']);
    expect(updated.variants.map(({ title }) => title)).toEqual(['S / White', 'M / Black']);
    expect(updated.variants).toMatchObject([
      { id: created.variants[1]!.id, sku: 'WHITE-S', pricePoisha: 120000, onHand: 0 },
      { id: created.variants[0]!.id, sku: 'BLACK-M', pricePoisha: 135000, onHand: 7 },
    ]);
  });

  it('PATCH /products/:productId keeps a variant that an open order uses', async () => {
    const { b } = await pair();
    const created = await success(b, 'POST', '/products', 201, {
      name: 'টি-শার্ট',
      pricePoisha: 100000,
      isStockTracked: false,
      options: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [{ optionValues: { Size: 'S' } }, { optionValues: { Size: 'M' } }],
    });
    const product = created.json();
    const [small, medium] = product.variants as { id: string }[];
    const orderId = await order(b);
    await f.admin.pool.query(
      `insert into order_items (id,store_id,order_id,variant_id,product_name,variant_title,quantity,unit_price_poisha,is_stock_tracked)
       values($1,$2,$3,$4,'টি-শার্ট','S',1,100000,false)`,
      [randomUUID(), b.id, orderId, small!.id],
    );
    const url = `/products/${product.id}`;
    const keepMediumOnly = {
      options: [{ name: 'Size', values: ['M'] }],
      variants: [{ id: medium!.id, optionValues: { Size: 'M' } }],
    };
    const denied = await f.request(b.owner, 'PATCH', url, keepMediumOnly);
    expect(denied.statusCode, denied.body).toBe(409);
    expect(denied.json()).toMatchObject({ error: { code: 'PRODUCT_VARIANT_IN_OPEN_ORDERS' } });
    await success(b, 'POST', `/orders/${orderId}/stage`, 200, {
      to: 'cancelled',
      reason: 'customer_cancelled',
    });
    await success(b, 'PATCH', url, 200, keepMediumOnly);
  });
  it('requires one photo for a story draft even without any targets', async () => {
    const shop = await f.shop();
    const story = await f.request(
      shop.owner,
      'POST',
      '/posts',
      { kind: 'story' },
      { 'idempotency-key': randomUUID() },
    );
    expect(story.statusCode, story.body).toBe(400);
    expect(story.json().error.code).toBe('POST_PHOTOS_REQUIRED');
  });

  it('keeps post media in its own store on create and edit', async () => {
    const { a, b } = await pair();
    const foreignPhoto = await seedPostPhoto(a);
    const ownPhoto = await seedPostPhoto(b);
    const channelConnectionId = await seedChannel(b, 'instagram');
    const targets = [{ channelConnectionId, captionOverride: null }];
    const send = (mediaFileId: string) =>
      f.request(
        b.owner,
        'POST',
        '/posts',
        { mediaFileIds: [mediaFileId], targets },
        { 'idempotency-key': randomUUID() },
      );
    const own = await send(ownPhoto);
    expect(own.statusCode, own.body).toBe(201);
    const url = `/posts/${own.json().id}`;
    for (const mediaFileId of [foreignPhoto, randomUUID()]) {
      const rejectedCreate = await send(mediaFileId);
      const rejectedEdit = await f.request(b.owner, 'PATCH', url, { mediaFileIds: [mediaFileId] });
      for (const rejected of [rejectedCreate, rejectedEdit]) {
        expect(rejected.statusCode, rejected.body).toBe(404);
        expect(rejected.json().error.code).toBe('POST_MEDIA_NOT_FOUND');
      }
    }
    expect((await success(b, 'GET', url, 200)).json().mediaFileIds).toEqual([ownPhoto]);
  });

  it('keeps an unchanged expired photo editable in a Facebook draft', async () => {
    const shop = await f.shop();
    const fileId = await seedPostPhoto(shop);
    const channelConnectionId = await seedChannel(shop);
    const draft = await f.request(
      shop.owner,
      'POST',
      '/posts',
      {
        mediaFileIds: [fileId],
        targets: [{ channelConnectionId, captionOverride: null }],
      },
      { 'idempotency-key': randomUUID() },
    );
    expect(draft.statusCode, draft.body).toBe(201);
    await f.admin.pool.query('update files set expires_at=$1 where store_id=$2 and id=$3', [
      new Date('2000-01-01T00:00:00Z'),
      shop.id,
      fileId,
    ]);
    const edited = await success(shop, 'PATCH', `/posts/${draft.json().id}`, 200, {
      caption: 'নতুন পাঞ্জাবি',
    });
    expect(edited.json()).toMatchObject({ caption: 'নতুন পাঞ্জাবি', mediaFileIds: [fileId] });
  });

  it('requires JPEG photos before saving or approving an Instagram target', async () => {
    const shop = await f.shop();
    const page = await seedChannel(shop);
    const instagram = await seedChannel(shop, 'instagram');
    const mediaFileIds = [await seedPostPhoto(shop, 'image/png')];
    const create = (channelConnectionId: string) =>
      f.request(
        shop.owner,
        'POST',
        '/posts',
        {
          mediaFileIds,
          isAiWritten: true,
          targets: [{ channelConnectionId, captionOverride: null }],
        },
        { 'idempotency-key': randomUUID() },
      );
    const rejected = await create(instagram);
    expect(rejected.statusCode, rejected.body).toBe(400);
    expect(rejected.json().error.code).toBe('POST_INSTAGRAM_PHOTO_FORMAT');

    const draft = await create(page);
    expect(draft.statusCode, draft.body).toBe(201);
    await f.admin.pool.query(
      'update post_targets set channel_connection_id=$1 where store_id=$2 and post_id=$3',
      [instagram, shop.id, draft.json().id],
    );
    const approve = await f.request(shop.owner, 'POST', `/posts/${draft.json().id}/approve`);
    expect(approve.statusCode, approve.body).toBe(400);
    expect(approve.json().error.code).toBe('POST_INSTAGRAM_PHOTO_FORMAT');
  });

  it('validates each Instagram caption and keeps AI provenance when edited', async () => {
    const shop = await f.shop();
    const channelConnectionId = await seedChannel(shop, 'instagram');
    const common = {
      caption: 'ক'.repeat(2_201),
      mediaFileIds: [await seedPostPhoto(shop)],
      isAiWritten: true,
    };
    const send = (captionOverride: string | null) =>
      f.request(
        shop.owner,
        'POST',
        '/posts',
        { ...common, targets: [{ channelConnectionId, captionOverride }] },
        { 'idempotency-key': randomUUID() },
      );
    const fallback = await send(null);
    expect(fallback.statusCode, fallback.body).toBe(400);
    expect(fallback.json().error.code).toBe('POST_CAPTION_TOO_LONG');
    const hashtags = await send('#নতুন '.repeat(31));
    expect(hashtags.statusCode, hashtags.body).toBe(400);
    expect(hashtags.json().error.code).toBe('POST_TOO_MANY_HASHTAGS');
    const created = await send('');
    expect(created.statusCode, created.body).toBe(201);
    const edited = await success(shop, 'PATCH', `/posts/${created.json().id}`, 200, {
      caption: 'ঈদের পাঞ্জাবি',
      isAiWritten: false,
    });
    expect(edited.json()).toMatchObject({
      caption: 'ঈদের পাঞ্জাবি',
      isAiWritten: true,
      targets: [{ channelConnectionId, captionOverride: '', status: 'waiting_approval' }],
    });
  });

  it('keeps another team member’s draft private and keeps team drafts read only', async () => {
    const shop = await f.shop();
    const id = await postDraft(shop, await seedChannel(shop));
    const url = `/posts/${id}`;
    await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
      shop.membership,
    ]);
    expect((await f.request(shop.member, 'GET', url)).statusCode).toBe(404);
    expect((await f.request(shop.member, 'PATCH', url, { caption: 'ঈদ' })).statusCode).toBe(404);
    await f.admin.pool.query("update memberships set built_in_role='admin' where id=$1", [
      shop.membership,
    ]);
    const teamDrafts = await f.request(shop.member, 'GET', '/posts?drafts=team');
    expect(teamDrafts.statusCode, teamDrafts.body).toBe(200);
    expect(teamDrafts.json().items).toMatchObject([{ id }]);
    expect((await f.request(shop.member, 'GET', url)).statusCode).toBe(200);
    expect((await f.request(shop.member, 'DELETE', url)).statusCode).toBe(404);
  });

  it('pages drafts in order and ignores a cursor from another store', async () => {
    const { a, b } = await pair();
    const channel = await seedChannel(b);
    const older = await postDraft(b, channel);
    const newer = await postDraft(b, channel);
    const foreign = await postDraft(a, await seedChannel(a));
    const first = (await success(b, 'GET', '/posts?limit=1', 200)).json();
    expect(first).toMatchObject({ items: [{ id: newer }], nextCursor: newer });
    const next = await success(b, 'GET', `/posts?limit=1&cursor=${first.nextCursor}`, 200);
    expect(next.json()).toMatchObject({ items: [{ id: older }], nextCursor: null });
    expect((await success(b, 'GET', `/posts?cursor=${foreign}`, 200)).json().items).toEqual([]);
  });

  it('records one draft and audit entry for concurrent creates with the same key', async () => {
    const shop = await f.shop();
    const key = { 'idempotency-key': randomUUID() };
    const send = (caption: string) => f.request(shop.owner, 'POST', '/posts', { caption }, key);
    const [first, second] = await Promise.all([send('নতুন পাঞ্জাবি'), send('নতুন পাঞ্জাবি')]);
    expect(first.statusCode, first.body).toBe(201);
    expect(second.statusCode, second.body).toBe(201);
    expect(second.json().id).toBe(first.json().id);
    const repeated = await send('ঈদের পাঞ্জাবি');
    expect(repeated.statusCode, repeated.body).toBe(201);
    expect(repeated.json()).toMatchObject({ id: first.json().id, caption: 'নতুন পাঞ্জাবি' });
    const audits = await f.admin.pool.query(
      'select action from audit_log where store_id=$1 and entity_id=$2 order by created_at',
      [shop.id, first.json().id],
    );
    expect(audits.rows).toEqual([{ action: 'post.created' }]);
  });

  it('refuses to approve or schedule an empty Facebook target', async () => {
    const shop = await f.shop();
    const post = await postDraft(shop, await seedChannel(shop));
    const approve = await f.request(shop.owner, 'POST', `/posts/${post}/approve`);
    const schedule = await f.request(shop.owner, 'POST', `/posts/${post}/schedule`, {
      nextSlot: true,
    });
    for (const reply of [approve, schedule]) {
      expect(reply.statusCode, reply.body).toBe(400);
      expect(reply.json().error.code).toBe('POST_CONTENT_REQUIRED');
    }
    expect(await f.row('posts', post)).toMatchObject({ approved_at: null });
  });

  it('uses a saved account slot when adding a draft to the queue', async () => {
    const shop = await f.shop();
    const channelConnectionId = await seedChannel(shop);
    const minute = 60_000;
    const scheduledFor = Math.ceil((Date.now() + 45 * minute) / minute) * minute;
    const local = new Date(scheduledFor + 360 * minute);
    await success(shop, 'PUT', '/posts/queue-slots', 200, {
      channelConnectionId,
      slots: [{ weekday: local.getUTCDay(), time: local.toISOString().slice(11, 16) }],
    });
    const post = await postDraft(shop, channelConnectionId, null);
    const queued = await success(shop, 'POST', `/posts/${post}/schedule`, 200, { nextSlot: true });
    expect(queued.json().targets).toMatchObject([
      { scheduledFor: new Date(scheduledFor).toISOString() },
    ]);
  });

  it('reserves the next free local posting time when two drafts use the same account', async () => {
    const shop = await f.shop();
    await f.admin.pool.query("update stores set time_zone='Asia/Kathmandu' where id=$1", [shop.id]);
    const connection = await seedChannel(shop);
    const first = await postDraft(shop, connection, null);
    const second = await postDraft(shop, connection, null);
    const cutoff = 15 * 60_000;
    const started = Date.now();
    const scheduled = await Promise.all(
      [first, second].map((id) =>
        success(shop, 'POST', `/posts/${id}/schedule`, 200, { nextSlot: true }),
      ),
    );
    const [earlier, later] = scheduled
      .map((reply) => Date.parse(reply.json().targets[0].scheduledFor))
      .sort((left, right) => left - right);
    const localTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kathmandu',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const earlierTime = localTime.format(earlier);
    const laterTime = localTime.format(later);
    expect([earlierTime, laterTime].sort()).toEqual(['12:30', '20:30']);
    const hour = 60 * 60_000;
    expect(earlier).toBeGreaterThanOrEqual(started + cutoff);
    expect(earlier! - (earlierTime === '12:30' ? 16 : 8) * hour).toBeLessThan(Date.now() + cutoff);
    expect(later! - earlier!).toBe((earlierTime === '12:30' ? 8 : 16) * hour);
  });

  it.each(['admin', 'marketer'] as const)('lets a %s approve their own AI draft', async (role) => {
    const shop = await f.shop();
    await f.admin.pool.query('update memberships set built_in_role=$1 where id=$2', [
      role,
      shop.membership,
    ]);
    const id = await aiPostDraft(shop, shop.member);
    const approved = await f.request(shop.member, 'POST', `/posts/${id}/approve`);
    expect(approved.statusCode, approved.body).toBe(200);
    expect(approved.json()).toMatchObject({ approvedByUserId: shop.member.id });
  });

  it('refuses AI approval from a custom social editor and a support agent', async () => {
    const shop = await f.shop();
    const roleId = (
      await success(shop, 'POST', '/roles', 201, {
        name: 'পোস্ট সম্পাদক',
        permissions: { ...permissions, areas: { social: 'edit' } },
      })
    ).json().id;
    await f.admin.pool.query('update memberships set built_in_role=null, role_id=$1 where id=$2', [
      roleId,
      shop.membership,
    ]);
    const id = await aiPostDraft(shop, shop.member);
    const rejected = await f.request(shop.member, 'POST', `/posts/${id}/approve`);
    expect(rejected.statusCode, rejected.body).toBe(403);
    expect(rejected.json().error.code).toBe('POST_APPROVAL_REQUIRED');
    const schedule = await f.request(shop.member, 'POST', `/posts/${id}/schedule`, {
      scheduledFor: '2099-11-20T20:30:00+06:00',
    });
    expect(schedule.statusCode, schedule.body).toBe(403);
    expect(schedule.json().error.code).toBe('POST_APPROVAL_REQUIRED');
    await f.admin.pool.query(
      "update memberships set built_in_role='support_agent', role_id=null where id=$1",
      [shop.membership],
    );
    expect((await f.request(shop.member, 'POST', `/posts/${id}/approve`)).statusCode).toBe(403);
    expect(await f.row('posts', id)).toMatchObject({ approved_at: null });
  });

  it('keeps a draft create key private to its creator', async () => {
    const shop = await f.shop();
    await f.admin.pool.query("update memberships set built_in_role='marketer' where id=$1", [
      shop.membership,
    ]);
    const key = { 'idempotency-key': randomUUID() };
    const owner = await f.request(shop.owner, 'POST', '/posts', { caption: 'ঈদ' }, key);
    const member = await f.request(shop.member, 'POST', '/posts', { caption: 'শাড়ি' }, key);
    expect(owner.statusCode, owner.body).toBe(201);
    expect(member.statusCode, member.body).toBe(201);
    expect(member.json().id).not.toBe(owner.json().id);
    expect(member.json().caption).toBe('শাড়ি');
  });

  for (const [route, run] of fixtures) it(route, run);
});

async function seedSuggestion(shop: Shop) {
  const conversationId = await seedConversation(shop);
  const { rows } = await f.admin.pool.query(
    `insert into answer_suggestions(id,store_id,conversation_id,status,question,answer,keywords)
     values(gen_random_uuid(),$1,$2,'pending','Exchange kora jabe?','জি, সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়।','{exchange}')
     returning id`,
    [shop.id, conversationId],
  );
  return rows[0].id as string;
}

fixture('GET /ai-agent/suggested-answers', async () => {
  const { a, b } = await pair();
  const foreign = await seedSuggestion(a);
  const own = await seedSuggestion(b);
  const items = (await success(b, 'GET', '/ai-agent/suggested-answers', 200)).json().items;
  expect(items.map((item: { id: string }) => item.id)).toEqual([own]);
  expect(items.map((item: { id: string }) => item.id)).not.toContain(foreign);
});

fixture('POST /ai-agent/suggested-answers/:id/approve', async () => {
  const { a, b } = await pair();
  const foreign = await seedSuggestion(a);
  const own = await seedSuggestion(b);
  const url = (id: string) => `/ai-agent/suggested-answers/${id}/approve`;
  const body = () => ({
    question: 'Exchange kora jabe?',
    answer: 'জি, সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়।',
    keywords: ['exchange'],
  });
  await hidden(b, 'POST', url, foreign, body);
  await success(b, 'POST', url(own), 400, { ...body(), storeId: a.id });
  await success(b, 'POST', url(own), 204, body());
  const { rows: taught } = await f.admin.pool.query(
    'select question from knowledge_items where store_id = $1',
    [b.id],
  );
  expect(taught).toEqual([{ question: 'Exchange kora jabe?' }]);
  expect(await f.row('answer_suggestions', own)).toMatchObject({ status: 'approved' });
  expect(await f.row('answer_suggestions', foreign)).toMatchObject({ status: 'pending' });
  await success(b, 'POST', url(own), 409, body());
});

fixture('POST /ai-agent/suggested-answers/:id/dismiss', async () => {
  const { a, b } = await pair();
  const foreign = await seedSuggestion(a);
  const own = await seedSuggestion(b);
  const url = (id: string) => `/ai-agent/suggested-answers/${id}/dismiss`;
  await hidden(b, 'POST', url, foreign);
  await success(b, 'POST', url(own), 204);
  expect(await f.row('answer_suggestions', own)).toMatchObject({ status: 'dismissed' });
  expect(await f.row('answer_suggestions', foreign)).toMatchObject({ status: 'pending' });
  await success(b, 'POST', url(own), 409);
  const items = (await success(b, 'GET', '/ai-agent/suggested-answers', 200)).json().items;
  expect(items).toEqual([]);
});
