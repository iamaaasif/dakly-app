import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { changeProductSchema, createProductSchema } from '@dakly/contracts/products';
import type { StoreAccess } from '@dakly/contracts/team';
import { createDatabase } from '@dakly/db/client';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { TenantDatabase } from '../platform/database/tenant-database';
import { OutboxRepository } from '../platform/outbox/outbox.repository';
import { OutboxService } from '../platform/outbox/outbox.service';
import { StoresService } from '../stores/stores.service';
import { TeamService } from '../team/team.service';
import { ProductBrandsRepository } from './product-brands.repository';
import { ProductBrandsService } from './product-brands.service';
import { ProductCategoriesRepository } from './product-categories.repository';
import { ProductCategoriesService } from './product-categories.service';
import { ProductCollectionsRepository } from './product-collections.repository';
import { ProductCollectionsService } from './product-collections.service';
import { ProductDuplicateService } from './product-duplicate.service';
import { ProductListService } from './product-list.service';
import { ProductOrderVariantsRepository } from './product-order-variants.repository';
import { ProductOrganisationService } from './product-organisation.service';
import { ProductTagsRepository } from './product-tags.repository';
import { ProductTagsService } from './product-tags.service';
import { ProductsController } from './products.controller';
import { ProductsRepository } from './products.repository';
import { ProductsService } from './products.service';

const actor = { kind: 'system' } as const;
const productEditor: StoreAccess = {
  role: 'owner',
  areas: { products: 'edit' },
  seeFullPhone: true,
  exportLists: true,
  refund: true,
};
const instant = new Date('2026-11-17T08:00:00Z');

