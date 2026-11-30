// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createProductSchema, type ProductResponse } from '@dakly/contracts/products';
import type { SessionContext } from '@dakly/contracts/sessions';

import { ProductForm } from './product-form';
import { productsKeys } from '@/lib/product-query-keys';
import { sessionContextKey } from '@/lib/session-context';

// Each test renders the whole product form and types through user-event; on the shared CI
// runner, with the full web suite running beside it, the slowest ones pass 5 seconds.
vi.setConfig({ testTimeout: 20_000 });

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ push: vi.fn() }),
}));

const page = {
  title: 'Cotton T-shirt',
  backHref: '/products',
  photos: <p>Photos</p>,
  status: <p>Status</p>,
};

const saved: ProductResponse = {
  source: 'manual',
  code: null,
  ...createProductSchema.parse({ name: 'Cotton T-shirt', pricePoisha: 120000 }),
  version: 1,
  id: '019c01ea-cf15-7d31-a7f5-d73d66007ae2',
  category: null,
  brand: null,
  imageFileIds: [],
  photos: [],
  readiness: [],
  variants: [
    {
      id: '019c01ea-cf15-7d31-a7f5-d73d66007ae3',
      imageFileIds: [],
      photos: [],
      optionValues: {},
      sku: 'TS-1',
      priceOverridePoisha: null,
      lowStockThreshold: null,
      costPoisha: 65000,
      title: 'Default',
      isDefault: true,
      pricePoisha: 120000,
      onHand: 12,
      reserved: 0,
      available: 12,
    },
  ],
  createdAt: '2026-11-18T04:00:00Z',
  updatedAt: '2026-11-18T04:00:00Z',
};

function show(
  product?: ProductResponse,
  readOnly = false,
  stagedPhotos?: ProductResponse['photos'],
) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  const session = {
    user: { id: 'actor', name: 'Actor' },
    contextTag: 'verified',
    hasMemberships: true,
    currentStore: { storeId: 'shop', name: 'Shop', canEditProducts: true },
  } as unknown as SessionContext;
  client.setQueryData(sessionContextKey, session);
  client.setQueryData(productsKeys.categories('verified'), { items: [] });
  client.setQueryData(productsKeys.brands('verified'), { items: [] });
  client.setQueryData(productsKeys.tags('verified'), { items: [] });
  client.setQueryData(productsKeys.collections('verified'), { items: [] });
  render(
    <QueryClientProvider client={client}>
      <ProductForm product={product} onSaved={vi.fn()} page={{ ...page, readOnly, stagedPhotos }} />
    </QueryClientProvider>,
  );
}

async function addValues(optionLabel: string, ...values: string[]) {
  await userEvent.click(screen.getByRole('button', { name: `Add item to ${optionLabel}` }));
  await userEvent.click(screen.getByRole('button', { name: 'Add new value' }));
  for (const value of values)
    await userEvent.type(screen.getByLabelText('Add new value'), `${value}{Enter}`);
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
}

async function choosePresets(optionLabel: string, ...values: string[]) {
  await userEvent.click(screen.getByRole('button', { name: `+ ${optionLabel}` }));
  const keep = new Set(values.map((value) => `Remove ${value} from ${optionLabel}`));
  for (const button of screen.getAllByRole('button', {
    name: new RegExp(`^Remove .+ from ${optionLabel}$`),
  })) {
    if (!keep.has(button.getAttribute('aria-label') ?? '')) await userEvent.click(button);
  }
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
}

async function editVariant(label: string) {
  const pencil = screen.getByRole('button', { name: `Edit variant ${label}` });
  await userEvent.click(pencil);
  return within(screen.getByRole('dialog', { name: `Edit ${label}` }));
}

async function variantPhotos(label: string) {
  await userEvent.click(screen.getByRole('button', { name: `Choose photo for ${label}` }));
  return within(screen.getByRole('dialog', { name: `Photos for ${label}` }));
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

describe('Variants card', () => {
  it('shows plain stock, code and warn-at fields while a product has no options', () => {
    show(saved);
    const card = screen.getByRole('heading', { name: 'Variations' }).parentElement!;
    const inventory = screen.getByRole('heading', { name: 'Inventory management' }).parentElement!;
    expect(within(inventory).getByLabelText<HTMLInputElement>('Available stock').value).toBe('12');
    expect(
      within(inventory).getByLabelText<HTMLInputElement>('SKU (stock keeping unit)').value,
    ).toBe('TS-1');
    expect(within(inventory).getByLabelText('Low stock threshold')).toBeTruthy();
    expect(within(card).getByRole('button', { name: '+ Other option' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: /Suggest options/ })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it.each(['option card', 'option editor', 'all rows'] as const)(
    'clears all variations from the %s and saves an empty default',
    async (entry) => {
      const medium = {
        ...saved.variants[0]!,
        id: '019c01ea-cf15-7d31-a7f5-d73d66007ae4',
        title: 'M',
        optionValues: { Size: 'M' },
        sku: 'TS-M',
        onHand: 7,
        available: 7,
        isDefault: false,
      };
      let submitted: unknown;
      vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
        if (init?.method === 'PATCH') submitted = JSON.parse(String(init.body));
        return Response.json(saved, { headers: { 'x-session-context': 'verified' } });
      });
      show({
        ...saved,
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { ...saved.variants[0]!, title: 'S', optionValues: { Size: 'S' }, isDefault: false },
          medium,
        ],
      });
      if (entry === 'option editor')
        await userEvent.click(screen.getByRole('button', { name: 'Edit Size' }));
      if (entry === 'all rows') await userEvent.click(screen.getByLabelText('Select all variants'));
      const button = screen.getByRole('button', {
        name: { 'option editor': 'Delete', 'option card': 'Delete Size', 'all rows': 'Remove' }[
          entry
        ]!,
      });
      expect((button as HTMLButtonElement).disabled).toBe(false);
      await userEvent.click(button);
      const dialog = within(screen.getByRole('dialog', { name: 'Remove all variations?' }));
      await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
      expect(document.activeElement).toBe(button);
      await userEvent.click(button);
      const reopened = within(screen.getByRole('dialog', { name: 'Remove all variations?' }));
      expect(reopened.queryByRole('combobox')).toBeNull();
      await userEvent.click(reopened.getByRole('button', { name: 'Remove variations' }));
      expect(screen.queryByLabelText('Price for M')).toBeNull();
      expect(screen.getByLabelText<HTMLInputElement>('Available stock').value).toBe('0');
      expect(screen.getByLabelText<HTMLInputElement>('SKU (stock keeping unit)').value).toBe('');
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() =>
        expect(submitted).toMatchObject({
          options: [],
          variants: [{ optionValues: {}, sku: null, costPoisha: null, priceOverridePoisha: null }],
        }),
      );
      expect((submitted as { variants: unknown[] }).variants[0]).not.toHaveProperty('id');
    },
  );

  it.each(['Remove', 'Delete Size'])('clears a single variation through %s', async (button) => {
    show(saved);
    await choosePresets('Size', 'S');
    await userEvent.click(screen.getByLabelText('Select all variants'));
    const remove = screen.getByRole('button', { name: button });
    expect((remove as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(remove);
    const dialog = within(screen.getByRole('dialog', { name: 'Remove all variations?' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Remove variations' }));
    expect(screen.queryByRole('button', { name: 'Edit Size' })).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Available stock').value).toBe('0');
  });

  it.each([
    { name: 'Color', values: ['Black', 'White', 'Red', 'Blue'] },
    { name: 'Size', values: ['S', 'M', 'L', 'XL', 'XXL'] },
    { name: 'Material', values: ['Cotton', 'Linen', 'Polyester', 'Wool'] },
  ])('preselects common $name values and generates variants on Apply', async ({ name, values }) => {
    show(saved);
    await userEvent.click(screen.getByRole('button', { name: `+ ${name}` }));
    for (const value of values) {
      expect(screen.getByRole('button', { name: `Remove ${value} from ${name}` })).toBeTruthy();
      expect(screen.queryByLabelText(`Price for ${value}`)).toBeNull();
    }
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    for (const value of values) expect(screen.getByLabelText(`Price for ${value}`)).toBeTruthy();
  });

  it('preselects only as many values as the remaining variant limit allows', async () => {
    show({
      ...saved,
      options: [{ name: 'Color', values: Array.from({ length: 40 }, (_, i) => `Color ${i}`) }],
    });
    await userEvent.click(screen.getByRole('button', { name: '+ Size' }));
    const chosen = screen.getAllByRole('button', { name: /^Remove .+ from Size$/ });
    expect(chosen.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Remove S from Size',
      'Remove M from Size',
    ]);
  });

  it('uses uploaded media on a variant group before the product is saved', async () => {
    show(undefined, false, [
      { id: '019c01ea-cf15-7d31-a7f5-d73d66007aff', url: 'https://images.example.test/staged' },
    ]);
    await choosePresets('Color', 'Black', 'White');
    await choosePresets('Size', 'S', 'M');
    await userEvent.click(screen.getByRole('button', { name: 'Choose photo for Black variants' }));
    const panel = within(screen.getByRole('dialog', { name: 'Photos for Black variants' }));
    await userEvent.click(panel.getByRole('button', { name: 'Use photo 1' }));
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByAltText('Photo for Black / S')).toBeTruthy();
    expect(screen.getByAltText('Photo for Black / M')).toBeTruthy();
    expect(screen.queryByAltText('Photo for White / S')).toBeNull();
  });

  it('applies selected presets together and keeps a cancelled edit out of the grid', async () => {
    show(saved);
    await choosePresets('Color', 'Black', 'White');
    expect(await screen.findByLabelText('Price for Black')).toBeTruthy();
    expect(await screen.findByLabelText('Price for White')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Color' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Black from Color' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel option changes' }));
    expect(await screen.findByLabelText('Price for Black')).toBeTruthy();
    // Eleven user actions in a row are slow on a busy CI runner.
  }, 20_000);

  it('builds the grid as values are typed and moves the stock to the first value', async () => {
    show(saved);
    await userEvent.click(screen.getByRole('button', { name: '+ Other option' }));
    await userEvent.type(screen.getByLabelText('Option name'), 'Size');
    await addValues('Size', 'S', 'M', 'L');
    const first = await editVariant('S');
    expect(first.getByLabelText<HTMLInputElement>('Available stock').value).toBe('12');
    expect(first.getByLabelText<HTMLInputElement>('SKU').value).toBe('TS-1');
    await userEvent.click(first.getByRole('button', { name: 'Cancel' }));
    const second = await editVariant('M');
    expect(second.getByLabelText<HTMLInputElement>('Available stock').value).toBe('0');
    await userEvent.click(second.getByRole('button', { name: 'Done' }));
    expect((screen.getByLabelText('Cost for L') as HTMLInputElement).value).toBe('650.00');
  });

  it('suggests common sizes and groups rows by the first option', async () => {
    show({
      ...saved,
      options: [{ name: 'Color', values: ['Black', 'White'] }],
      variants: ['Black', 'White'].map((color, index) => ({
        ...saved.variants[0]!,
        id: `019c01ea-cf15-7d31-a7f5-d73d66007ae${index}`,
        title: color,
        sku: null,
        isDefault: false,
        optionValues: { Color: color },
      })),
    });
    await choosePresets('Size', 'S', 'M');
    const black = await screen.findByRole('region', { name: 'Black variants' });
    await waitFor(() => expect(within(black).getAllByRole('listitem')).toHaveLength(2));
    await userEvent.click(
      within(black).getByRole('checkbox', { name: 'Select all Black variants' }),
    );
    expect(within(black).getByLabelText('Select Black / S').getAttribute('aria-checked')).toBe(
      'true',
    );
    const white = within(screen.getByRole('region', { name: 'White variants' }));
    expect(white.queryByLabelText('Select White / S')).toBeNull();
    await userEvent.click(white.getByRole('button', { name: 'Expand White variants' }));
    expect(white.getByLabelText('Select White / S').getAttribute('aria-checked')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all variant groups' }));
    expect(within(black).getAllByRole('listitem')[0]!.closest('[inert]')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Expand all variant groups' }));
    await userEvent.click(within(black).getByRole('button', { name: 'Collapse Black variants' }));
    expect(within(black).getAllByRole('listitem')[0]!.closest('[inert]')).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'White variants' }))
        .getAllByRole('listitem')[0]!
        .closest('[inert]'),
    ).toBeNull();
  });

  it('uses the selected option in the URL to group rows and apply a group price', async () => {
    const colors = ['Black', 'White'];
    const sizes = ['S', 'M'];
    show({
      ...saved,
      photos: [
        { id: '019c01ea-cf15-7d31-a7f5-d73d66007aff', url: 'https://images.example.test/group' },
      ],
      options: [
        { name: 'Color', values: colors },
        { name: 'Size', values: sizes },
      ],
      variants: colors.flatMap((color, colorIndex) =>
        sizes.map((size, sizeIndex) => ({
          ...saved.variants[0]!,
          id: `019c01ea-cf15-7d31-a7f5-d73d66007af${colorIndex * sizes.length + sizeIndex}`,
          optionValues: { Color: color, Size: size },
          title: `${color} / ${size}`,
        })),
      ),
    });
    const showBy = screen.getByLabelText('Show by');
    await userEvent.click(screen.getByLabelText('Select Black / S'));
    await userEvent.selectOptions(showBy, 'Size');
    expect(new URLSearchParams(window.location.search).get('groupBy')).toBe('Size');

    const small = screen.getByRole('region', { name: 'S variants' });
    expect(within(small).getByLabelText('Select Black / S').getAttribute('aria-checked')).toBe(
      'true',
    );
    const medium = within(screen.getByRole('region', { name: 'M variants' }));
    expect(medium.queryByLabelText('Price for Black / M')).toBeNull();
    await userEvent.click(medium.getByRole('button', { name: 'Expand M variants' }));
    const group = within(small);
    expect(group.queryByRole('button', { name: 'Edit S variants' })).toBeNull();
    expect(group.queryByLabelText('Price for all S variants')).toBeNull();
    expect(group.queryByLabelText('Cost for all S variants')).toBeNull();
    await userEvent.click(group.getByRole('checkbox', { name: 'Select all S variants' }));
    expect(screen.getByText('2 selected')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Set regular price' }));
    await userEvent.type(screen.getByLabelText('Set regular price'), '1300{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Set sale price' }));
    const sale = screen.getByLabelText('Set sale price');
    await userEvent.type(sale, '1300{Enter}');
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a sale price below the regular price.',
    );
    expect(screen.getByLabelText<HTMLInputElement>('Price for Black / S').value).toBe('1300');
    expect(screen.getByLabelText<HTMLInputElement>('Price for White / S').value).toBe('1300');
    await userEvent.clear(sale);
    await userEvent.type(sale, '1000{Enter}');
    expect(screen.getByLabelText<HTMLInputElement>('Price for Black / S').value).toBe('1000');
    expect(screen.getByLabelText<HTMLInputElement>('Price for White / S').value).toBe('1000');
    expect(screen.getByLabelText<HTMLInputElement>('Price for Black / M').value).toBe('');
    const rowEditor = await editVariant('Black / S');
    await userEvent.clear(rowEditor.getByLabelText('Regular price'));
    await userEvent.type(rowEditor.getByLabelText('Regular price'), '1100');
    await userEvent.clear(rowEditor.getByLabelText('Sale price'));
    await userEvent.click(rowEditor.getByRole('button', { name: 'Done' }));
    await userEvent.selectOptions(showBy, 'Color');
    expect(screen.getByLabelText<HTMLInputElement>('Price for Black / S').value).toBe('1100');
    expect(screen.getByRole('button', { name: 'Expand White variants' })).toBeTruthy();
    await userEvent.selectOptions(showBy, 'Size');
    expect(screen.getByRole('button', { name: 'Collapse M variants' })).toBeTruthy();
  });

  it('edits available stock while preserving the reserved quantity', async () => {
    show({
      ...saved,
      options: [{ name: 'Size', values: ['M'] }],
      variants: [
        {
          ...saved.variants[0]!,
          title: 'M',
          optionValues: { Size: 'M' },
          reserved: 2,
          available: 10,
        },
      ],
    });
    const inventory = within(
      screen.getByRole('heading', { name: 'Inventory management' }).parentElement!,
    );
    expect(inventory.getByRole('checkbox', { name: 'Track stock availability' })).toBeTruthy();
    expect(inventory.queryByLabelText('Available stock')).toBeNull();
    expect(inventory.getByLabelText('Low stock threshold')).toBeTruthy();
    expect(inventory.queryByLabelText('SKU (stock keeping unit)')).toBeNull();
    expect(inventory.queryByLabelText('Barcode')).toBeNull();
    const available = screen.getByLabelText<HTMLInputElement>('Available stock for M');
    expect(available.value).toBe('10');
    expect(available.readOnly).toBe(true);
    const row = await editVariant('M');
    const input = row.getByLabelText<HTMLInputElement>('Available stock');
    expect(input.value).toBe('10');
    await userEvent.clear(input);
    await userEvent.type(input, '7');
    expect(available.value).toBe('10');
    expect(row.queryByLabelText(/Low stock/)).toBeNull();
    await userEvent.click(row.getByRole('button', { name: 'Done' }));
    expect(available.value).toBe('7');
  });

  it('moves product pricing to the variant editor and validates a lower sale price', async () => {
    show({ ...saved, compareAtPricePoisha: 150000 });
    expect(screen.getByLabelText('Regular price')).toBeTruthy();
    await choosePresets('Size', 'S', 'M');
    expect(screen.queryByLabelText('Regular price')).toBeNull();
    expect(screen.queryByLabelText('Sell price')).toBeNull();
    const editor = await editVariant('S');
    expect(editor.getByLabelText<HTMLInputElement>('Regular price').value).toBe('1500.00');
    const sale = editor.getByLabelText<HTMLInputElement>('Sale price');
    expect(sale.value).toBe('1200.00');
    await userEvent.clear(sale);
    await userEvent.type(sale, '1600');
    await userEvent.click(editor.getByRole('button', { name: 'Done' }));
    expect(editor.getByRole('alert').textContent).toBe(
      'Enter a sale price below the regular price.',
    );
    await userEvent.clear(sale);
    await userEvent.type(sale, '1100');
    await userEvent.click(editor.getByRole('button', { name: 'Done' }));
    expect(screen.getByLabelText<HTMLInputElement>('Price for S').value).toBe('1100');
    expect(screen.getByLabelText<HTMLInputElement>('Price for M').value).toBe('1200.00');
  });

  it('edits a variant SKU and barcode without adding cells to the table', async () => {
    const product = {
      ...saved,
      options: [{ name: 'Size', values: ['S'] }],
      variants: [
        { ...saved.variants[0]!, title: 'S', optionValues: { Size: 'S' }, barcode: '000123' },
      ],
    };
    let payload: unknown;
    vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
      if (init?.method === 'PATCH') payload = JSON.parse(String(init.body));
      return Response.json(product, { headers: { 'x-session-context': 'verified' } });
    });
    show(product);
    expect(screen.getByLabelText<HTMLInputElement>('Price for S').readOnly).toBe(true);
    const trigger = screen.getByRole('button', { name: 'Edit variant S' });
    await userEvent.click(trigger);
    const codes = within(screen.getByRole('dialog', { name: 'Edit S' }));
    const barcode = codes.getByLabelText<HTMLInputElement>('Barcode');
    const sku = codes.getByLabelText<HTMLInputElement>('SKU');
    expect(barcode.value).toBe('000123');
    await userEvent.clear(barcode);
    await userEvent.type(barcode, '0012345678905');
    await userEvent.clear(sku);
    await userEvent.type(sku, 'TS-S');
    await userEvent.click(codes.getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByText('TS-S')).toBeTruthy();
    expect(screen.queryByLabelText('Barcode')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(payload).toMatchObject({ variants: [{ sku: 'TS-S', barcode: '0012345678905' }] }),
    );
  });

  it('uses one inventory threshold for all variants', async () => {
    const variants = ['S', 'M'].map((size, index) => ({
      ...saved.variants[0]!,
      id: `019c01ea-cf15-7d31-a7f5-d73d66007ae${index}`,
      title: size,
      sku: null,
      optionValues: { Size: size },
      lowStockThreshold: 2 + index,
    }));
    const product = { ...saved, options: [{ name: 'Size', values: ['S', 'M'] }], variants };
    let payload: { variants: { lowStockThreshold: number }[] } | undefined;
    vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
      if (init?.method === 'PATCH') payload = JSON.parse(String(init.body));
      return Response.json(product, { headers: { 'x-session-context': 'verified' } });
    });
    show(product);
    const threshold = screen.getByLabelText<HTMLInputElement>('Low stock threshold');
    expect(threshold.placeholder).toBe('Mixed thresholds');
    await userEvent.type(threshold, '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(payload?.variants.map((variant) => variant.lowStockThreshold)).toEqual([5, 5]),
    );
  });

  it('lets members view variant details without exposing editing or upload controls', async () => {
    show(
      {
        ...saved,
        options: [{ name: 'Size', values: ['M'] }],
        variants: [{ ...saved.variants[0]!, title: 'M', optionValues: { Size: 'M' } }],
      },
      true,
    );

    expect(screen.getByLabelText<HTMLInputElement>('Price for M').readOnly).toBe(true);
    expect(screen.getByText('TS-1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Edit variant|Edit SKU|Choose photo/ })).toBeNull();
    expect(screen.queryByLabelText('Show by')).toBeNull();
    expect(screen.queryByRole('button', { name: /variant groups/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('Escape closes the photo confirmation before the photo picker', async () => {
    show({
      ...saved,
      options: [{ name: 'Size', values: ['M'] }],
      variants: [
        {
          ...saved.variants[0]!,
          title: 'M',
          optionValues: { Size: 'M' },
          photos: [{ id: saved.id, url: 'https://images.example.test/variant' }],
          reserved: 2,
          available: 10,
        },
      ],
    });

    const editorFields = await variantPhotos('M');
    const remove = editorFields.getByRole('button', { name: 'Remove photo 1' });
    await userEvent.click(remove);
    expect(
      screen.getByRole('dialog', { name: 'Remove photo from Cotton T-shirt M?' }),
    ).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Remove photo/ })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Photos for M' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(remove));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Photos for M' })).toBeNull());
  });

  it('gives a size one of the product photos with a single click', async () => {
    const photos = [
      { id: '019c01ea-cf15-7d31-a7f5-d73d66007b01', url: 'https://images.example.test/one' },
      { id: '019c01ea-cf15-7d31-a7f5-d73d66007b02', url: 'https://images.example.test/two' },
    ];
    show({
      ...saved,
      photos,
      options: [{ name: 'Size', values: ['M'] }],
      variants: [{ ...saved.variants[0]!, title: 'M', optionValues: { Size: 'M' } }],
    });
    const editorFields = await variantPhotos('M');
    const second = editorFields.getByRole('button', { name: 'Use photo 2' });
    expect(second.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(second);
    expect(second.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(editorFields.getByRole('button', { name: 'Use photo 2' }));
    expect(
      editorFields.getByRole('button', { name: 'Use photo 2' }).getAttribute('aria-pressed'),
    ).toBe('false');
    await userEvent.click(editorFields.getByRole('button', { name: 'Use photo 1' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Photos for M' })).toBeNull());
    const thumb = await screen.findByAltText('Photo for M');
    expect(thumb.getAttribute('src')).toBe('https://images.example.test/one');
  });

  it('sets a price on the chosen rows and keeps removed rows out until asked', async () => {
    show(saved);
    await choosePresets('Size', 'S', 'M', 'L');
    await userEvent.click(await screen.findByLabelText('Select S'));
    await userEvent.click(screen.getByLabelText('Select M'));
    await userEvent.click(await screen.findByText('Set regular price', { selector: 'button' }));
    await userEvent.type(await screen.findByLabelText('Set regular price'), '1300{Enter}');
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>('Price for S').value).toBe('1300'),
    );
    expect((screen.getByLabelText('Price for L') as HTMLInputElement).value).toBe('1200.00');
    await userEvent.click(screen.getByText('Remove', { selector: 'button' }));
    const addMissing = await screen.findByText('Add missing combinations (2)', {
      selector: 'button',
    });
    expect(screen.queryByLabelText('Price for S')).toBeNull();
    await userEvent.click(addMissing);
    expect(await screen.findByLabelText('Price for S')).toBeTruthy();
  });

  it('opens the value dropdown from Add item and saves preset and custom values', async () => {
    show(saved);
    await userEvent.click(screen.getByRole('button', { name: '+ Material' }));
    const addItem = screen.getByRole('button', { name: 'Add item to Material' });
    expect(addItem.textContent).toBe('Add item');
    await userEvent.click(addItem);
    const picker = within(screen.getByRole('dialog', { name: 'Add values to Material' }));
    expect(picker.getByRole('checkbox', { name: 'Cotton' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    await userEvent.click(picker.getByRole('checkbox', { name: 'Silk' }));
    expect(picker.queryByRole('textbox', { name: 'Add new value' })).toBeNull();
    await userEvent.click(picker.getByRole('button', { name: 'Add new value' }));
    const value = picker.getByRole('textbox', { name: 'Add new value' });
    await userEvent.type(value, 'Hemp, Bamboo{Enter}');
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(addItem);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Hemp from Material' }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByLabelText('Price for Silk')).toBeTruthy();
    expect(screen.getByLabelText('Price for Bamboo')).toBeTruthy();
    expect(screen.queryByLabelText('Price for Hemp')).toBeNull();
  });

  it('applies a price to every variant when none are selected', async () => {
    show(saved);
    await choosePresets('Size', 'S', 'M');
    await userEvent.click(await screen.findByText('Set regular price', { selector: 'button' }));
    await userEvent.type(await screen.findByLabelText('Set regular price'), '1500{Enter}');
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Price for S').value).toBe('1500');
      expect(screen.getByLabelText<HTMLInputElement>('Price for M').value).toBe('1500');
    });
  });

  it('warns when a variant price is below its cost', async () => {
    show(saved);
    await choosePresets('Size', 'S', 'M');
    const editor = await editVariant('S');
    const cost = editor.getByLabelText('Cost');
    await userEvent.clear(cost);
    await userEvent.type(cost, '900');
    await userEvent.clear(editor.getByLabelText('Regular price'));
    await userEvent.type(editor.getByLabelText('Regular price'), '800');
    expect(editor.getByRole('status').textContent).toBe('Price is below cost.');
    expect(editor.getByText('-৳100')).toBeTruthy();
    await userEvent.click(editor.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('status').textContent).toBe('Price is below cost.');
  });

  it('validates edits in the modal and discards them on Cancel', async () => {
    show(saved);
    await choosePresets('Size', 'S', 'M');
    const editor = await editVariant('S');
    await userEvent.clear(editor.getByLabelText('Regular price'));
    await userEvent.type(editor.getByLabelText('Regular price'), '0');
    await userEvent.type(editor.getByLabelText('SKU'), 'TEMP');
    await userEvent.click(editor.getByRole('button', { name: 'Done' }));
    expect(editor.getByRole('alert').textContent).toBe('Enter an amount above zero.');
    await userEvent.click(editor.getByRole('button', { name: 'Cancel' }));
    const reopened = await editVariant('S');
    expect(reopened.getByLabelText<HTMLInputElement>('Regular price').value).toBe('1200.00');
    expect(reopened.getByLabelText<HTMLInputElement>('SKU').value).toBe('TS-1');
  });

  it('adds nothing from AI suggestions until the seller taps Add all', async () => {
    vi.stubGlobal('fetch', async (path: string) => {
      expect(path).toContain('/products/suggest-options');
      return Response.json(
        { options: [{ name: 'Size', values: ['S', 'M', 'L'] }] },
        { headers: { 'x-session-context': 'verified' } },
      );
    });
    show(saved);
    await userEvent.click(screen.getByRole('button', { name: /Suggest options/ }));
    await screen.findByText('Suggested from the title and photos');
    expect(screen.queryByLabelText('Price for S')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Remove suggested L' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add all' }));
    const small = await editVariant('S');
    expect(small.getByLabelText('Available stock')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit variant L' })).toBeNull();
  });

  it('falls back to common options when the AI has nothing', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ options: [] }, { headers: { 'x-session-context': 'verified' } }),
    );
    show(saved);
    await userEvent.click(screen.getByRole('button', { name: /Suggest options/ }));
    expect(await screen.findByText('Common options to start from')).toBeTruthy();
  });

  it('saves available stock directly and records the adjustment with reservations intact', async () => {
    const calls: { path: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json(saved, { headers: { 'x-session-context': 'verified' } });
    });
    show({
      ...saved,
      variants: [{ ...saved.variants[0]!, reserved: 2, available: 10 }],
    });
    const stock = screen.getByLabelText<HTMLInputElement>('Available stock');
    expect(stock.value).toBe('10');
    await userEvent.clear(stock);
    await userEvent.type(stock, '7');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]?.path).toContain(`/products/${saved.id}`);
    expect(calls[1]).toMatchObject({
      path: expect.stringContaining(`/variants/${saved.variants[0]!.id}/stock-adjustments`),
      body: { quantity: -3, reason: 'Product inventory updated' },
    });
  });
});