describe('ProductsService with Postgres', () => {
  const f = new OwnerIsolationFixture();
  const app = createDatabase(process.env.DATABASE_URL!);
  const tenant = new TenantDatabase(app.db);
  const transaction = new StoreTransaction(tenant);
  const repository = new ProductsRepository(tenant);
  const categories = new ProductCategoriesService(
    new ProductCategoriesRepository(tenant),
    transaction,
  );
  const brands = new ProductBrandsService(new ProductBrandsRepository(tenant), transaction);
  const tags = new ProductTagsService(new ProductTagsRepository(tenant));
  const collections = new ProductCollectionsService(new ProductCollectionsRepository(tenant));
  const organisation = new ProductOrganisationService(tags, collections);
  const stores = {
    settings: async (storeId: string) => ({
      id: storeId,
      name: 'Fixture store',
      slug: null,
      extensions: [],
      legalName: null,
      businessType: null,
      phone: null,
      email: null,
      address: null,
      district: null,
      vatBin: null,
      tradeLicenceNumber: null,
      sending: {
        quietHours: { startHour: 21, endHour: 9 },
        frequencyCap: { perChannelPerDay: 1, perSevenDays: 3 },
        onlyOwnersAndAdminsApprove: true,
        sms: { quietHoursOn: true, dailyLimit: { on: true, perDay: 2000 } },
        whatsapp: { quietHoursOn: true, dailyLimit: { on: true, perDay: 1000 } },
      },
      stock: { lowStockThreshold: 3 },
    }),
  } as StoresService;
  const sales = { unitsToConfirm: async () => [] } as never;
  const service = new ProductsService(
    repository,
    new ProductOrderVariantsRepository(tenant),
    transaction,
    new OutboxService(new OutboxRepository(app.db, tenant), transaction),
    { now: () => instant } as Clock,
    stores,
    {} as FileStorageDriver,
    categories,
    brands,
    sales,
    organisation,
    { attach: async () => undefined } as never,
  );
  const ownerRepository = new ProductsRepository(f.tenant);
  const team = new TeamService({} as ConstructorParameters<typeof TeamService>[0]);
  const lists = new ProductListService(service, repository, sales, stores);
  const duplicates = new ProductDuplicateService(repository, service);
  const controller = new ProductsController(service, team, duplicates, lists);
  beforeAll(() => f.setup());
  afterAll(async () => {
    for (const table of [
      'outbox_events',
      'product_collection_links',
      'product_collections',
      'product_tag_links',
      'product_tags',
      'product_variants',
      'products',
      'product_categories',
      'product_brands',
    ])
      await f.connection.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [
        [f.a, f.b],
      ]);
    await app.pool.end();
    await f.close();
  });

  it('saves variant barcodes and preserves them on edits that omit the barcode', async () => {
    const options = [{ name: 'Size', values: ['S', 'M'] }];
    const created = await service.create(
      f.a,
      createProductSchema.parse({
        name: 'Barcode test shirt',
        options,
        variants: [
          { optionValues: { Size: 'S' }, sku: 'BC-S', barcode: '0012345678905' },
          { optionValues: { Size: 'M' }, sku: 'BC-M', barcode: '0009' },
        ],
      }),
      actor,
    );
    const [small, medium] = created.variants;
    expect([small?.barcode, medium?.barcode]).toEqual(['0012345678905', '0009']);
    const updated = await service.edit(
      f.a,
      created.id,
      changeProductSchema.parse({
        options,
        variants: [
          { id: small!.id, optionValues: small!.optionValues, sku: 'BC-S', costPoisha: 1000 },
          { id: medium!.id, optionValues: medium!.optionValues, sku: 'BC-M', barcode: null },
        ],
      }),
      actor,
    );
    expect(updated.variants.map(({ barcode }) => barcode)).toEqual(['0012345678905', null]);
  });

  it('creates exactly one default variant, inherits price and emits an event atomically', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({
        name: 'পাঞ্জাবি',
        pricePoisha: 125050,
        aliases: ['panjabi', 'পাঞ্জাবি'],
      }),
      actor,
    );
    expect(product).toMatchObject({
      name: 'পাঞ্জাবি',
      aliases: ['panjabi', 'পাঞ্জাবি'],
      createdAt: instant.toISOString(),
    });
    expect(product.variants).toEqual([
      expect.objectContaining({
        title: 'Default',
        isDefault: true,
        pricePoisha: 125050,
        available: 0,
      }),
    ]);
    const events = await f.connection.pool.query(
      'select payload from outbox_events where store_id=$1 and type=$2',
      [f.a, 'product.updated'],
    );
    expect(events.rows.map((row) => row.payload)).toContainEqual({ productId: product.id });
  });

  it('only exposes negotiation prices to product editors', async () => {
    const settings = {
      negotiationEnabled: true,
      negotiationOpeningPoisha: 180025,
      negotiationFloorPoisha: 150050,
    };
    const input = createProductSchema.parse({
      name: 'Negotiable panjabi',
      pricePoisha: 200000,
      ...settings,
    });
    const product = await service.create(f.a, input, actor);
    const viewer = {
      ...productEditor,
      role: 'custom' as const,
      areas: { products: 'view' as const },
    };

    expect(await controller.getById(f.a, productEditor, product.id)).toMatchObject(settings);
    expect(
      (await controller.list(f.a, productEditor, { limit: 1, search: input.name })).items[0],
    ).toMatchObject(settings);
    const publicViews = [
      await controller.getById(f.a, viewer, product.id),
      (await controller.list(f.a, viewer, { limit: 1, search: input.name })).items[0],
      await service.getById(f.a, product.id),
      await service.getForChat(f.a, product.id),
      await service.getForOrderLink(f.a, product.id),
    ];
    for (const view of publicViews) {
      expect(view).toHaveProperty('id', product.id);
      expect(view).not.toHaveProperty('negotiationOpeningPoisha');
      expect(view).not.toHaveProperty('negotiationFloorPoisha');
    }
  });

  it('validates changes against the saved prices and the resulting variant list', async () => {
    const input = createProductSchema.parse({
      name: 'Price changes',
      pricePoisha: 200000,
      negotiationEnabled: true,
      negotiationOpeningPoisha: 170000,
      negotiationFloorPoisha: 140000,
    });
    const product = await service.create(f.a, input, actor);
    const variant = {
      id: product.variants[0]!.id,
      optionValues: {},
      sku: null,
      priceOverridePoisha: 175000,
      costPoisha: null,
      lowStockThreshold: null,
    };
    await expect(
      service.edit(f.a, product.id, { pricePoisha: 170000 }, actor),
    ).rejects.toMatchObject({ code: 'PRODUCT_NEGOTIATION_OPENING_PRICE' });
    await expect(
      service.edit(f.a, product.id, { negotiationFloorPoisha: 180000 }, actor),
    ).rejects.toMatchObject({ code: 'PRODUCT_NEGOTIATION_FLOOR_PRICE' });
    await expect(
      service.edit(f.a, product.id, { options: [], variants: [variant] }, actor),
    ).rejects.toMatchObject({ code: 'PRODUCT_NEGOTIATION_VARIANT_PRICE' });
    const edited = await service.edit(
      f.a,
      product.id,
      {
        negotiationEnabled: false,
        options: [],
        variants: [variant],
      },
      actor,
    );
    expect(edited).toMatchObject({ pricePoisha: 200000, negotiationEnabled: false });
    await expect(
      service.edit(f.a, product.id, { negotiationEnabled: true }, actor),
    ).rejects.toMatchObject({ code: 'PRODUCT_NEGOTIATION_VARIANT_PRICE' });
    expect(await controller.getById(f.a, productEditor, product.id)).toMatchObject({
      negotiationEnabled: false,
      negotiationOpeningPoisha: 170000,
      negotiationFloorPoisha: 140000,
    });
  });

  it('charges each variant sale price and keeps it through a legacy edit', async () => {
    const input = createProductSchema.parse({
      name: 'Variant sale pricing',
      options: [{ name: 'Size', values: ['M', 'L'] }],
      variants: [
        { optionValues: { Size: 'M' }, priceOverridePoisha: 150000, salePricePoisha: 110000 },
        { optionValues: { Size: 'L' }, priceOverridePoisha: 170000 },
      ],
    });
    const product = await service.create(f.a, input, actor);
    expect(product.variants[0]).toMatchObject({
      priceOverridePoisha: 150000,
      salePricePoisha: 110000,
      pricePoisha: 110000,
      compareAtPricePoisha: 150000,
    });
    expect(product.variants[1]).toMatchObject({ pricePoisha: 170000, compareAtPricePoisha: null });
    const link = await service.getForOrderLink(f.a, product.id);
    expect(link.variants[0]).toMatchObject({ pricePoisha: 110000, compareAtPricePoisha: 150000 });
    const chat = await service.getForChat(f.a, product.id);
    expect(chat.variants[0]?.pricePoisha).toBe(110000);
    const rows = await service.orderVariants(f.a, [product.variants[0]!.id], [], true);
    expect(rows[0]?.unitPricePoisha).toBe(110000);
    const legacy = input.variants.map(({ salePricePoisha: _sale, ...row }, index) => ({
      ...row,
      id: product.variants[index]!.id,
    }));
    await service.edit(f.a, product.id, { options: input.options, variants: legacy }, actor);
    const edited = await service.getById(f.a, product.id);
    expect(edited.variants[0]?.salePricePoisha).toBe(110000);
    const cleared = await service.edit(
      f.a,
      product.id,
      {
        options: input.options,
        variants: legacy.map((row) => ({ ...row, salePricePoisha: null })),
      },
      actor,
    );
    expect(cleared.variants[0]).toMatchObject({ pricePoisha: 150000, compareAtPricePoisha: null });
  });

  it('edits variant prices while preserving variant ids and stock', async () => {
    const input = createProductSchema.parse({
      name: 'কুর্তি',
      pricePoisha: 0,
      options: [{ name: 'Size', values: ['M', 'L'] }],
      variants: [
        { optionValues: { Size: 'M' }, priceOverridePoisha: 60000 },
        { optionValues: { Size: 'L' }, priceOverridePoisha: null },
      ],
    });
    const product = await service.create(f.a, input, actor);
    const id = product.variants[0]!.id;
    await f.connection.pool.query('update product_variants set on_hand=5,reserved=2 where id=$1', [
      id,
    ]);
    const edited = await service.edit(
      f.a,
      product.id,
      {
        ...input,
        pricePoisha: 50000,
        variants: product.variants.map((variant) => ({ ...variant, priceOverridePoisha: null })),
      },
      actor,
    );
    expect(edited.variants[0]).toMatchObject({
      id,
      pricePoisha: 50000,
      onHand: 5,
      reserved: 2,
      available: 3,
    });
    expect(product.variants.map((variant) => variant.pricePoisha)).toEqual([60000, 0]);
  });

  it('preserves price, aliases and variants on a name-only edit', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({
        name: 'Before edit',
        pricePoisha: 42000,
        aliases: ['kurti'],
        variants: [{ sku: 'KEEP' }],
      }),
      actor,
    );
    const edited = await service.edit(f.a, product.id, { name: 'After edit' }, actor);
    expect(edited).toMatchObject({ name: 'After edit', pricePoisha: 42000, aliases: ['kurti'] });
    expect(edited.variants).toEqual(product.variants);
  });

  it('refuses a stale save without changing the product, variants or events', async () => {
    const input = createProductSchema.parse({ name: 'Versioned product', pricePoisha: 50000 });
    const loaded = await service.create(f.a, input, actor);
    expect(loaded.version).toBe(1);
    const fresh = await service.edit(
      f.a,
      loaded.id,
      { name: 'Saved elsewhere', expectedVersion: loaded.version },
      actor,
    );
    expect(fresh).toMatchObject({ version: 2, name: 'Saved elsewhere', pricePoisha: 50000 });
    const variant = loaded.variants[0]!;
    await expect(
      service.edit(
        f.a,
        loaded.id,
        {
          expectedVersion: loaded.version,
          pricePoisha: 100,
          options: [],
          variants: [{ ...input.variants[0]!, id: variant.id, sku: 'STALE' }],
        },
        actor,
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_CHANGED', status: 409 });
    expect(await service.getById(f.a, loaded.id, true)).toEqual(fresh);
    const events = await f.connection.pool.query(
      "select id from outbox_events where store_id=$1 and type='product.updated' and payload->>'productId'=$2",
      [f.a, loaded.id],
    );
    expect(events.rows).toHaveLength(2);

    await expect(
      service.edit(f.a, loaded.id, { status: 'hidden', expectedVersion: loaded.version }, actor),
    ).rejects.toMatchObject({ code: 'PRODUCT_CHANGED', status: 409 });
    const hidden = await service.edit(
      f.a,
      loaded.id,
      { status: 'hidden', expectedVersion: fresh.version },
      actor,
    );
    expect(hidden).toMatchObject({ status: 'hidden', version: 3 });
  });

  it('keeps the default variant when details change without explicit variants', async () => {
    const input = createProductSchema.parse({ name: 'স্যান্ডেল' });
    const product = await service.create(f.a, input, actor);
    const edited = await service.edit(f.a, product.id, { ...input, pricePoisha: 20000 }, actor);
    expect(edited.variants.map((variant) => variant.id)).toEqual([product.variants[0]!.id]);
  });

  it('hides foreign ids under RLS and with owner connections', async () => {
    const input = createProductSchema.parse({ name: 'রিনার শাড়ি' });
    const product = await service.create(f.a, input, actor);
    await expect(service.getById(f.b, product.id)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
    expect(await ownerRepository.findById(f.b, product.id)).toBeUndefined();
    expect(await ownerRepository.findVariants(f.b, [product.id])).toEqual([]);
    expect(await ownerRepository.update(f.b, product.id, input, instant)).toBeUndefined();
    expect(await ownerRepository.archive(f.b, product.id, instant)).toBe(false);
    expect(await service.getById(f.a, product.id)).toMatchObject({ name: 'রিনার শাড়ি' });
  });

  it('rolls back product edits and events when a variant does not belong to the product', async () => {
    const input = createProductSchema.parse({ name: 'শাড়ি' });
    const product = await service.create(f.a, input, actor);
    const before = await f.row('products', product.id);
    const count = async () =>
      (
        await f.connection.pool.query(
          'select count(*)::int as count from outbox_events where store_id=$1',
          [f.a],
        )
      ).rows[0].count;
    const events = await count();
    await expect(
      service.edit(
        f.a,
        product.id,
        {
          ...input,
          name: 'Changed',
          variants: [
            {
              id: randomUUID(),
              optionValues: {},
              sku: null,
              costPoisha: null,
              priceOverridePoisha: null,
            },
          ],
        },
        actor,
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_VARIANT_NOT_FOUND' });
    expect(await f.row('products', product.id)).toEqual(before);
    expect(await count()).toBe(events);
  });

  it('rejects a duplicate SKU without leaving a product or an event', async () => {
    const input = createProductSchema.parse({ name: 'SKU product', variants: [{ sku: 'P-100' }] });
    await service.create(f.a, input, actor);
    await expect(service.create(f.a, input, actor)).rejects.toMatchObject({
      code: 'PRODUCT_SKU_TAKEN',
    });
    expect((await service.list(f.a, { limit: 50, search: 'SKU product' })).items).toHaveLength(1);
  });

  it('shows the product code, the source and the matching total on the list', async () => {
    const tag = `Code${randomUUID().slice(0, 8)}`;
    const typed = await service.create(
      f.a,
      createProductSchema.parse({
        name: `Typed ${tag}`,
        options: [{ name: 'Size', values: ['M', 'L'] }],
        variants: [
          { optionValues: { Size: 'M' }, sku: null },
          { optionValues: { Size: 'L' }, sku: `${tag}-L` },
        ],
      }),
      actor,
    );
    const imported = await service.create(
      f.a,
      createProductSchema.parse({ name: `Imported ${tag}` }),
      actor,
      { source: 'import' },
    );
    expect(typed).toMatchObject({ code: `${tag}-L`, source: 'manual' });
    expect(imported).toMatchObject({ code: null, source: 'import' });

    const byCode = await service.list(f.a, { limit: 50, search: tag.toLowerCase() });
    expect(byCode.items.map((item) => item.id).sort()).toEqual([typed.id, imported.id].sort());
    const firstPage = await lists.list(f.a, { limit: 1, search: tag }, false);
    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.totalCount).toBe(2);
    expect((await lists.list(f.b, { limit: 50, search: tag }, false)).totalCount).toBe(0);
  });

  it('copies a product as a hidden draft with no stock, photos or codes', async () => {
    const source = await service.create(
      f.a,
      createProductSchema.parse({
        name: 'Cotton Panjabi',
        description: 'Soft cotton',
        pricePoisha: 245000,
        compareAtPricePoisha: 295000,
        options: [{ name: 'Size', values: ['M', 'L'] }],
        variants: [
          { optionValues: { Size: 'M' }, sku: 'PJ-M', costPoisha: 150000 },
          { optionValues: { Size: 'L' }, sku: 'PJ-L', priceOverridePoisha: 260000 },
        ],
      }),
      actor,
    );
    await f.connection.pool.query('update product_variants set on_hand = 7 where product_id = $1', [
      source.id,
    ]);

    const copy = await duplicates.duplicate(f.a, source.id, actor);

    expect(copy.id).not.toBe(source.id);
    expect(copy).toMatchObject({
      name: 'Cotton Panjabi (copy)',
      description: 'Soft cotton',
      status: 'hidden',
      source: 'manual',
      code: null,
      pricePoisha: 245000,
      compareAtPricePoisha: 295000,
      imageFileIds: [],
    });
    expect(
      copy.variants.map(({ optionValues, sku, costPoisha, priceOverridePoisha, onHand }) => ({
        optionValues,
        sku,
        costPoisha,
        priceOverridePoisha,
        onHand,
      })),
    ).toEqual([
      {
        optionValues: { Size: 'M' },
        sku: null,
        costPoisha: 150000,
        priceOverridePoisha: null,
        onHand: 0,
      },
      {
        optionValues: { Size: 'L' },
        sku: null,
        costPoisha: null,
        priceOverridePoisha: 260000,
        onHand: 0,
      },
    ]);
    expect((await service.getById(f.a, source.id)).variants.map((v) => v.onHand)).toEqual([7, 7]);
  });

  it('keeps a long name within the limit when it is copied', async () => {
    const source = await service.create(
      f.a,
      createProductSchema.parse({ name: 'x'.repeat(200) }),
      actor,
    );
    expect((await duplicates.duplicate(f.a, source.id, actor)).name).toHaveLength(200);
  });

  it('does not copy a product of another shop or an archived one', async () => {
    const other = await service.create(f.b, createProductSchema.parse({ name: 'Theirs' }), actor);
    await expect(duplicates.duplicate(f.a, other.id, actor)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
    const gone = await service.create(f.a, createProductSchema.parse({ name: 'Gone' }), actor);
    await service.remove(f.a, gone.id, actor);
    await expect(duplicates.duplicate(f.a, gone.id, actor)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
  });

  it('archives a product without removing its variant or changing past stock', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({ name: 'To archive' }),
      actor,
    );
    await service.remove(f.a, product.id, actor);
    expect(await f.row('products', product.id)).toMatchObject({ version: product.version + 1 });
    await expect(service.getById(f.a, product.id)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
    await expect(
      service.edit(f.a, product.id, { name: 'Stale', expectedVersion: product.version }, actor),
    ).rejects.toMatchObject({ code: 'PRODUCT_CHANGED', status: 409 });
    await expect(service.edit(f.a, product.id, { name: 'Archived' }, actor)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
    expect(await f.row('product_variants', product.variants[0]!.id)).toMatchObject({
      product_id: product.id,
    });
  });

  it('returns one catalogue snapshot when a price edit commits during a detail read', async () => {
    const input = createProductSchema.parse({
      name: 'Snapshot detail',
      pricePoisha: 10000,
      variants: [{ priceOverridePoisha: 20000 }],
    });
    const product = await service.create(f.a, input, actor);
    const read = repository.findById.bind(repository);
    const interleave = vi
      .spyOn(repository, 'findById')
      .mockImplementationOnce(async (storeId, id) => {
        const snapshot = await read(storeId, id);
        await service.edit(
          f.a,
          product.id,
          {
            pricePoisha: 30000,
            options: [],
            variants: [
              {
                id: product.variants[0]!.id,
                optionValues: {},
                sku: null,
                costPoisha: null,
                priceOverridePoisha: null,
              },
            ],
          },
          actor,
        );
        return snapshot;
      });
    try {
      expect((await service.getById(f.a, product.id)).variants[0]!.pricePoisha).toBe(20000);
    } finally {
      interleave.mockRestore();
    }
  });

  it('keeps readiness and variant prices in the same list snapshot during an edit', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({
        name: 'Snapshot list',
        pricePoisha: 0,
        options: [{ name: 'Size', values: ['M', 'L'] }],
        variants: [
          { optionValues: { Size: 'M' }, priceOverridePoisha: 20000 },
          { optionValues: { Size: 'L' } },
        ],
      }),
      actor,
    );
    const read = repository.list.bind(repository);
    const interleave = vi
      .spyOn(repository, 'list')
      .mockImplementationOnce(async (storeId, query, lowStockThreshold) => {
        const snapshot = await read(storeId, query, lowStockThreshold);
        await service.edit(
          f.a,
          product.id,
          {
            pricePoisha: 30000,
            options: product.options,
            variants: product.variants.map((variant) => ({
              ...variant,
              priceOverridePoisha: null,
            })),
          },
          actor,
        );
        return snapshot;
      });
    try {
      const page = await service.list(f.a, {
        limit: 50,
        search: 'Snapshot list',
        readiness: 'needs_price',
      });
      expect(page.items.map((item) => item.variants[0]!.pricePoisha)).toEqual([20000]);
    } finally {
      interleave.mockRestore();
    }
  });

  it('filters inherited and overridden missing prices, ignores archived variants and checks photos', async () => {
    const input = createProductSchema.parse({ name: 'Readiness case' });
    const inherited = await service.create(f.a, input, actor);
    const overridden = await service.create(
      f.a,
      {
        ...input,
        options: [{ name: 'Size', values: ['M', 'L'] }],
        variants: [
          { optionValues: { Size: 'M' }, sku: null, costPoisha: null, priceOverridePoisha: 10000 },
          { optionValues: { Size: 'L' }, sku: null, costPoisha: null, priceOverridePoisha: null },
        ],
      },
      actor,
    );
    const priced = await service.create(
      f.a,
      {
        ...input,
        variants: [{ optionValues: {}, sku: null, costPoisha: null, priceOverridePoisha: 10000 }],
      },
      actor,
    );
    await f.connection.pool.query(
      "insert into product_variants(id,store_id,product_id,title,price_override_poisha,status) values($1,$2,$3,'Old size',null,'archived')",
      [randomUUID(), f.a, priced.id],
    );
    await f.connection.pool.query(
      'update products set image_file_ids=ARRAY[$1::uuid] where id=$2',
      [randomUUID(), priced.id],
    );
    expect(
      (
        await service.list(f.a, { limit: 50, search: 'Readiness case', readiness: 'needs_price' })
      ).items.map((item) => item.id),
    ).toEqual([overridden.id, inherited.id]);
    expect(
      (
        await service.list(f.a, { limit: 50, search: 'Readiness case', readiness: 'needs_photo' })
      ).items.map((item) => item.id),
    ).toEqual([overridden.id, inherited.id]);
  });

  it('computes readiness from effective price, photos, visibility and available stock', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({ name: 'Readiness labels', status: 'hidden' }),
      actor,
    );
    expect(product.readiness).toEqual(['needs_price', 'needs_photo', 'hidden', 'out_of_stock']);
    await f.connection.pool.query('update product_variants set on_hand=5,reserved=1 where id=$1', [
      product.variants[0]!.id,
    ]);
    await f.connection.pool.query(
      'update products set image_file_ids=ARRAY[$1::uuid] where id=$2',
      [randomUUID(), product.id],
    );
    const ready = await service.edit(
      f.a,
      product.id,
      { pricePoisha: 10000, status: 'active' },
      actor,
    );
    expect(ready.readiness).toEqual([]);
    await f.connection.pool.query('update product_variants set on_hand=4 where id=$1', [
      product.variants[0]!.id,
    ]);
    expect((await service.getById(f.a, product.id)).readiness).toEqual(['running_low']);
    expect(
      (await service.edit(f.a, product.id, { isStockTracked: false }, actor)).readiness,
    ).toEqual([]);
  });

  it('warns at the variant level when one is set and at the shop level when not', async () => {
    const created = await service.create(
      f.a,
      createProductSchema.parse({
        name: 'Own warning level',
        pricePoisha: 10000,
        variants: [{ lowStockThreshold: 10 }],
      }),
      actor,
    );
    await f.connection.pool.query('update product_variants set on_hand=8 where id=$1', [
      created.variants[0]!.id,
    ]);
    const warned = await service.getById(f.a, created.id);
    expect(warned.variants[0]?.lowStockThreshold).toBe(10);
    expect(warned.readiness).toContain('running_low');
    const cleared = await service.edit(
      f.a,
      created.id,
      { variants: [{ id: created.variants[0]!.id, optionValues: {}, lowStockThreshold: null }] },
      actor,
    );
    expect(cleared.readiness).not.toContain('running_low');
  });

  it('lists by cursor with literal name searches and readiness filters', async () => {
    const input = createProductSchema.parse({ name: 'Unique_50%', pricePoisha: 0 });
    const first = await service.create(f.b, input, actor);
    const second = await service.create(f.b, { ...input, status: 'hidden' }, actor);
    const page = await service.list(f.b, { limit: 1, search: '_50%' });
    expect(page.items.map((item) => item.id)).toEqual([second.id]);
    expect(page.nextCursor).toBe(second.id);
    expect(
      (await service.list(f.b, { limit: 1, cursor: page.nextCursor!, search: '_50%' })).items.map(
        (item) => item.id,
      ),
    ).toEqual([first.id]);
    expect(
      (await service.list(f.b, { limit: 50, readiness: 'hidden' })).items.map((item) => item.id),
    ).toEqual([second.id]);
    expect((await service.list(f.a, { limit: 50, search: '_50%' })).items).toEqual([]);
  });

  it('finds archive variants only for the product in the current store on an owner connection', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({ name: 'Archive fixture' }),
      actor,
    );
    const repository = new ProductOrderVariantsRepository(f.tenant);
    await expect(repository.lockArchiveVariants(f.a, product.id)).resolves.toEqual({
      variantIds: [product.variants[0]!.id],
      version: product.version,
      status: product.status,
    });
    await expect(repository.lockArchiveVariants(f.b, product.id)).resolves.toBeNull();
  });

  it('keeps a two-level category list and a brand list per store and shows both on a product', async () => {
    const clothing = await categories.create(f.a, { name: 'Clothing', parentId: null });
    const tshirts = await categories.create(f.a, { name: 'T-shirts', parentId: clothing.id });
    const shoes = await categories.create(f.a, { name: 'Shoes', parentId: null });
    const aarong = await brands.create(f.a, { name: 'Aarong' });
    await expect(
      categories.create(f.a, { name: 'clothing', parentId: null }),
    ).rejects.toMatchObject({
      code: 'PRODUCT_CATEGORY_NAME_TAKEN',
    });
    await expect(
      categories.create(f.a, { name: 'Polo', parentId: tshirts.id }),
    ).rejects.toMatchObject({ code: 'PRODUCT_CATEGORY_TOO_DEEP' });
    await expect(categories.change(f.a, clothing.id, { parentId: shoes.id })).rejects.toMatchObject(
      { code: 'PRODUCT_CATEGORY_TOO_DEEP' },
    );
    // Another shop may use the same names.
    await categories.create(f.b, { name: 'Clothing', parentId: null });

    const product = await service.create(
      f.a,
      createProductSchema.parse({ name: 'Polo', categoryId: tshirts.id, brandId: aarong.id }),
      actor,
    );
    expect(product).toMatchObject({
      categoryId: tshirts.id,
      category: 'Clothing > T-shirts',
      brandId: aarong.id,
      brand: 'Aarong',
    });
    await service.create(
      f.a,
      createProductSchema.parse({ name: 'Sandal', categoryId: shoes.id }),
      actor,
    );
    // A parent category also lists the products in its sub-categories.
    const names = async (query: object) =>
      (await service.list(f.a, { limit: 50, ...query })).items.map((item) => item.name);
    expect(await names({ categoryId: clothing.id })).toEqual(['Polo']);
    expect(await names({ categoryId: shoes.id })).toEqual(['Sandal']);
    expect(await names({ brandId: aarong.id })).toEqual(['Polo']);

    await expect(categories.remove(f.a, tshirts.id)).rejects.toMatchObject({
      code: 'PRODUCT_CATEGORY_IN_USE',
    });
    await expect(brands.remove(f.a, aarong.id)).rejects.toMatchObject({
      code: 'PRODUCT_BRAND_IN_USE',
    });
    const listed = (await categories.list(f.a)).items.find((item) => item.id === tshirts.id);
    expect(listed).toMatchObject({ parentId: clothing.id, productCount: 1 });

    await service.edit(f.a, product.id, { categoryId: null, brandId: null }, actor);
    await categories.remove(f.a, tshirts.id);
    await brands.remove(f.a, aarong.id);
    expect((await categories.list(f.a)).items.map((item) => item.name)).toEqual([
      'Clothing',
      'Shoes',
    ]);
  });

  it('refuses a category or brand of another shop', async () => {
    const foreign = await categories.create(f.b, { name: 'Foreign', parentId: null });
    const foreignBrand = await brands.create(f.b, { name: 'Foreign brand' });
    await expect(
      service.create(f.a, createProductSchema.parse({ name: 'X', categoryId: foreign.id }), actor),
    ).rejects.toMatchObject({ code: 'PRODUCT_CATEGORY_NOT_FOUND' });
    await expect(
      service.create(
        f.a,
        createProductSchema.parse({ name: 'Y', brandId: foreignBrand.id }),
        actor,
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_BRAND_NOT_FOUND' });
  });

  it('finds a category by its path ignoring case and adds a missing one', async () => {
    const first = await categories.resolvePath(f.a, 'Bags > Totes');
    expect(await categories.resolvePath(f.a, ' bags > TOTES ')).toEqual(first);
    expect(first.path).toBe('Bags > Totes');
    const parent = (await categories.list(f.a)).items.find((item) => item.name === 'Bags');
    expect(parent).toBeDefined();
    await expect(categories.resolvePath(f.a, 'A > B > C')).rejects.toMatchObject({
      code: 'PRODUCT_CATEGORY_TOO_DEEP',
    });
  });

  it('makes the same product available to chat and the order link only while active', async () => {
    const { id } = await service.create(
      f.a,
      createProductSchema.parse({ name: 'Linen shirt', pricePoisha: 45000, status: 'hidden' }),
      actor,
    );
    await expect(service.getForChat(f.a, id)).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
    await expect(service.getForOrderLink(f.a, id)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });

    await service.edit(f.a, id, { status: 'active' }, actor);
    await expect(service.getForChat(f.a, id)).resolves.toMatchObject({ id });
    await expect(service.getForOrderLink(f.a, id)).resolves.toMatchObject({ id });

    await service.edit(f.a, id, { status: 'hidden' }, actor);
    await expect(service.getForChat(f.a, id)).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
    await expect(service.getForOrderLink(f.a, id)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    });
  });

  it('saves the editor fields', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({
        name: 'Silk scarf',
        pricePoisha: 45000,
        barcode: '8901234567890',
        isStockTracked: false,
        stockStatus: 'out_of_stock',
        options: [{ name: 'Colour', values: ['Red', 'Blue'], colors: { Red: '#D32F2F' } }],
        variants: [{ optionValues: { Colour: 'Red' } }, { optionValues: { Colour: 'Blue' } }],
      }),
      actor,
    );
    expect(product).toMatchObject({
      barcode: '8901234567890',
      stockStatus: 'out_of_stock',
      options: [{ colors: { Red: '#D32F2F' } }],
      readiness: expect.arrayContaining(['out_of_stock']),
    });
    expect(await service.edit(f.a, product.id, { barcode: null }, actor)).toMatchObject({
      barcode: null,
    });
  });

  it('saves tags by name, keeps them on a later edit and lists the most used first', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({ name: 'Cap', pricePoisha: 9000, tags: ['Eid', 'eid', 'Gift'] }),
      actor,
    );
    expect(product.tags).toEqual(['Eid', 'Gift']);
    expect(await service.edit(f.a, product.id, { barcode: '123' }, actor)).toMatchObject({
      tags: ['Eid', 'Gift'],
    });
    const second = await service.create(
      f.a,
      createProductSchema.parse({ name: 'Scarf', pricePoisha: 9000, tags: ['gift'] }),
      actor,
    );
    expect(second.tags).toEqual(['Gift']);
    expect((await tags.list(f.a)).items).toMatchObject([
      { name: 'Gift', productCount: 2 },
      { name: 'Eid', productCount: 1 },
    ]);
    expect((await tags.list(f.b)).items).toEqual([]);
    expect((await service.edit(f.a, second.id, { tags: [] }, actor)).tags).toEqual([]);
  });

  it('saves collections by name per shop and lists the most used first', async () => {
    const product = await service.create(
      f.a,
      createProductSchema.parse({
        name: 'Panjabi',
        pricePoisha: 9000,
        collections: ['Eid 2026', 'eid 2026', 'Winter'],
      }),
      actor,
    );
    expect(product.collections).toEqual(['Eid 2026', 'Winter']);
    expect(await service.edit(f.a, product.id, { barcode: '123' }, actor)).toMatchObject({
      collections: ['Eid 2026', 'Winter'],
    });
    const second = await service.create(
      f.a,
      createProductSchema.parse({ name: 'Fatua', pricePoisha: 9000, collections: ['winter'] }),
      actor,
    );
    expect(second.collections).toEqual(['Winter']);
    expect((await collections.list(f.a)).items).toMatchObject([
      { name: 'Winter', productCount: 2 },
      { name: 'Eid 2026', productCount: 1 },
    ]);
    expect((await collections.list(f.b)).items).toEqual([]);
    expect((await service.edit(f.a, second.id, { collections: [] }, actor)).collections).toEqual(
      [],
    );
  });
});
